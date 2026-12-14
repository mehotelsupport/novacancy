import Phaser from 'phaser';
import { BRAND, UI_COLORS } from '../brand';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { createButton } from '../ui/createButton';
import { createSoundToggle } from '../ui/soundToggle';
import { ASSET_KEYS } from './BootScene';

/** 8 комнат × 14 ночей — формат MVP. Здесь только декоративная подложка будущей шахматки. */
const ROOMS = 8;
const NIGHTS = 14;

/** Титульный экран: вордмарк, слоган и запуск первого уровня. */
export class TitleScene extends Phaser.Scene {
  constructor() {
    super('Title');
  }

  create(): void {
    this.cameras.main.setBackgroundColor(BRAND.dark);
    this.drawChessboardBackdrop();

    this.add
      .image(GAME_WIDTH / 2, GAME_HEIGHT / 2 - 60, ASSET_KEYS.wordmark)
      .setDisplaySize(560, 324)
      .setAlpha(0.95);

    this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2 + 190, 'Шах и мат в шахматке', {
        fontFamily: 'Inter, Segoe UI, sans-serif',
        fontSize: '40px',
        color: BRAND.pink,
      })
      .setOrigin(0.5)
      .setShadow(0, 0, BRAND.pink, 18, false, true);

    createButton(this, {
      x: GAME_WIDTH / 2,
      y: GAME_HEIGHT / 2 + 250,
      width: 240,
      height: 64,
      label: 'ИГРАТЬ',
      fillColor: BRAND.pink,
      textColor: BRAND.text,
      fontSize: 20,
      radius: 32,
      onClick: () => this.scene.start('LevelSelect'),
    });

    this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT / 2 + 300, '12 уровней · 8 комнат · 14 ночей', {
        fontFamily: 'Inter, Segoe UI, sans-serif',
        fontSize: '16px',
        color: UI_COLORS.inkMuted,
      })
      .setOrigin(0.5)
      .setAlpha(0.8);

    createSoundToggle(this, GAME_WIDTH - 100, 30);

    // Напоминание, что офлайн-режим теперь штатный: игра ставится на домашний экран.
    this.add
      .text(GAME_WIDTH - 100, 52, 'ставится на домашний экран · играет офлайн', {
        fontFamily: 'Inter, Segoe UI, sans-serif',
        fontSize: '10px',
        color: UI_COLORS.inkMuted,
      })
      .setOrigin(0.5)
      .setAlpha(0.6);
  }

  /** Тонкая сетка «комнаты × ночи» — визуальный якорь, игровой логики тут нет. */
  private drawChessboardBackdrop(): void {
    const cell = 54;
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
    frame.lineStyle(2, Phaser.Display.Color.HexStringToColor(BRAND.cyan).color, 0.18);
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
