import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vite';

// Демо живёт в корне домена game.itmeh.ru, поэтому base = '/'.
// PWA (Ф4): манифест, service worker и precache — всё строит vite-plugin-pwa.
export default defineConfig({
  base: '/',
  plugins: [
    VitePWA({
      // Новая сборка должна подхватываться без «залипания» старого кэша: новый SW
      // встаёт сразу, страница перезагружается сама (skipWaiting + clientsClaim ниже).
      registerType: 'autoUpdate',
      // Регистрацию делает src/main.ts через virtual:pwa-register: так приходит
      // событие «активировался новый SW» и страница сама перезагружается.
      injectRegister: null,
      manifest: {
        id: '/',
        name: 'NO VACANCY',
        short_name: 'NO VACANCY',
        description: 'Головоломка про шахматку отеля. Шах и мат в шахматке.',
        lang: 'ru',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'landscape',
        theme_color: '#1B1B24',
        background_color: '#1B1B24',
        categories: ['games', 'puzzle'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-1024.png', sizes: '1024x1024', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache: бандл, стили, документ, иконки и ВСЕ JSON уровней — игра работает офлайн.
        // Манифест plugin добавляет сам, поэтому *.webmanifest здесь не нужен.
        globPatterns: ['**/*.{js,css,html,png,svg,json}'],
        // SPA: любой навигационный запрос отдаём из кэша как index.html.
        navigateFallback: 'index.html',
        // Но не подменяем JSON уровней и ассеты документом: у них должен быть 404, а не HTML.
        navigateFallbackDenylist: [/^\/levels\//, /^\/assets\//, /^\/icons\//],
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
      },
      devOptions: {
        // В dev SW не нужен: иначе правки залипают в кэше.
        enabled: false,
      },
    }),
  ],
  server: {
    host: true,
    port: 5173,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    // Phaser целиком весит ~1.2 МБ (320 КБ gzip) — предупреждение о размере чанка не нужно.
    chunkSizeWarningLimit: 1500,
  },
});
