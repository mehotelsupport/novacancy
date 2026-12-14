/**
 * Проверка PWA (Ф4) в headless Chrome через CDP:
 * манифест, service worker, precache всех 12 уровней, офлайн-старт и офлайн-проход уровня.
 *
 * Запуск: node tools/pwa-check.mjs   (нужен `npm run preview -- --port 4173`)
 *
 * Что доказываем:
 * 1. Манифест отдаётся, поля соответствуют brand.md и заданию (name, standalone, landscape, #1B1B24).
 * 2. SW регистрируется, берёт страницу под контроль и кэширует index.html, бандл и 12 JSON уровней.
 * 3. В самолётном режиме холодный старт с главной открывает титул.
 * 4. В самолётном режиме уровень 01 проходится целиком (победа, 3 звезды) — из кэша.
 * 5. Уровни в precache лежат с ревизией (?__WB_REVISION__), поэтому новая сборка не отдаёт
 *    старый JSON: обновление идёт по хэшу файла, а не «навсегда».
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9335;
const PROFILE = `${process.env.TEMP}\\nv-pwa-profile-${process.pid}`;
// По умолчанию — локальный preview; демо-стенд проверяем так:
//   $env:NV_PWA_BASE='https://game.itmeh.ru'; node tools/pwa-check.mjs
const BASE = process.env.NV_PWA_BASE ?? 'http://localhost:4173';
const NIGHT_WIDTH = 56;
const SHOTS = fileURLToPath(new URL('../docs/context/screens/', import.meta.url));

mkdirSync(PROFILE, { recursive: true });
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
await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: 1280,
  height: 800,
  deviceScaleFactor: 1,
  mobile: false,
});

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

async function waitFor(expression, label, timeout = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      if (await evalPage(expression)) return;
    } catch {
      // Страница ещё грузится или перезагружается после активации SW.
    }
    await sleep(200);
  }
  throw new Error(`Не дождались: ${label}`);
}

async function click(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(380);
}

async function setOffline(offline) {
  await send('Network.emulateNetworkConditions', {
    offline,
    latency: 0,
    downloadThroughput: offline ? 0 : -1,
    uploadThroughput: offline ? 0 : -1,
  });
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

function finish() {
  socket.close();
  chrome.kill();
  try {
    rmSync(PROFILE, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch {
    // Профиль мог остаться заблокированным — не мешает результату.
  }
  console.log(`\n${checks.join('\n')}`);
  console.log(`\nОшибок консоли: ${consoleProblems.length}`);
  for (const problem of consoleProblems) console.log(`  - ${problem}`);
  console.log(failures === 0 ? '\nПроверки PWA пройдены.' : `\nПровалено проверок: ${failures}`);
  process.exitCode = failures === 0 && consoleProblems.length === 0 ? 0 : 1;
}

// ── 1. Онлайн: манифест и регистрация SW ─────────────────────────────────
console.log('\nPWA: манифест и service worker');
await send('Page.navigate', { url: `${BASE}/` });
await sleep(1500);

const manifestHref = await evalPage(
  `document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? null`,
);
check('в документе есть ссылка на манифест', Boolean(manifestHref), String(manifestHref));

const manifest = await evalPage(`fetch(${JSON.stringify(manifestHref ?? '/manifest.webmanifest')})
  .then((response) => response.json()).catch(() => null)`);
check('манифест отдаётся и парсится', Boolean(manifest));
if (manifest) {
  check('name = NO VACANCY', manifest.name === 'NO VACANCY', String(manifest.name));
  check('short_name = NO VACANCY', manifest.short_name === 'NO VACANCY', String(manifest.short_name));
  check('start_url = /', manifest.start_url === '/', String(manifest.start_url));
  check('display = standalone', manifest.display === 'standalone', String(manifest.display));
  check('orientation = landscape', manifest.orientation === 'landscape', String(manifest.orientation));
  check('theme_color = #1B1B24', manifest.theme_color?.toUpperCase() === '#1B1B24', String(manifest.theme_color));
  check('background_color = #1B1B24', manifest.background_color?.toUpperCase() === '#1B1B24', String(manifest.background_color));
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  const sizes = icons.map((icon) => `${icon.sizes}:${icon.purpose ?? 'any'}`);
  check('иконки 192 и 512', sizes.includes('192x192:any') && sizes.includes('512x512:any'), sizes.join(' '));
  check('maskable-иконки есть', sizes.some((size) => size.endsWith(':maskable')), sizes.join(' '));
}

const swReady = await evalPage(`navigator.serviceWorker.ready.then((registration) => ({
  scope: registration.scope,
  active: Boolean(registration.active),
})).catch(() => null)`);
check('service worker активен', Boolean(swReady?.active), JSON.stringify(swReady));
check('scope = /', swReady?.scope === `${BASE}/`, String(swReady?.scope));

// После активации SW с clientsClaim страница под контролем; если нет — перезагружаемся.
await waitFor(`navigator.serviceWorker.controller !== null`, 'контроль service worker', 8000).catch(async () => {
  await send('Page.reload', { ignoreCache: false });
  await sleep(1200);
});
check('service worker контролирует страницу', await evalPage('navigator.serviceWorker.controller !== null'));

const cached = await evalPage(`(async () => {
  const names = await caches.keys();
  const entries = [];
  for (const name of names) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) entries.push(request.url);
  }
  return entries;
})()`);
const cachedPaths = (cached ?? []).map((url) => url.replace(BASE, ''));
const hasLevel = (n) => cachedPaths.some((path) => path.includes(`levels/level-${String(n).padStart(2, '0')}.json`));
const missingLevels = Array.from({ length: 12 }, (_, index) => index + 1).filter((n) => !hasLevel(n));
check('в кэше все 12 JSON уровней', missingLevels.length === 0, `нет: ${missingLevels.join(', ')}`);
check('в кэше манифест уровней', cachedPaths.some((path) => path.includes('levels/index.json')));
check('в кэше index.html', cachedPaths.some((path) => path.includes('index.html')));
check('в кэше иконки', cachedPaths.some((path) => path.includes('icons/icon-512.png')));
check(
  'уровни в precache с ревизией (свежесть после деплоя)',
  cachedPaths.some((path) => path.includes('levels/level-01.json?__WB_REVISION__')),
  cachedPaths.filter((path) => path.includes('level-01')).join(' '),
);

// ── 2. Офлайн: холодный старт с главной ─────────────────────────────────
console.log('\nОфлайн: холодный старт');
await setOffline(true);
await send('Page.navigate', { url: `${BASE}/` });
await sleep(2000);
const titleText = await evalPage(`({
  title: document.title,
  canvas: Boolean(document.querySelector('#game canvas')),
})`);
check('офлайн-старт: документ открылся', titleText?.title === 'NO VACANCY', JSON.stringify(titleText));
check('офлайн-старт: игра отрисовалась (canvas)', titleText?.canvas === true, JSON.stringify(titleText));

// ── 3. Офлайн: полный проход уровня 01 ──────────────────────────────────
console.log('\nОфлайн: уровень 01 целиком');
await send('Page.navigate', { url: `${BASE}/?debug=1&level=l01` });
await sleep(1500);
await waitFor(
  "!!(window.__NV_GAME__ && window.__NV_GAME__.scene.isActive('Puzzle') && window.__NV_GAME__.scene.getScene('Puzzle')['state'])",
  'уровень l01 офлайн',
);

const levelRequests = await evalPage(`Promise.all(
  Array.from({ length: 12 }, (_, index) => index + 1).map(async (n) => {
    const name = String(n).padStart(2, '0');
    const response = await fetch(\`/levels/level-\${name}.json\`);
    return { n, ok: response.ok, size: (await response.text()).length };
  }),
)`);
const brokenLevels = (levelRequests ?? []).filter((item) => !item.ok || item.size < 500);
check('офлайн: все 12 уровней читаются из кэша', brokenLevels.length === 0, JSON.stringify(levelRequests));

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
      selected: s['selectedId'],
    };
  })()`);
}

async function barCenter(bookingId) {
  const rect = await evalPage(`(() => {
    const s = window.__NV_GAME__.scene.getScene('Puzzle');
    const view = s['barViews'].get(${JSON.stringify(bookingId)});
    if (!view) return null;
    return { x: view.container.x + view.width / 2, y: view.container.y + view.height / 2 };
  })()`);
  if (!rect) throw new Error(`Нет бара ${bookingId}`);
  return rect;
}

async function clickBar(bookingId) {
  const point = await barCenter(bookingId);
  await click(point.x, point.y);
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

let state = await sceneState();
check('офлайн: уровень l01 открылся', state.levelId === 'l01', state.levelId);
check('офлайн: старт с конфликтами, 0 действий', state.used === 0, `${state.used}`);

for (const [booking, room] of [['b17', 6], ['b08', 2], ['b13', 4], ['b10', 3]]) {
  await clickBar(booking);
  await clickRoom(room);
}
state = await sceneState();
check('офлайн: уровень пройден за 4 действия', state.victory === true && state.used === 4, `действий ${state.used}`);
check('офлайн: 3 звезды и выручка 378 200', state.stars === 3 && state.revenue === 378200, `${state.stars} / ${state.revenue}`);

// Скриншот офлайновой победы — доказательство для status.md и build-and-deploy.md.
await sleep(700);
const offlineShot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(`${SHOTS}f4-offline-win.png`, Buffer.from(offlineShot.data, 'base64'));

// ── 4. Возврат в сеть ───────────────────────────────────────────────────
console.log('\nВозврат в сеть');
await setOffline(false);
await send('Page.navigate', { url: `${BASE}/` });
await sleep(1500);
const online = await evalPage(`({
  title: document.title,
  controller: navigator.serviceWorker.controller !== null,
})`);
check('после возврата в сеть страница открывается', online?.title === 'NO VACANCY', JSON.stringify(online));

finish();
