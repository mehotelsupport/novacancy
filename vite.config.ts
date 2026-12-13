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
    // Phaser целиком весит ~1.2 МБ (320 КБ gzip) — предупреждение о размере чанка не нужно.
    chunkSizeWarningLimit: 1500,
  },
});
