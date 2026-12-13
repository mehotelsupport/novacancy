import { defineConfig } from 'vitest/config';

// Юнит-тесты Ф3: уровни, формулы, прогресс и ежедневный пазл. Браузерные проверки — tools/play-check.mjs.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
