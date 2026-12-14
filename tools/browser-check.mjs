/**
 * Проверка в headless Chrome через CDP: открывает страницы, собирает ошибки
 * консоли и сетевые сбои, делает скриншоты. Запуск: node tools/browser-check.mjs [url ...]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333;
const PROFILE = `${process.env.TEMP}\\nv-cdp-profile`;
const SHOTS = fileURLToPath(new URL('../docs/context/screens/', import.meta.url));

const defaults = [
  ['http://localhost:4173/?debug=1&level=l01', 'f3-l01.png'],
  ['http://localhost:4173/?debug=1&level=l02', 'f3-l02.png'],
  ['http://localhost:4173/?debug=1&level=l03', 'f3-l03.png'],
  ['http://localhost:4173/?debug=1&level=l04', 'f3-l04.png'],
  ['http://localhost:4173/?debug=1&level=l05', 'f3-l05.png'],
  ['http://localhost:4173/?debug=1&level=l06', 'f3-l06.png'],
  ['http://localhost:4173/?debug=1&level=l07', 'f3-l07.png'],
  ['http://localhost:4173/?debug=1&level=l08', 'f3-l08.png'],
  ['http://localhost:4173/?debug=1&level=l09', 'f3-l09.png'],
  ['http://localhost:4173/?debug=1&level=l10', 'f3-l10.png'],
  ['http://localhost:4173/?debug=1&level=l11', 'f3-l11.png'],
  ['http://localhost:4173/?debug=1&level=l12', 'f3-l12.png'],
];

const targets = process.argv.length > 2
  ? process.argv.slice(2).map((url) => [url, 'screen.png'])
  : defaults;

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
const events = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
    return;
  }
  if (message.method) events.push(message);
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
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: 1280,
  height: 800,
  deviceScaleFactor: 1,
  mobile: false,
});

mkdirSync(SHOTS, { recursive: true });

// Скриншоты снимаем с текущей сборки: снимаем PWA-кэш, иначе браузер отдаст старую.
await send('Page.navigate', { url: 'http://localhost:4173/?debug=1' });
await sleep(800);
await send('Runtime.evaluate', {
  expression: `(async () => {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    }
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
    return true;
  })()`,
  awaitPromise: true,
});
await send('Page.reload', { ignoreCache: true });
await sleep(600);

for (const [url, file] of targets) {
  events.length = 0;
  await send('Page.navigate', { url });
  await sleep(4000);

  const problems = events
    .filter((event) => event.method === 'Runtime.consoleAPICalled' && event.params.type === 'error')
    .map((event) => `console: ${event.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ')}`)
    .concat(events
      .filter((event) => event.method === 'Network.loadingFailed')
      .map((event) => `network: ${event.params.errorText} ${event.params.requestId}`))
    .concat(events
      .filter((event) => event.method === 'Log.entryAdded' && event.params.entry.level === 'error')
      .map((event) => `log: ${event.params.entry.text}`));

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${SHOTS}${file}`, Buffer.from(shot.data, 'base64'));

  const resources = await send('Runtime.evaluate', {
    expression: "performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('levels'))",
    returnByValue: true,
  });
  const text = await send('Runtime.evaluate', {
    expression: 'document.body.innerText',
    returnByValue: true,
  });

  console.log(`\n${url} → ${file}`);
  console.log(`  уровни в сети: ${JSON.stringify(resources.result.value)}`);
  console.log(`  текст на странице: ${JSON.stringify((text.result.value ?? '').trim().slice(0, 120))}`);
  console.log(`  ошибок: ${problems.length}`);
  for (const problem of problems) console.log(`   - ${problem}`);
}

socket.close();
chrome.kill();
process.exit(0);
