# Сборка, запуск и деплой — NO VACANCY

## Локально (разработка)

Нужен Node.js 20+ (в Ф0 проверено на Node 24) и npm.

```bash
cd "C:\AIProjects\mehotel no vacancy"
npm install
npm run dev        # http://localhost:5173
```

Полезно: `npm run typecheck` перед коммитом, `npm run build` — проверка прод-сборки.

## Прод-сборка

```bash
npm run build      # упадёт, если typecheck с ошибками
npm run preview    # локальная проверка dist/
```

Результат — `dist/` (статичные файлы, бэкенда нет).

## Демо на game.itmeh.ru

Статика в корне домена, HTTPS обязателен — так и сделано с 13.12.2026.

```bash
git push origin demo     # дальше всё делает GitHub Actions «deploy»
```

Что происходит: сборка на раннере → `dist/` уезжает архивом в `/home/game/.public.new` →
подмена `/home/game/public` → `docker compose up -d --force-recreate` → проверка
`https://game.itmeh.ru` (200) и заодно `reports.itmeh.ru/healthz` (чтобы не задеть отчёты).
Сборка упала — на сервере остаётся прежняя версия.

| Что | Где |
| --- | --- |
| Сервер | `91.229.8.212` (общий с отчётами), папка `/home/game` |
| Контейнер | `game-web` (`nginx:stable-alpine`), порты наружу не публикует |
| Сеть | внешняя `proxy`, алиас `game-web:80` |
| Домен и сертификат | `mehotel-infra`: `sites-reports/game.caddy`, workflow `deploy-reports` (вручную), секрет `GAME_DOMAIN` |
| Секреты `novacancy` | `SSH_HOST`, `SSH_USER`, `SSH_KEY` (ключ `~/.ssh/novacancy_deploy`) |
| Файлы сервиса | `deploy/docker-compose.yml`, `deploy/nginx.conf` |

Кэш: `assets/*` (в имени хэш) — год с `immutable`; `index.html`, `sw.js`, манифест — `no-cache`;
`levels/*.json` — 5 минут (имя без хэша, правки уровней подхватываются без переименования);
`icons/*` — сутки. Типы: манифест — `application/manifest+json` (иначе Chrome ругается,
по умолчанию nginx отдаёт `octet-stream`), `sw.js` — `application/javascript`. Сжатие — Caddy
(`encode zstd gzip`), в nginx gzip выключен. Workflow «deploy» после выкатки проверяет 200
у `/`, основного JS-ассета, `/manifest.webmanifest` и `/sw.js`.

## PWA: установка на домашний экран и офлайн (Ф4)

`npm run build` вместе с `dist/` собирает `sw.js`, `workbox-*.js` и `manifest.webmanifest`
(`vite-plugin-pwa`, режим `generateSW`). Service worker кэширует игру целиком: документ, бандл,
стили, вордмарк, иконки и все 12 JSON уровней — после первого открытия игра работает без сети.

**Android (Chrome):**

1. Открыть https://game.itmeh.ru в Chrome (обычная вкладка, не инкогнито).
2. Меню ⋮ → **«Установить приложение»** (в старых Chrome — «Добавить на главный экран»).
3. Подтвердить «Установить». На домашнем экране появляется иконка NV; запуск — отдельным окном
   без адресной строки, landscape, фон `#1B1B24`.

**iOS (Safari):**

1. Открыть https://game.itmeh.ru **в Safari** (Chrome и Firefox на iOS не умеют ставить PWA).
2. Кнопка «Поделиться» (квадрат со стрелкой вверх) → **«На экран «Домой»»** → «Добавить».
3. Запуск с иконки — отдельным окном, без адресной строки. Safari не читает
   `orientation: landscape`, поэтому поворот экрана не блокируется — это ограничение iOS.

**Офлайн-проверка руками:** открыть игру один раз (чтобы SW скачал precache) → включить
самолётный режим → запустить с домашнего экрана → титул → любой уровень. Проверка без телефона:
`npm run preview -- --port 4173` в одном окне и `npm run check:pwa` в другом — он и эмулирует
офлайн, и проходит уровень 01. Тот же прогон против демо (проверяет реальный стенд, не localhost):

```powershell
$env:NV_PWA_BASE='https://game.itmeh.ru'; node tools/pwa-check.mjs
```

**Обновления.** `registerType: 'autoUpdate'`: новый SW встаёт сразу, страница перезагружается
один раз. После деплоя достаточно открыть игру — старая сборка не залипает. Если игра всё же
выглядит старой: закрыть и открыть заново (или в Chrome → «Обновить»), ручная чистка кэша
не нужна. Незаписанный ход при таком обновлении теряется — прогресс сохраняется только после
победы (задача в `status.md`).

**Отладочные входы.** `?level=lNN` и `window.__NV_GAME__` в прод-сборке работают только
с `?debug=1` (в `npm run dev` — всегда): https://game.itmeh.ru/?debug=1&level=l07.

**Режим теста Ф5.** https://game.itmeh.ru/?test=1&who=P1 — последовательность l01 → l04 → l07,
локальный лог и панель «ТЕСТ» с выгрузкой JSON; обычная ссылка и прогресс не меняются.
Установленная PWA стартует с `/` и query-параметр не получает, поэтому замер проводят по
ссылке в браузере (можно офлайн после первого открытия), а установку и офлайн — отдельно.
Подробности — `docs/context/test-plan.md`.

Если домен не открывается:

```bash
ssh root@91.229.8.212
ls /home/infra/sites                       # есть ли game.caddy
docker logs --tail 50 infra-caddy          # сертификат game.itmeh.ru, ошибки ACME
docker ps --filter name=game-web           # healthy?
docker logs --tail 50 game-web
curl -s -o /dev/null -w '%{http_code}\n' --resolve game.itmeh.ru:443:127.0.0.1 https://game.itmeh.ru/
```

- 502 — контейнер `game-web` не запущен или не в сети `proxy`;
- сертификата нет — A-запись домена смотрит не на `91.229.8.212`;
- отчёты упали одновременно — смотреть `reports-web`, `infra-caddy`; сервисы независимы, общий у них
  только Caddy и диск.

Перезалить только Caddy (без деплоя игры): `mehotel-infra` → Actions → `deploy-reports` →
Run workflow → подтверждение `reports.itmeh.ru`.

## Аналогии с вебом (для Антона)

- **PWA** — сайт, который браузер умеет «установить»: иконка на домашнем экране, отдельное окно,
  работа без сети. По сути обычный сайт + манифест + service worker (файл-посредник, который
  кэширует ассеты). Никакого стора.
- **Service worker** — как сервис-воркер в браузере: перехватывает запросы и отдаёт из кэша.
- **Capacitor (Ф6)** — упаковщик: берёт нашу веб-сборку и кладёт в нативную оболочку
  Android/iOS. Аналог: сайт в iframe внутри приложения, но с доступом к нативным API.
- **APK** — файл-установщик Android, как `.exe` для Windows: собирается Gradle (аналог
  `npm run build` для Android), подписывается ключом (аналог TLS-сертификата, но для кода) и
  ставится на телефон/в Google Play.
- **IPA** — то же для iOS, собирается Xcode, подписывается сертификатом Apple; установка на
  тест — через TestFlight.

## Проверки перед сдачей этапа

- [ ] `npm run typecheck` — чисто
- [ ] `npm run build` — успешно (в конце печатает precache и `sw.js`)
- [ ] `npm run check:levels` — уровни сходятся с целями (эталонные решения)
- [ ] `npm run preview -- --port 4173` + `npm run check:play` — сценарии в headless Chrome
- [ ] `npm run check:pwa` — манифест, service worker, 12 уровней в кэше, офлайн-проход
- [ ] `npm run check:test` — режим `?test=1`: лог, JSON-экспорт, нет утечки разблокировки
- [ ] `npm run dev` — экран этапа открывается
- [ ] `status.md` обновлён, коммит в демо-ветку

`check:play`, `check:pwa` и `check:browser` запускают headless Chrome и ходят на
`http://localhost:4173`, поэтому сначала поднимаем `npm run preview`. `check:play` и
`check:browser` перед прогоном удаляют service worker и его кэш: иначе браузер отдаёт сборку,
закэшированную прошлым прогоном, и проверка врёт. `check:pwa`, наоборот, работает с кэшем —
он для того и нужен.

`check:levels` собирает `tools/level-check.ts` через Vite SSR в `.tmp/` (папка в `.gitignore`).
Иконки пересобираются из `assets/brand/icon-nv.png` скриптом `python tools/make-icons.py`
(нужен Pillow; готовые PNG коммитятся, в сборке скрипт не участвует). Для отладки конкретного
уровня в браузере — `http://localhost:4173/?debug=1&level=l04`; в консоли доступен
`window.__NV_GAME__`.
