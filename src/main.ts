import './styles.css';
import Phaser from 'phaser';
import { registerSW } from 'virtual:pwa-register';
import { createGameConfig } from './game/config';
import { DEBUG_ENABLED } from './game/debug';
import { TEST_MODE, TEST_WHO } from './game/testMode';
import { testLog } from './game/testLog';
import { mountTestPanel } from './game/testPanel';
import { unlockAudio } from './game/sound';

// Service worker: precache всей игры, работа офлайн и обновление «без залипания».
// autoUpdate в vite.config.ts + этот вызов: когда активируется новый SW, страница
// перезагружается один раз, и игрок получает свежую сборку, а не старый кэш.
registerSW({ immediate: true });

// Тестовый режим Ф5 включается только явным `?test=1`. Обычная ссылка без параметров
// не создаёт сессию, не показывает панель и не пишет в nv.progress.v1.
if (TEST_MODE) {
  testLog.init(TEST_WHO);
  window.addEventListener('pagehide', () => {
    testLog.endCurrentAttempt('interrupted');
  });
}

const game = new Phaser.Game(createGameConfig('game'));

// Звук создаём только после первого касания: до жеста браузер держит AudioContext
// в состоянии suspended, и попытка играть даёт тишину (а в Safari — предупреждение).
window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });

if (DEBUG_ENABLED || TEST_MODE) {
  // Отладочный доступ из консоли браузера: dev, ?debug=1 или тестовый режим ?test=1.
  (window as unknown as { __NV_GAME__: Phaser.Game }).__NV_GAME__ = game;
}

if (TEST_MODE) {
  interface TestBridge {
    json: () => string;
    log: () => ReturnType<typeof testLog.getExport>;
    session: () => ReturnType<typeof testLog.getSession>;
    finish: () => void;
    skip: () => void;
    newSession: (who?: string | null) => void;
    startLevel: (levelId: string) => void;
    nextLevel: () => ReturnType<typeof testLog.nextAfterLastAttempt>;
  }

  const startTestLevel = (levelId: string): void => {
    const active = game.scene.getScenes(true)[0];
    if (!active) {
      game.scene.start('Puzzle', { levelId });
      return;
    }
    if (active.scene.key === 'Puzzle') {
      active.scene.restart({ levelId });
    } else {
      active.scene.start('Puzzle', { levelId });
    }
  };

  (window as unknown as { __NV_TEST__: TestBridge }).__NV_TEST__ = {
    json: () => testLog.exportJson(),
    log: () => testLog.getExport(),
    session: () => testLog.getSession(),
    finish: () => testLog.finishSession(),
    skip: () => testLog.skipActiveAttempt(),
    newSession: (who?: string | null) => testLog.newSession(who ?? null),
    startLevel: startTestLevel,
    nextLevel: () => testLog.nextAfterLastAttempt(),
  };

  mountTestPanel({ startLevel: startTestLevel });
}

window.addEventListener('beforeunload', () => {
  game.destroy(true);
});
