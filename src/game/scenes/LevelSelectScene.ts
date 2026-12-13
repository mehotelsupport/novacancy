import Phaser from 'phaser';
import { BRAND, UI_COLORS } from '../brand';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import type { LevelIndex } from '../level/types';
import { createButton } from '../ui/createButton';

const FONT = 'Inter, Segoe UI, sans-serif';
const CARD_WIDTH = 340;
const CARD_HEIGHT = 170;
const COLUMNS = 3;

function color(hex: string): number {
  return Phaser.Display.Color.HexStringToColor(hex).color;
}

/** Экран выбора уровня: карточки из манифеста public/levels/index.json. */
export class LevelSelectScene extends Phaser.Scene {
  private index: LevelIndex | null = null;

  constructor() {
    super('LevelSelect');
  }

  preload(): void {
    this.load.json('level-index', `${import.meta.env.BASE_URL}levels/index.json`);
  }

  create(): void {
    this.cameras.main.setBackgroundColor(BRAND.dark);
    this.children.removeAll(true);

    const raw = this.cache.json.get('level-index') as LevelIndex | undefined;
    this.index = raw && Array.isArray(raw.levels) ? raw : null;

    const background = this.add.graphics();
    background.fillStyle(color(UI_COLORS.surfaceDarkAlt), 0.55);
    background.fillRoundedRect(120, 40, GAME_WIDTH - 240, GAME_HEIGHT - 80, 24);
    background.lineStyle(1, color(UI_COLORS.line), 1);
    background.strokeRoundedRect(120, 40, GAME_WIDTH - 240, GAME_HEIGHT - 80, 24);

    this.add.text(GAME_WIDTH / 2, 66, 'ВЫБЕРИТЕ УРОВЕНЬ', {
      fontFamily: FONT,
      fontSize: '32px',
      fontStyle: 'bold',
      color: UI_COLORS.ink,
    }).setOrigin(0.5, 0);
    this.add.text(GAME_WIDTH / 2, 108, 'Правила отеля открываются по одному: перенос → кровати → категории → переезд → предоплата', {
      fontFamily: FONT,
      fontSize: '13px',
      color: UI_COLORS.inkMuted,
    }).setOrigin(0.5, 0);

    const levels = this.index?.levels ?? [];
    if (levels.length === 0) {
      this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'Манифест уровней не загрузился', {
        fontFamily: FONT,
        fontSize: '20px',
        color: UI_COLORS.danger,
      }).setOrigin(0.5);
    }

    levels.forEach((_, index) => {
      const column = index % COLUMNS;
      const row = Math.floor(index / COLUMNS);
      const x = GAME_WIDTH / 2 + (column - (COLUMNS - 1) / 2) * (CARD_WIDTH + 32);
      const y = 230 + row * (CARD_HEIGHT + 30);
      this.drawCard(index, x, y);
    });

    createButton(this, {
      x: GAME_WIDTH / 2,
      y: GAME_HEIGHT - 60,
      width: 200,
      height: 44,
      label: 'На титул',
      fillColor: UI_COLORS.surfaceDark,
      borderColor: UI_COLORS.inkMuted,
      textColor: UI_COLORS.ink,
      fontSize: 14,
      radius: 22,
      onClick: () => this.scene.start('Title'),
    });
  }

  private drawCard(index: number, x: number, y: number): void {
    const entry = this.index?.levels[index];
    if (!entry) return;

    const card = this.add.graphics();
    card.fillStyle(color(UI_COLORS.surfaceDark), 1);
    card.fillRoundedRect(x - CARD_WIDTH / 2, y - CARD_HEIGHT / 2, CARD_WIDTH, CARD_HEIGHT, 14);
    card.lineStyle(1.5, color(UI_COLORS.line), 1);
    card.strokeRoundedRect(x - CARD_WIDTH / 2, y - CARD_HEIGHT / 2, CARD_WIDTH, CARD_HEIGHT, 14);
    card.fillStyle(color(BRAND.pink), 1);
    card.fillRoundedRect(x - CARD_WIDTH / 2, y - CARD_HEIGHT / 2, 4, CARD_HEIGHT, 2);

    this.add.text(x - CARD_WIDTH / 2 + 24, y - CARD_HEIGHT / 2 + 20, String(entry.number).padStart(2, '0'), {
      fontFamily: FONT,
      fontSize: '38px',
      fontStyle: 'bold',
      color: BRAND.pink,
    }).setOrigin(0, 0);

    this.add.text(x - CARD_WIDTH / 2 + 24, y - CARD_HEIGHT / 2 + 78, entry.title, {
      fontFamily: FONT,
      fontSize: '21px',
      fontStyle: 'bold',
      color: UI_COLORS.ink,
    }).setOrigin(0, 0);

    const ruleLabel = this.add.text(x - CARD_WIDTH / 2 + 24, y - CARD_HEIGHT / 2 + 116, entry.rule, {
      fontFamily: FONT,
      fontSize: '12px',
      color: UI_COLORS.inkMuted,
    }).setOrigin(0, 0);

    card.fillStyle(color(UI_COLORS.line), 1);
    card.fillRoundedRect(ruleLabel.x, ruleLabel.y - 4, ruleLabel.width + 16, 22, 11);
    ruleLabel.setPosition(ruleLabel.x + 8, ruleLabel.y + 1);

    const hover = this.add.graphics();
    hover.lineStyle(2, color(UI_COLORS.success), 1);
    hover.strokeRoundedRect(x - CARD_WIDTH / 2 - 1, y - CARD_HEIGHT / 2 - 1, CARD_WIDTH + 2, CARD_HEIGHT + 2, 15);
    hover.setAlpha(0);
    hover.setDepth(5);

    const zone = this.add.zone(x, y, CARD_WIDTH, CARD_HEIGHT)
      .setDepth(10)
      .setInteractive({ useHandCursor: true });
    zone.on('pointerover', () => hover.setAlpha(1));
    zone.on('pointerout', () => hover.setAlpha(0));
    zone.on('pointerdown', () => {
      this.scene.start('Puzzle', { levelId: entry.id });
    });
  }
}
