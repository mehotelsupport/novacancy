import { defineConfig } from 'vite';

// Демо живёт в корне домена game.itmeh.ru, поэтому base = '/'.
// Для PWA (этап Ф4) сюда добавится vite-plugin-pwa.
export default defineConfig({
  base: '/',
  server: {
    host: true,
    port: 5173,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
});
