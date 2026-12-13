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
`levels/*.json` — 5 минут (имя без хэша, правки уровней подхватываются без переименования).
Сжатие — Caddy (`encode zstd gzip`), в nginx gzip выключен.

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
- [ ] `npm run build` — успешно
- [ ] `npm run check:levels` — уровни сходятся с целями (эталонные решения)
- [ ] `npm run preview -- --port 4173` + `npm run check:play` — сценарии в headless Chrome
- [ ] `npm run dev` — экран этапа открывается
- [ ] `status.md` обновлён, коммит в демо-ветку

`check:play` и `check:browser` запускают headless Chrome и ходят на `http://localhost:4173`,
поэтому сначала поднимаем `npm run preview`. `check:levels` собирает `tools/level-check.ts`
через Vite SSR в `.tmp/` (папка в `.gitignore`). Для отладки конкретного уровня в браузере —
`http://localhost:4173/?level=l04`; в консоли доступен `window.__NV_GAME__`.
