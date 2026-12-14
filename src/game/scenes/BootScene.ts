import Phaser from 'phaser';
import { BRAND } from '../brand';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { requestedLevel } from '../debug';
import { TEST_MODE } from '../testMode';
import { testLog } from '../testLog';
import wordmarkUrl from '../../../assets/brand/wordmark-no-vacancy.png';

export const ASSET_KEYS = {
  wordmark: 'brand-wordmark',
} as const;

/** Загружает брендовые ассеты, показывает прогресс и уходит на титульный экран. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    const label = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'NO VACANCY', {
        fontFamily: 'Inter, Segoe UI, sans-serif',
        fontSize: '48px',
        fontStyle: 'bold',
        color: BRAND.cyan,
      })
      .setOrigin(0.5);

    this.load.on('progress', (value: number) => {
      label.setAlpha(0.35 + value * 0.65);
    });

    this.load.image(ASSET_KEYS.wordmark, wordmarkUrl);
  }

  create(): void {
    // ?level=l04 — быстрый вход в уровень. В прод-сборке работает только с ?debug=1.
    const level = requestedLevel();
    if (level) {
      this.scene.start('Puzzle', { levelId: level });
      return;
    }
    // Режим теста Ф5 (?test=1): сразу на нужный уровень последовательности l01 → l04 → l07.
    if (TEST_MODE) {
      const testLevel = testLog.bootLevelId();
      if (testLevel) {
        this.scene.start('Puzzle', { levelId: testLevel });
        return;
      }
    }
    this.scene.start('Title');
  }
}
