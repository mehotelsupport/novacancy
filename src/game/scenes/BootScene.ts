import Phaser from 'phaser';
import { BRAND } from '../brand';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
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
    // ?level=l04 — быстрый вход в конкретный уровень для проверки и разработки.
    const requested = new URLSearchParams(window.location.search).get('level');
    if (requested && /^l\d{2}$/.test(requested)) {
      this.scene.start('Puzzle', { levelId: requested });
      return;
    }
    this.scene.start('Title');
  }
}
