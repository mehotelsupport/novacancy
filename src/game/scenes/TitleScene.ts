import Phaser from 'phaser';
import { BRAND } from '../brand';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { ASSET_KEYS } from './BootScene';

/** 8 комнат × 14 ночей — формат MVP. Здесь только декоративная подложка будущей шахматки. */
const ROOMS = 8;
const NIGHTS = 14;

/** Титульный экран-заглушка этапа Ф0: вордмарк, слоган, декоративная сетка. */
export class TitleScene extends Phaser.Scene {
  constructor() {
    super('Title');
  }

  create(): void {
    this.cameras.main.setBackgroundColor(BRAND.dark);
    this.drawChessboardBackdrop();

    this.add
      .image(GAME_WIDTH / 2, GAME_HEIGHT / 2 - 60, ASSET_KEYS.wordmark)
      .setDisplaySize(620, 358)
      .setAlpha(0.95);

    this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2 + 190, 'Шах и мат в шахматке', {
        fontFamily: 'Inter, Segoe UI, sans-serif',
        fontSize: '40px',
        color: BRAND.pink,
      })
      .setOrigin(0.5)
      .setShadow(0, 0, BRAND.pink, 18, false, true);

    this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2 + 262, 'ЭТАП Ф0 · КАРКАС СОБРАН', {
        fontFamily: 'Inter, Segoe UI, sans-serif',
        fontSize: '20px',
        color: '#FFFFFF',
      })
      .setOrigin(0.5)
      .setAlpha(0.55);

    this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT - 48, 'дальше: Ф1 — ядро пазла', {
        fontFamily: 'Inter, Segoe UI, sans-serif',
        fontSize: '18px',
        color: BRAND.cyan,
      })
      .setOrigin(0.5)
      .setAlpha(0.7);
  }

  /** Тонкая сетка «комнаты × ночи» — визуальный якорь, игровой логики тут нет. */
  private drawChessboardBackdrop(): void {
    const cell = 46;
    const width = NIGHTS * cell;
    const height = ROOMS * cell;
    const x0 = (GAME_WIDTH - width) / 2;
    const y0 = (GAME_HEIGHT - height) / 2;

    const grid = this.add.graphics();
    grid.lineStyle(1, 0xffffff, 0.05);
    for (let row = 0; row <= ROOMS; row += 1) {
      grid.lineBetween(x0, y0 + row * cell, x0 + width, y0 + row * cell);
    }
    for (let col = 0; col <= NIGHTS; col += 1) {
      grid.lineBetween(x0 + col * cell, y0, x0 + col * cell, y0 + height);
    }

    const frame = this.add.graphics();
    frame.lineStyle(2, 0x8fe9f5, 0.18);
    frame.strokeRect(x0, y0, width, height);

    this.tweens.add({
      targets: [grid, frame],
      alpha: { from: 0.45, to: 1 },
      duration: 2400,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
}
