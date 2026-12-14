/**
 * Проверка режима теста Ф5 (?test=1) в headless Chrome через CDP.
 *
 * Запуск: node tools/test-check.mjs   (нужен `npm run preview -- --port 4173`)
 * Проверка против демо: $env:NV_TEST_BASE='https://game.itmeh.ru'; node tools/test-check.mjs
 *
 * Что доказываем:
 * 1. Обычная ссылка без ?test=1 не показывает панель теста и не даёт тестовых хуков.
 * 2. ?test=1&who=P1 сразу открывает l01, панель «ТЕСТ» на месте, сессия создана.
 * 3. Лог пишет старт, действия, ошибки-тосты, победу (время, действия, звёзды).
 * 4. «Дальше» после победы ведёт по последовательности l01 → l04 → l07, а не по лестнице 12 уровней.
 * 5. Панель умеет пропустить уровень, завершить тест и выгрузить JSON (файл/буфер).
 * 6. Победа в тесте не пишет nv.progress.v1; обычная игра видит l04 и l07 закрытыми.
 * 7. Режим теста работает офлайн после precache (если SW активен).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9336;
const PROFILE = `${process.env.TEMP}\\nv-test-profile-${process.pid}`;
const BASE = process.env.NV_TEST_BASE ?? 'http://localhost:4173';
const DOWNLOAD_DIR = path.join(process.env.TEMP ?? '.', `nv-test-downloads-${process.pid}`);
const NIGHT_WIDTH = 56;
const SHOTS = fileURLToPath(new URL('../docs/context/screens/', import.meta.url));
// Против демо скриншот не перезаписываем: локальный прогон обновляет docs/context/screens.
const SAVE_SHOTS = process.env.NV_TEST_BASE === undefined;

rmSync(DOWNLOAD_DIR, { recursive: true, force: true });
mkdirSync(DOWNLOAD_DIR, { recursive: true });
mkdirSync(SHOTS, { recursive: true });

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

async function getJson(urlPath) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}${urlPath}`);
      if (response.ok) return await response.json();
    } catch {
      // Chrome ещё поднимается.
    }
    await sleep(250);
  }
  throw new Error(`CDP не отвечает: ${urlPath}`);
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
    consoleProblems.push(message.params.exceptionDetails.exception?.description
      ?? message.params.exceptionDetails.text);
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
await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: 1280,
  height: 800,
  deviceScaleFactor: 1,
  mobile: false,
});

let downloadsConfigured = false;
try {
  await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: DOWNLOAD_DIR });
  downloadsConfigured = true;
} catch {
  try {
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DOWNLOAD_DIR });
    downloadsConfigured = true;
  } catch {
    // Старые/новые Chrome по-разному поддерживают Downloads; проверим хотя бы JSON.
  }
}

async function evalPage(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(`Ошибка в браузере: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
  }
  return result.result.value;
}

async function waitFor(expression, label, timeout = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      if (await evalPage(expression)) return;
    } catch {
      // Страница ещё грузится или перезагружается после SW.
    }
    await sleep(150);
  }
  throw new Error(`Не дождались: ${label}`);
}

async function click(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(420);
}

async function shot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${SHOTS}${name}`, Buffer.from(result.data, 'base64'));
}

async function clickDom(selector) {
  const clicked = await evalPage(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.click();
    return true;
  })()`);
  if (!clicked) throw new Error(`Нет DOM-элемента ${selector}`);
  await sleep(450);
}

async function sceneState() {
  return evalPage(`(() => {
    const s = window.__NV_GAME__.scene.getScene('Puzzle');
    const st = s['state'];
    return {
      levelId: st.level.id,
      used: st.usedActions,
      victory: s['victoryShown'],
      stars: st.rating.stars,
      revenue: st.rating.revenue,
      loyalty: st.rating.loyalty,
    };
  })()`);
}

async function barRect(bookingId) {
  const rect = await evalPage(`(() => {
    const s = window.__NV_GAME__.scene.getScene('Puzzle');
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

async function clickRoom(roomIndex) {
  const free = await evalPage(`(() => {
    const s = window.__NV_GAME__.scene.getScene('Puzzle');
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

async function clickInGameButton(layerName, label) {
  const position = await evalPage(`(() => {
    const s = window.__NV_GAME__.scene.getScene('Puzzle');
    const layer = s[${JSON.stringify(layerName)}];
    if (!layer) return null;
    for (const child of layer.list) {
      if (child.type !== 'Container') continue;
      const text = child.list.find((o) => o.type === 'Text');
      if (text?.text === ${JSON.stringify(label)}) return { x: child.x, y: child.y };
    }
    return null;
  })()`);
  if (!position) throw new Error(`Нет кнопки «${label}» в ${layerName}`);
  await click(position.x, position.y);
}

function logValue(key) {
  return evalPage(`localStorage.getItem(${JSON.stringify(key)})`);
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

// Чистый профиль: сносим SW/кэш/прогресс и проверяем обычную ссылку без тестового режима.
await send('Page.navigate', { url: `${BASE}/?debug=1` });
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
await waitFor("window.__NV_GAME__ && window.__NV_GAME__.scene.isActive('Title')", 'титул после очистки');

console.log('\nОбычная ссылка');
check('без ?test=1 панели теста нет', await evalPage("document.getElementById('nv-test-root') === null"));
check('без ?test=1 тестового моста нет', await evalPage("typeof window.__NV_TEST__ === 'undefined'"));
check('без ?test=1 лог теста не создаётся', await logValue('nv.testlog.v1') === null);
check('обычный прогресс пуст', await logValue('nv.progress.v1') === null);

// ── ?test=1: старт, лог, ошибки, победа, переход по последовательности ──
console.log('\nРежим теста: l01');
await send('Page.navigate', { url: `${BASE}/?test=1&who=P1` });
await sleep(1100);
await waitFor(
  "window.__NV_GAME__ && window.__NV_GAME__.scene.isActive('Puzzle') && window.__NV_GAME__.scene.getScene('Puzzle')['state']",
  'уровень теста l01',
);
await waitFor("document.querySelector('[data-nv-test=\"toggle\"]')", 'панель ТЕСТ');
await sleep(500);
let st = await sceneState();
check('?test=1 сразу открывает l01', st.levelId === 'l01', st.levelId);
check('сессия участника P1 создана', await evalPage("window.__NV_TEST__.session()?.who === 'P1'"));
check('в логе есть идущая попытка l01', await evalPage(`(() => {
  const s = window.__NV_TEST__.session();
  const a = s?.attempts[s.attempts.length - 1];
  return a?.levelId === 'l01' && a?.status === 'playing' && a?.actionsTotal === 8;
})()`));
check('тест не пишет обычный прогресс на старте', await logValue('nv.progress.v1') === null);

await clickBar('b01'); // заехавшая бронь — ожидаем ошибку-тост
check('ошибка-тост записана в лог', await evalPage(`(() => {
  const s = window.__NV_TEST__.session();
  const a = s?.attempts[s.attempts.length - 1];
  return a?.errors?.length === 1 && a.errors[0].message.includes('заморожена');
})()`), await evalPage("JSON.stringify(window.__NV_TEST__.session()?.attempts.at(-1)?.errors)"));

for (const [booking, room] of [['b17', 6], ['b08', 2], ['b13', 4], ['b10', 3]]) {
  await clickBar(booking);
  await clickRoom(room);
}
st = await sceneState();
check('l01 пройден за 4 действия', st.victory === true && st.used === 4, `used ${st.used}`);
check('l01: 3 звезды', st.stars === 3, `${st.stars}`);
check('победа записана в лог (время, действия, звёзды, ошибки)', await evalPage(`(() => {
  const s = window.__NV_TEST__.session();
  const a = s?.attempts.find((x) => x.levelId === 'l01' && x.status === 'won');
  return !!a && a.actionsUsed === 4 && a.actionsTotal === 8 && a.stars === 3
    && a.revenue === 378200 && a.loyalty === 100 && a.errors.length === 1
    && Number.isFinite(a.durationMs) && a.durationMs >= 0;
})()`));
check('победа в тесте не пишет nv.progress.v1', await logValue('nv.progress.v1') === null);
check('в логе одна попытка l01', await evalPage("window.__NV_TEST__.session().attempts.filter((a) => a.levelId === 'l01').length === 1"));

await clickInGameButton('victoryButtons', 'Дальше');
await sleep(800);
st = await sceneState();
check('«Дальше» после l01 ведёт на l04 (не на l02)', st.levelId === 'l04', st.levelId);

// ── l04: одно действие, затем пропуск из панели ─────────────────────────
console.log('\nРежим теста: l04 и панель');
await clickBar('b01');
await clickRoom(0);
st = await sceneState();
check('на l04 действие записано', st.used === 1, `${st.used}`);
await clickDom('[data-nv-test="toggle"]');
check('панель ведущего открывается', await evalPage("getComputedStyle(document.getElementById('nv-test-overlay')).display !== 'none'"));
check('в панели виден статус l04', await evalPage(`document.querySelector('[data-nv-test="progress"]')?.textContent.includes('l04')`));
if (SAVE_SHOTS) await shot('f5-test-panel.png');
await clickDom('[data-nv-test="next"]');
await sleep(900);
st = await sceneState();
check('кнопка «Следующий уровень» в панели ведёт на l07', st.levelId === 'l07', st.levelId);
check('пропуск l04 записан как skipped', await evalPage(`(() => {
  const s = window.__NV_TEST__.session();
  const a = s?.attempts.filter((x) => x.levelId === 'l04').at(-1);
  return a?.status === 'skipped' && a?.actionsUsed === 1;
})()`));

// ── l07: ошибка и «Завершить тест» посреди уровня ───────────────────────
console.log('\nРежим теста: l07 и завершение');
await clickBar('b06'); // заехавшая бронь на l07
st = await sceneState();
check('l07 открыт', st.levelId === 'l07', st.levelId);
await clickDom('[data-nv-test="toggle"]');
await clickDom('[data-nv-test="finish"]');
check('сессия завершается', await evalPage('window.__NV_TEST__.session()?.endedAt !== null'));
check('бросок на l07 записан как left', await evalPage(`(() => {
  const s = window.__NV_TEST__.session();
  const a = s?.attempts.filter((x) => x.levelId === 'l07').at(-1);
  return a?.status === 'left' && a?.errors?.length === 1;
})()`));
check('после завершения кнопка «Завершить тест» недоступна', await evalPage("document.querySelector('[data-nv-test=\"finish\"]').disabled === true"));
check('сессия не открыла обычный прогресс', await logValue('nv.progress.v1') === null);

// ── Экспорт JSON ────────────────────────────────────────────────────────
console.log('\nЭкспорт JSON');
const exportedRaw = await evalPage('window.__NV_TEST__.json()');
let exported = null;
try {
  exported = JSON.parse(exportedRaw);
} catch {
  // отметим ниже
}
check('JSON парсится', exported !== null);
check('в экспорте version/exportedAt/sessions', exported?.version === 1
  && Number.isFinite(exported?.exportedAt) && Array.isArray(exported?.sessions));
const sessionP1 = exported?.sessions?.find((s) => s.who === 'P1');
check('в экспорте есть сессия P1 с 3 попытками', sessionP1?.attempts?.length === 3, `${sessionP1?.attempts?.length}`);
check('статусы попыток: won → skipped → left', JSON.stringify(sessionP1?.attempts?.map((a) => a.status)) === JSON.stringify(['won', 'skipped', 'left']));
check('у завершённых попыток есть durationMs', sessionP1?.attempts?.every((a) => Number.isFinite(a.durationMs)));

await clickDom('[data-nv-test="toggle"]');
await clickDom('[data-nv-test="download"]');
let downloadFile = null;
if (downloadsConfigured) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const files = readdirSync(DOWNLOAD_DIR).filter((name) => name.endsWith('.json'));
    if (files.length > 0) {
      downloadFile = path.join(DOWNLOAD_DIR, files[0]);
      break;
    }
    await sleep(200);
  }
}
let downloadJson = null;
if (downloadFile) {
  try {
    downloadJson = JSON.parse(readFileSync(downloadFile, 'utf8'));
  } catch {
    downloadJson = null;
  }
}
if (downloadsConfigured) {
  check('кнопка «Скачать JSON» сохраняет файл', downloadFile !== null, downloadFile ?? 'файл не появился');
  check('скачанный JSON содержит сессию P1', downloadJson?.sessions?.some((s) => s.who === 'P1'));
} else {
  checks.push('· Скачивание файла в этом Chrome не проверить через CDP (JSON проверен через «Показать JSON»)');
}
await clickDom('[data-nv-test="show"]');
const shown = await evalPage(`(() => {
  const overlay = document.getElementById('nv-test-json-overlay');
  const area = document.querySelector('[data-nv-test="json"]');
  return { visible: overlay ? getComputedStyle(overlay).display !== 'none' : false, parsed: (() => {
    try { return !!JSON.parse(area.value); } catch { return false; }
  })() };
})()`);
check('«Показать JSON» открывает текст лога', shown.visible === true && shown.parsed === true, JSON.stringify(shown));
await clickDom('[data-nv-test="json-close"]');

// ── Обычная игра: тестовый вход не открыл закрытые уровни ───────────────
console.log('\nОбычная ссылка после теста');
await send('Page.navigate', { url: `${BASE}/` });
await sleep(1200);
check('обычная ссылка: панели теста нет', await evalPage("document.getElementById('nv-test-root') === null"));
check('обычная ссылка: тестового моста нет', await evalPage("typeof window.__NV_TEST__ === 'undefined'"));
check('обычная ссылка: отладочного хука нет', await evalPage("typeof window.__NV_GAME__ === 'undefined'"));
check('лог теста остался локально, прогресс — пуст', (await logValue('nv.testlog.v1')) !== null
  && (await logValue('nv.progress.v1')) === null);

await send('Page.navigate', { url: `${BASE}/?debug=1` });
await sleep(1000);
await waitFor("window.__NV_GAME__ && window.__NV_GAME__.scene.isActive('Title')", 'титул обычной игры');
await click(640, 650);
await waitFor("window.__NV_GAME__.scene.isActive('LevelSelect')", 'выбор уровня');
await sleep(700);
const cards = await evalPage("window.__NV_GAME__.scene.getScene('LevelSelect').cardCenters");
const card = (id) => cards.find((entry) => entry.id === id);
check('после теста l01 открыт, l02 закрыт', card('l01')?.locked === false && card('l02')?.locked === true,
  JSON.stringify({ l01: card('l01')?.locked, l02: card('l02')?.locked }));
check('после теста l04 и l07 закрыты', card('l04')?.locked === true && card('l07')?.locked === true,
  JSON.stringify({ l04: card('l04')?.locked, l07: card('l07')?.locked }));

// ── Офлайн: тестовый режим работает из precache ─────────────────────────
console.log('\nОфлайн-режим теста');
await send('Network.enable');
let swReady = await evalPage(`(async () => {
  if (!('serviceWorker' in navigator)) return { ok: false, reason: 'нет SW' };
  try {
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve) => setTimeout(resolve, 8000)),
    ]);
    return { ok: !!navigator.serviceWorker.controller, reason: navigator.serviceWorker.controller ? '' : 'нет контроллера SW' };
  } catch (error) {
    return { ok: false, reason: String(error) };
  }
})()`);
if (!swReady.ok) {
  await send('Page.reload', { ignoreCache: true });
  await sleep(1400);
  await waitFor("window.__NV_GAME__ && window.__NV_GAME__.scene.isActive('Title')", 'титул после перезагрузки SW');
  await sleep(500);
  swReady = await evalPage(`({ ok: !!(navigator.serviceWorker && navigator.serviceWorker.controller), reason: '' })`);
}
let offlineOk = false;
let offlineDetail = '';
try {
  await send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await send('Page.navigate', { url: `${BASE}/?test=1&who=OFFLINE` });
  await sleep(1200);
  await waitFor(
    "window.__NV_GAME__ && window.__NV_GAME__.scene.isActive('Puzzle') && window.__NV_GAME__.scene.getScene('Puzzle')['state']",
    'уровень теста офлайн',
    12000,
  );
  await waitFor("document.querySelector('[data-nv-test=\"toggle\"]')", 'панель ТЕСТ офлайн', 8000);
  const offState = await sceneState();
  const offLog = await evalPage("window.__NV_TEST__.session()?.who === 'OFFLINE'");
  offlineOk = offState.levelId === 'l01' && offLog;
  offlineDetail = JSON.stringify({ level: offState.levelId, who: offLog });
} catch (error) {
  offlineDetail = error instanceof Error ? error.message : String(error);
} finally {
  await send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
}
check('офлайн: ?test=1 открывает l01 из precache', offlineOk, offlineDetail);

console.log(`\n${checks.join('\n')}`);
console.log(`\nОшибок консоли: ${consoleProblems.length}`);
for (const problem of consoleProblems) console.log(`  - ${problem}`);
console.log(failures === 0 ? '\nПроверки тестового режима пройдены.' : `\nПровалено проверок: ${failures}`);

socket.close();
chrome.kill();
process.exitCode = failures === 0 && consoleProblems.length === 0 ? 0 : 1;
