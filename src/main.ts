import './styles.css';
import Phaser from 'phaser';
import { registerSW } from 'virtual:pwa-register';
import { createGameConfig } from './game/config';
import { DEBUG_ENABLED } from './game/debug';
import { unlockAudio } from './game/sound';

// Service worker: precache всей игры, работа офлайн и обновление «без залипания».
// autoUpdate в vite.config.ts + этот вызов: когда активируется новый SW, страница
// перезагружается один раз, и игрок получает свежую сборку, а не старый кэш.
registerSW({ immediate: true });

const game = new Phaser.Game(createGameConfig('game'));

// Звук создаём только после первого касания: до жеста браузер держит AudioContext
// в состоянии suspended, и попытка играть даёт тишину (а в Safari — предупреждение).
window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });

if (DEBUG_ENABLED) {
  // Отладочный доступ из консоли браузера: только dev или ?debug=1 (см. src/game/debug.ts).
  (window as unknown as { __NV_GAME__: Phaser.Game }).__NV_GAME__ = game;
}

window.addEventListener('beforeunload', () => {
  game.destroy(true);
});
