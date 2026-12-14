/**
 * Сценарии в headless Chrome: играем уровни мышью через CDP и проверяем состояние.
 * Запуск: node tools/play-check.mjs
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9334;
const PROFILE = `${process.env.TEMP}\\nv-play-profile`;
const BASE = 'http://localhost:4173';
// Прод-сборка прячет отладочные входы за ?debug=1 (см. src/game/debug.ts).
const DEBUG = '?debug=1';
const SHOTS = fileURLToPath(new URL('../docs/context/screens/', import.meta.url));
const NIGHT_WIDTH = 56;

const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--hide-scrollbars',
  '--window-size=1280,800',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  'about:blank',
], { stdio: 'ignore' });

async function getJson(path) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}${path}`);
      if (response.ok) return await response.json();
    } catch {
      // Chrome ещё поднимается.
    }
    await sleep(250);
  }
  throw new Error(`CDP не отвечает: ${path}`);
}

const list = await getJson('/json/list');
const page = list.find((item) => item.type === 'page');
if (!page) throw new Error('Нет вкладки для CDP');

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let nextId = 1;
const pending = new Map();
const consoleProblems = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    consoleProblems.push(message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '));
  }
  if (message.method === 'Runtime.exceptionThrown') {
    consoleProblems.push(message.params.exceptionDetails.text);
  }
});

function send(method, params = {}) {
  const id = nextId;
  nextId += 1;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: 1280,
  height: 800,
  deviceScaleFactor: 1,
  mobile: false,
});

mkdirSync(SHOTS, { recursive: true });

async function evalPage(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(`Ошибка в браузере: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description ?? ''}`);
  }
  return result.result.value;
}

async function evalScene(body) {
  return evalPage(`(() => { const s = window.__NV_GAME__.scene.getScene('Puzzle'); return (${body}); })()`);
}

async function evalSelect(body) {
  return evalPage(`(() => { const s = window.__NV_GAME__.scene.getScene('LevelSelect'); return (${body}); })()`);
}

function localDateKey() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

async function waitFor(expression, label, timeout = 12000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      if (await evalPage(expression)) return;
    } catch {
      // Страница ещё грузится.
    }
    await sleep(150);
  }
  throw new Error(`Не дождались: ${label}`);
}

async function click(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error(`click: координаты не числа: x=${String(x)}, y=${String(y)}`);
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(420);
}

async function shot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${SHOTS}${name}`, Buffer.from(result.data, 'base64'));
}

async function openLevel(levelId) {
  await send('Page.navigate', { url: `${BASE}/${DEBUG}&level=${levelId}` });
  await sleep(600);
  await waitFor(
    "!!(window.__NV_GAME__ && window.__NV_GAME__.scene.getScene('Puzzle') && window.__NV_GAME__.scene.getScene('Puzzle')['state'])",
    `уровень ${levelId}`,
  );
  await sleep(500);
}

async function state() {
  return evalScene(`(() => {
    const st = s['state'];
    const r = st.rating;
    return {
      rating: r,
      levelId: st.level.id,
      levelNumber: st.level.number,
      used: st.usedActions,
      cancelled: st.cancelled.length,
      prepaymentsLeft: st.prepaymentsLeft,
      conflicts: st.conflicts,
      goals: st.goals().map((g) => ({ title: g.title, done: g.done, detail: g.detail })),
      selected: s['selectedId'],
      mode: s['mode'],
      victory: s['victoryShown'],
      toast: s['toast'] ? (s['toast'].list.find((o) => o.type === 'Text')?.text ?? null) : null,
      bookings: st.bookings.map((b) => ({ id: b.id, room: b.room, from: b.from, to: b.to, prepaid: b.prepaid, splitGroup: b.splitGroup })),
      risk: st.activeRisk(),
    };
  })()`);
}

async function barRect(bookingId) {
  const rect = await evalScene(`(() => {
    const view = s['barViews'].get(${JSON.stringify(bookingId)});
    if (!view) return null;
    const booking = s['state'].booking(${JSON.stringify(bookingId)});
    return { x: view.container.x, y: view.container.y, w: view.width, h: view.height, from: booking.from, to: booking.to };
  })()`);
  if (!rect) throw new Error(`Нет бара ${bookingId}`);
  return rect;
}

async function clickBar(bookingId) {
  const rect = await barRect(bookingId);
  await click(rect.x + rect.w / 2, rect.y + rect.h / 2);
}

async function clickBarNight(bookingId, night) {
  const rect = await barRect(bookingId);
  const x = rect.x + (night - rect.from) * NIGHT_WIDTH + NIGHT_WIDTH / 2;
  await click(x, rect.y + rect.h / 2);
}

async function clickRoom(roomIndex) {
  const free = await evalScene(`(() => {
    const st = s['state'];
    const room = st.level.rooms[${roomIndex}];
    if (!room) return null;
    const taken = new Set();
    for (const b of st.bookings) {
      if (b.room !== room.id) continue;
      for (let n = b.from; n < b.to; n += 1) taken.add(n);
    }
    for (let n = 1; n <= st.level.nights; n += 1) {
      if (!taken.has(n)) return { night: n };
    }
    return null;
  })()`);
  if (!free) throw new Error(`Нет свободной ночи в комнате ${roomIndex}`);
  await click(160 + (free.night - 1) * NIGHT_WIDTH + 28, 160 + roomIndex * 66 + 33);
}

async function clickActionButton(label) {
  await clickLayerButton('actionLayer', label);
}

async function clickLayerButton(layerName, label) {
  const button = await evalScene(`(() => {
    const layer = s[${JSON.stringify(layerName)}];
    if (!layer) return null;
    const buttons = layer.list
      .filter((o) => o.type === 'Container')
      .map((c) => ({ label: c.list.find((child) => child.type === 'Text')?.text ?? '', x: c.x, y: c.y }));
    return buttons.find((b) => b.label === ${JSON.stringify(label)}) ?? null;
  })()`);
  if (!button) throw new Error(`Нет кнопки «${label}» в ${layerName}`);
  await click(button.x, button.y);
}

let failures = 0;
const checks = [];
function check(name, condition, detail = '') {
  if (condition) {
    checks.push(`✓ ${name}`);
  } else {
    failures += 1;
    checks.push(`✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

// Чистый профиль: прогресс не должен протекать между прогонами проверки.
// Заодно сносим service worker и его кэш: иначе проверка гоняет старую сборку
// из-под PWA-кэша, а не свежий dist из preview.
await send('Page.navigate', { url: `${BASE}/${DEBUG}` });
await sleep(900);
await evalPage(`(async () => {
  if ('serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
  }
  if (typeof caches !== 'undefined') {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  }
  localStorage.clear();
  return true;
})()`);
await send('Page.reload', { ignoreCache: true });
await sleep(900);

// ── L04: кровать блокирует перенос ───────────────────────────────────────
console.log('\nL04 «Две кровати»');
await openLevel('l04');
let st = await state();
check('старт: 4 пересечения', st.conflicts === 4, `конфликтов ${st.conflicts}`);
check('старт: выручка ниже цели', st.rating.revenue === 299100, `${st.rating.revenue}`);
await clickBar('b01');
st = await state();
check('бронь Ким выбрана', st.selected === 'b01', `${st.selected}`);
await clickRoom(1);
st = await state();
check('перенос в 102 заблокирован кроватью', st.used === 0 && st.selected === 'b01', `действий ${st.used}`);
check('тост объясняет кровать', (st.toast ?? '').includes('Кровать'), st.toast ?? 'нет тоста');
await shot('f3-l04-bed.png');
await clickRoom(0);
st = await state();
check('Ким переехал в 101', st.used === 1 && st.bookings.find((b) => b.id === 'b01')?.room === '101');
await clickLayerButton('hudLayer', 'Отменить');
st = await state();
check('отмена возвращает бронь в 202', st.used === 0 && st.bookings.find((b) => b.id === 'b01')?.room === '202');
await clickBar('b01');
await clickRoom(0);
await clickBar('b03');
await clickRoom(1);
st = await state();
check('Лисов переехал в 102', st.used === 2 && st.bookings.find((b) => b.id === 'b03')?.room === '102');
await clickBar('b05');
await clickRoom(2);
st = await state();
check('Гринёва переехала в 103', st.used === 3 && st.bookings.find((b) => b.id === 'b05')?.room === '103');
await clickBar('b13');
await clickRoom(7);
st = await state();
check('Зайцев переехал в 302', st.used === 4 && st.bookings.find((b) => b.id === 'b13')?.room === '302');
check('уровень пройден', st.victory === true && st.rating.completed === true);
check('3 звезды', st.rating.stars === 3, `${st.rating.stars}`);
check('выручка 316 100', st.rating.revenue === 316100, `${st.rating.revenue}`);
check('лояльность 100', st.rating.loyalty === 100, `${st.rating.loyalty}`);
await sleep(700);
await shot('f3-l04-win.png');
await clickLayerButton('victoryButtons', 'Дальше');
await sleep(700);
check('кнопка «Дальше» открывает уровень 5', await evalScene(`s['state'].level.id`) === 'l05');

// ── L10: предоплата снимает риск, затем все правила ─────────────────────
console.log('\nL10 «Предоплата»');
await openLevel('l10');
st = await state();
check('риск отмены виден', st.risk && st.risk.actionsLeft === 4, JSON.stringify(st.risk));
check('цель «бронь сохранена» ждёт предоплату', st.goals.find((g) => g.title === 'Бронь сохранена')?.done === false);
await clickBar('b11');
await clickActionButton('Предоплата');
st = await state();
check('предоплата списала действие', st.used === 1, `${st.used}`);
check('пул предоплат уменьшился', st.prepaymentsLeft === 1, `${st.prepaymentsLeft}`);
check('риск снят', st.risk === null);
check('цель «бронь сохранена» закрыта', st.goals.find((g) => g.title === 'Бронь сохранена')?.done === true);
check('предоплата в тосте', (st.toast ?? '').includes('Предоплата'), st.toast ?? '');
await clickBar('b01');
await clickRoom(0);
await clickBar('b05');
await clickRoom(2);
await clickBar('b12');
await clickRoom(6);
st = await state();
check('Романов вернулся в люкс 301', st.bookings.find((b) => b.id === 'b12')?.room === '301');
await clickBar('b07');
await clickRoom(3);
st = await state();
check('уровень пройден', st.victory === true, `used ${st.used}`);
check('3 звезды', st.rating.stars === 3, `${st.rating.stars}`);
check('выручка 325 700', st.rating.revenue === 325700, `${st.rating.revenue}`);
check('лояльность 95', st.rating.loyalty === 95, `${st.rating.loyalty}`);
check('отмен нет', st.cancelled === 0);
await sleep(700);
await shot('f3-l10-win.png');

// ── L08: сплит, склейка, стык ───────────────────────────────────────────
console.log('\nL08 «Переезд»');
await openLevel('l08');
st = await state();
check('старт: 4 пересечения', st.conflicts === 4, `${st.conflicts}`);
await clickBar('b04');
await clickActionButton('Сплит');
st = await state();
check('включён режим сплита', st.mode?.kind === 'split' && st.mode.night === null, JSON.stringify(st.mode));
await clickBarNight('b04', 7);
st = await state();
check('выбрана ночь переезда 7', st.mode?.night === 7, JSON.stringify(st.mode));
await clickRoom(4);
st = await state();
const second = st.bookings.find((b) => b.id === 'b04#2');
check('вторая часть в 202', second?.room === '202' && second?.from === 7, JSON.stringify(second));
check('сплит стоил действие', st.used === 1, `${st.used}`);
await shot('f3-l08-split.png');
await clickBar('b06');
await clickRoom(3);
st = await state();
check('Тихонов переехал в 201', st.bookings.find((b) => b.id === 'b06')?.room === '201');
await clickBar('b10');
await clickRoom(7);
st = await state();
check('Зайцев переехал в 302', st.bookings.find((b) => b.id === 'b10')?.room === '302');
await clickBar('b03');
await clickRoom(1);
st = await state();
check('Лисов переехал в 102', st.bookings.find((b) => b.id === 'b03')?.room === '102');
await clickBar('b01');
await clickActionButton('Склейка');
st = await state();
check('включён режим склейки', st.mode?.kind === 'merge', JSON.stringify(st.mode));
await clickBar('b02');
st = await state();
const merged = st.bookings.find((b) => b.id === 'b01');
check('Ветров склеен в 101 на все ночи', merged?.room === '101' && merged?.from === 1 && merged?.to === 10 && merged?.splitGroup === null, JSON.stringify(merged));
check('склейка стоила действие', st.used === 5, `${st.used}`);
check('уровень пройден', st.victory === true);
check('3 звезды', st.rating.stars === 3, `${st.rating.stars}`);
check('лояльность 90', st.rating.loyalty === 90, `${st.rating.loyalty}`);
await sleep(700);
await shot('f3-l08-win.png');

// ── L01: старый уровень не сломан ───────────────────────────────────────
console.log('\nL01 «Полный дом»');
await openLevel('l01');
st = await state();
check('старт: 6 пересечений', st.conflicts === 6, `${st.conflicts}`);
for (const [booking, room] of [['b17', 6], ['b08', 2], ['b13', 4], ['b10', 3]]) {
  await clickBar(booking);
  await clickRoom(room);
}
st = await state();
check('уровень пройден за 4 действия', st.victory === true && st.used === 4, `used ${st.used}`);
check('3 звезды', st.rating.stars === 3, `${st.rating.stars}`);
check('выручка 378 200', st.rating.revenue === 378200, `${st.rating.revenue}`);
await sleep(700);
await shot('f3-l01-win.png');

// ── Ф3: прогресс, звёзды, замки, пазл дня ───────────────────────────────
console.log('\nПрогресс и ежедневный пазл');
const storedRaw = await evalPage('localStorage.getItem("nv.progress.v1")');
const stored = storedRaw ? JSON.parse(storedRaw) : null;
check('после победы звёзды l01 записаны в localStorage', stored?.stars?.l01 === 3, storedRaw ?? 'записи нет');

await send('Page.navigate', { url: `${BASE}/${DEBUG}` });
await sleep(900);
await waitFor("window.__NV_GAME__ && window.__NV_GAME__.scene.isActive('Title')", 'титульный экран после перезагрузки');
await click(640, 650);
await waitFor("window.__NV_GAME__.scene.isActive('LevelSelect')", 'выбор уровня после перезагрузки');
await sleep(700);
await shot('f3-levels.png');

let cards = await evalSelect('s.cardCenters');
console.log(`  карточки: ${JSON.stringify(cards)}`);
check('12 карточек уровней', Array.isArray(cards) && cards.length === 12, `${cards?.length}`);
const card01 = cards.find((card) => card.id === 'l01');
check('звёзды l01 пережили перезагрузку', card01?.stars === 3, JSON.stringify(card01));
check('следующий уровень разблокирован', cards.find((card) => card.id === 'l02')?.locked === false);
check('замок на неразблокированном', cards.find((card) => card.id === 'l03')?.locked === true);
const lockedCard = cards.find((card) => card.id === 'l03');
if (lockedCard) await click(lockedCard.x, lockedCard.y);
await sleep(500);
check('замок не пускает в уровень', await evalPage("window.__NV_GAME__.scene.isActive('LevelSelect')"));

const dailyCenter = await evalSelect('s.dailyCenter');
await click(dailyCenter.x, dailyCenter.y);
await waitFor(
  "window.__NV_GAME__.scene.isActive('Puzzle') && window.__NV_GAME__.scene.getScene('Puzzle')['state']",
  'пазл дня',
);
await sleep(500);
st = await state();
check('пазл дня открывается из карточки', st.levelId === `daily-${localDateKey()}`, st.levelId);
check('пазл дня начинается с конфликтов', st.conflicts > 0, `${st.conflicts}`);
check('в пазле дня есть риск отмены', st.risk !== null, JSON.stringify(st.risk));
await shot('f3-daily.png');

async function clickReset() {
  const position = await evalSelect(`(() => {
    const label = s.children.list.find((o) => o.type === 'Text'
      && (o.text === 'Сбросить прогресс' || o.text === 'Точно? Нажмите ещё раз'));
    return label ? { x: label.x - label.width / 2, y: label.y + label.height / 2 } : null;
  })()`);
  if (!position) throw new Error('Нет кнопки сброса прогресса');
  await click(position.x, position.y);
}

// Возврат к уровням из пазла дня и сброс прогресса.
await clickLayerButton('hudLayer', 'Уровни');
await waitFor("window.__NV_GAME__.scene.isActive('LevelSelect')", 'уровни после пазла дня');
await sleep(500);
await clickReset();
await sleep(300);
check('сброс просит подтверждение', await evalSelect(
  `s.children.list.some((o) => o.type === 'Text' && o.text === 'Точно? Нажмите ещё раз')`,
));
await clickReset();
await sleep(900);
check('прогресс сброшен в localStorage', await evalPage('localStorage.getItem("nv.progress.v1")') === null);
await waitFor("window.__NV_GAME__.scene.isActive('LevelSelect')", 'уровни после сброса');
cards = await evalSelect('s.cardCenters');
check('после сброса l01 открыт, l02 закрыт', cards.find((card) => card.id === 'l01')?.locked === false
  && cards.find((card) => card.id === 'l02')?.locked === true);
await shot('f3-reset.png');

// ── L10: без предоплаты бронь отменяется детерминированно ───────────────
console.log('\nL10 «Отмена без предоплаты»');
await openLevel('l10');
for (const [booking, room] of [['b01', 0], ['b05', 2], ['b12', 6], ['b07', 3]]) {
  await clickBar(booking);
  await clickRoom(room);
}
st = await state();
check('бронь отменена ровно на 4-м действии', st.cancelled === 1 && st.used === 4, `отмен ${st.cancelled}, действий ${st.used}`);
check('лояльность упала до 80', st.rating.loyalty === 80, `${st.rating.loyalty}`);
check('цель «бронь сохранена» провалена', st.goals.find((g) => g.title === 'Бронь сохранена')?.done === false);
check('тост объясняет отмену', (st.toast ?? '').includes('отменена'), st.toast ?? '');
check('уровень не засчитан', st.victory === false && st.rating.completed === false);
await shot('f3-l10-cancel.png');

// ── титул → выбор уровня → карточка ────────────────────────────────────
console.log('\nВыбор уровня');
await send('Page.navigate', { url: `${BASE}/${DEBUG}` });
await sleep(900);
await waitFor("window.__NV_GAME__ && window.__NV_GAME__.scene.isActive('Title')", 'титульный экран');
await click(640, 650);
await waitFor("window.__NV_GAME__.scene.isActive('LevelSelect')", 'экран выбора уровня');
await sleep(700);
check('экран выбора уровня открылся', await evalPage("window.__NV_GAME__.scene.isActive('LevelSelect')"));
cards = await evalSelect('s.cardCenters');
check('в сетке 12 карточек', cards.length === 12, `${cards.length}`);
const firstCard = cards.find((card) => card.id === 'l01');
if (firstCard) await click(firstCard.x, firstCard.y);
await waitFor("window.__NV_GAME__.scene.isActive('Puzzle')", 'первый уровень из карточки');
st = await state();
check('карточка запускает уровень l01', st.rating.revenue === 362200, `${st.rating.revenue}`);

// ── Ф4: отладка под флагом, звук, тост и выбор по номеру комнаты ─────────
console.log('\nФ4: оболочка');
// Прод-сборка без ?debug=1 не должна давать отладочных входов.
await send('Network.enable');
await send('Page.navigate', { url: `${BASE}/?level=l04` });
await sleep(1400);
const prodHook = await evalPage('typeof window.__NV_GAME__');
const prodLevelRequests = await evalPage(`performance.getEntriesByType('resource')
  .map((entry) => entry.name)
  .filter((name) => name.includes('level-04'))`);
check('без ?debug=1 нет window.__NV_GAME__', prodHook === 'undefined', prodHook);
check(
  'без ?debug=1 ссылка ?level не грузит уровень',
  Array.isArray(prodLevelRequests) && prodLevelRequests.length === 0,
  JSON.stringify(prodLevelRequests),
);

await openLevel('l01');
st = await state();
const hasSoundToggle = await evalScene(`s['hudLayer'].list.some(
  (child) => Array.isArray(child.list) && child.list.some((o) => o.type === 'Text' && o.text.includes('ЗВУК')),
)`);
check('в шапке уровня есть переключатель звука', hasSoundToggle === true);

const soundBefore = await evalPage('localStorage.getItem("nv.sound.v1")');
await click(1195, 22);
await sleep(400);
const soundAfter = await evalPage('localStorage.getItem("nv.sound.v1")');
check('звук переключается и запоминается', soundAfter === 'off', `${soundBefore} → ${soundAfter}`);
await click(1195, 22);
await sleep(400);
check('звук включается обратно', await evalPage('localStorage.getItem("nv.sound.v1")') === 'on');

// Комната 203 в l01 — три брони на трёх дорожках, бар 15 px: выбираем тапом по номеру.
const roomIndex = await evalScene("s['state'].level.rooms.findIndex((r) => r.id === '203')");
await click(80, 160 + roomIndex * 66 + 33);
st = await state();
const firstPick = st.selected;
const firstPickRoom = st.bookings.find((b) => b.id === firstPick)?.room;
check('тап по номеру комнаты выбирает бронь в ней', Boolean(firstPick) && firstPickRoom === '203', `${firstPick} в ${firstPickRoom}`);
await click(80, 160 + roomIndex * 66 + 33);
st = await state();
check('повторный тап выбирает следующую бронь комнаты', Boolean(st.selected) && st.selected !== firstPick, `${firstPick} → ${st.selected}`);

const toastGeom = await evalScene(`(() => {
  const toast = s['toast'];
  if (!toast) return null;
  const text = toast.list.find((o) => o.type === 'Text');
  if (!text) return null;
  // Высоту «таблетки» считаем как в showToast: max(36, высота текста + 16).
  const height = Math.max(36, text.height + 16);
  const legend = s['staticLayer'].list
    .filter((o) => o.type === 'Text' && o.y >= 680 && o.y <= 715)
    .map((o) => ({ top: o.y, bottom: o.y + o.height }));
  return {
    toastTop: toast.y - height / 2,
    toastBottom: toast.y + height / 2,
    legendBottom: legend.length ? Math.max(...legend.map((l) => l.bottom)) : 0,
  };
})()`);
check('тост не перекрывает легенду', Boolean(toastGeom) && toastGeom.toastTop >= toastGeom.legendBottom, JSON.stringify(toastGeom));

console.log(`\n${checks.join('\n')}`);
console.log(`\nОшибок консоли: ${consoleProblems.length}`);
for (const problem of consoleProblems) console.log(`  - ${problem}`);
console.log(failures === 0 ? '\nВсе проверки пройдены.' : `\nПровалено проверок: ${failures}`);

socket.close();
chrome.kill();
process.exitCode = failures === 0 && consoleProblems.length === 0 ? 0 : 1;
