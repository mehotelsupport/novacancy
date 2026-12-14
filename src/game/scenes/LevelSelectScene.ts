import Phaser from 'phaser';
import { BRAND, UI_COLORS } from '../brand';
import { GAME_WIDTH, GAME_HEIGHT } from '../config';
import { todayKey } from '../daily';
import type { LevelIndex } from '../level/types';
import { Progress } from '../progress';
import { playSound } from '../sound';
import { createButton } from '../ui/createButton';
import { createSoundToggle } from '../ui/soundToggle';

const FONT = 'Inter, Segoe UI, sans-serif';

// Сетка 12 карточек: 4 колонки × 3 ряда.
const COLUMNS = 4;
const CARD_WIDTH = 236;
const CARD_HEIGHT = 144;
const GAP_X = 18;
const GAP_Y = 14;
const GRID_TOP = 128;

const STAR_SLOTS = 3;

// Позиции считаем функциями: GAME_WIDTH из config доступен только после инициализации модулей.
function cardCenterX(column: number): number {
  const total = COLUMNS * CARD_WIDTH + (COLUMNS - 1) * GAP_X;
  return (GAME_WIDTH - total) / 2 + CARD_WIDTH / 2 + column * (CARD_WIDTH + GAP_X);
}

function dailyBox(): { x: number; y: number; width: number; height: number } {
  return { x: GAME_WIDTH / 2, y: 632, width: 560, height: 48 };
}

function color(hex: string): number {
  return Phaser.Display.Color.HexStringToColor(hex).color;
}

/** Экран выбора уровня: 12 карточек со звёздами, замками, пазлом дня и сбросом прогресса. */
export class LevelSelectScene extends Phaser.Scene {
  private index: LevelIndex | null = null;
  private progress: Progress = Progress.load();
  private hint: Phaser.GameObjects.Text | null = null;
  private resetArmed = false;
  private resetTimer: Phaser.Time.TimerEvent | null = null;

  /** Позиции карточек — для браузерных проверок tools/play-check.mjs. */
  readonly cardCenters: Array<{ id: string; x: number; y: number; locked: boolean; stars: number }> = [];
  readonly dailyCenter = { x: 0, y: 0 };

  constructor() {
    super('LevelSelect');
  }

  preload(): void {
    this.load.json('level-index', `${import.meta.env.BASE_URL}levels/index.json`);
  }

  create(): void {
    this.cameras.main.setBackgroundColor(BRAND.dark);
    this.children.removeAll(true);
    this.progress = Progress.load();
    this.cardCenters.length = 0;
    this.resetArmed = false;
    this.resetTimer = null;

    const raw = this.cache.json.get('level-index') as LevelIndex | undefined;
    this.index = raw && Array.isArray(raw.levels) ? raw : null;

    const background = this.add.graphics();
    background.fillStyle(color(UI_COLORS.surfaceDarkAlt), 0.55);
    background.fillRoundedRect(100, 24, GAME_WIDTH - 200, GAME_HEIGHT - 48, 24);
    background.lineStyle(1, color(UI_COLORS.line), 1);
    background.strokeRoundedRect(100, 24, GAME_WIDTH - 200, GAME_HEIGHT - 48, 24);

    this.add.text(GAME_WIDTH / 2, 44, 'ВЫБЕРИТЕ УРОВЕНЬ', {
      fontFamily: FONT,
      fontSize: '30px',
      fontStyle: 'bold',
      color: UI_COLORS.ink,
    }).setOrigin(0.5, 0);
    this.add.text(GAME_WIDTH / 2, 86,
      'Переносы → кровати → апсейл и сплит → предоплаты и группы', {
        fontFamily: FONT,
        fontSize: '12px',
        color: UI_COLORS.inkMuted,
      }).setOrigin(0.5, 0);

    this.add.text(GAME_WIDTH - 132, 52, `★ ${this.progress.totalStars()} / 36`, {
      fontFamily: FONT,
      fontSize: '15px',
      fontStyle: 'bold',
      color: BRAND.pink,
    }).setOrigin(1, 0);

    const levels = this.index?.levels ?? [];
    if (levels.length === 0) {
      this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'Манифест уровней не загрузился', {
        fontFamily: FONT,
        fontSize: '20px',
        color: UI_COLORS.danger,
      }).setOrigin(0.5);
    }

    const orderedIds = levels.map((entry) => entry.id);
    levels.forEach((entry, index) => {
      const column = index % COLUMNS;
      const row = Math.floor(index / COLUMNS);
      const x = cardCenterX(column);
      const y = GRID_TOP + CARD_HEIGHT / 2 + row * (CARD_HEIGHT + GAP_Y);
      const stars = this.progress.starsFor(entry.id);
      const locked = !this.progress.isUnlocked(entry.id, orderedIds);
      this.cardCenters.push({ id: entry.id, x, y, locked, stars });
      this.drawCard(entry, x, y, stars, locked);
    });

    this.drawDailyCard();

    this.hint = this.add.text(GAME_WIDTH / 2, 688, '', {
      fontFamily: FONT,
      fontSize: '12px',
      color: UI_COLORS.inkMuted,
    }).setOrigin(0.5, 0);

    createButton(this, {
      x: 260,
      y: 728,
      width: 180,
      height: 40,
      label: 'На титул',
      fillColor: UI_COLORS.surfaceDark,
      borderColor: UI_COLORS.inkMuted,
      textColor: UI_COLORS.ink,
      fontSize: 14,
      radius: 20,
      onClick: () => this.scene.start('Title'),
    });

    createSoundToggle(this, 470, 728, 180, 40);

    this.createResetButton();
  }

  // ── карточки ────────────────────────────────────────────────────────────

  private drawCard(
    entry: { id: string; number: number; title: string; rule: string },
    x: number,
    y: number,
    stars: number,
    locked: boolean,
  ): void {
    const left = x - CARD_WIDTH / 2;
    const top = y - CARD_HEIGHT / 2;

    const card = this.add.graphics();
    card.fillStyle(color(locked ? UI_COLORS.surfaceDarkAlt : UI_COLORS.surfaceDark), 1);
    card.fillRoundedRect(left, top, CARD_WIDTH, CARD_HEIGHT, 14);
    card.lineStyle(1.5, color(UI_COLORS.line), 1);
    card.strokeRoundedRect(left, top, CARD_WIDTH, CARD_HEIGHT, 14);
    card.fillStyle(color(locked ? UI_COLORS.line : BRAND.pink), 1);
    card.fillRoundedRect(left, top, 4, CARD_HEIGHT, 2);

    this.add.text(left + 20, top + 12, String(entry.number).padStart(2, '0'), {
      fontFamily: FONT,
      fontSize: '30px',
      fontStyle: 'bold',
      color: locked ? UI_COLORS.inkMuted : BRAND.pink,
    }).setOrigin(0, 0);

    this.add.text(left + 20, top + 52, entry.title, {
      fontFamily: FONT,
      fontSize: '16px',
      fontStyle: 'bold',
      color: locked ? UI_COLORS.inkMuted : UI_COLORS.ink,
      wordWrap: { width: CARD_WIDTH - 40 },
    }).setOrigin(0, 0);

    const ruleLabel = this.add.text(left + 20, top + 86, entry.rule, {
      fontFamily: FONT,
      fontSize: '10px',
      color: UI_COLORS.inkMuted,
    }).setOrigin(0, 0);
    const badge = this.add.graphics();
    badge.fillStyle(color(UI_COLORS.line), 1);
    badge.fillRoundedRect(ruleLabel.x - 8, ruleLabel.y - 4, ruleLabel.width + 16, 20, 10);
    badge.setDepth(-1);
    ruleLabel.setDepth(1);

    for (let slot = 0; slot < STAR_SLOTS; slot += 1) {
      const filled = slot < stars;
      this.add.text(left + 22 + slot * 26, top + CARD_HEIGHT - 30, '★', {
        fontFamily: FONT,
        fontSize: '18px',
        color: filled ? BRAND.pink : UI_COLORS.line,
      }).setOrigin(0, 0).setShadow(0, 0, BRAND.pink, filled ? 8 : 0, false, true);
    }

    if (locked) {
      const shade = this.add.graphics();
      shade.fillStyle(color(UI_COLORS.surfaceDarkAlt), 0.78);
      shade.fillRoundedRect(left, top, CARD_WIDTH, CARD_HEIGHT, 14);
      this.drawLock(shade, left + CARD_WIDTH - 30, top + 32);
      this.add.text(x, y + 34, 'ЗАКРЫТО', {
        fontFamily: FONT,
        fontSize: '10px',
        fontStyle: 'bold',
        color: UI_COLORS.inkMuted,
        letterSpacing: 1.4,
      }).setOrigin(0.5, 0);
    }

    const hover = this.add.graphics();
    hover.lineStyle(2, color(UI_COLORS.success), 1);
    hover.strokeRoundedRect(left - 1, top - 1, CARD_WIDTH + 2, CARD_HEIGHT + 2, 15);
    hover.setAlpha(0).setDepth(5);

    const zone = this.add.zone(x, y, CARD_WIDTH, CARD_HEIGHT)
      .setDepth(10)
      .setInteractive({ useHandCursor: true });
    if (!locked) {
      zone.on('pointerover', () => hover.setAlpha(1));
      zone.on('pointerout', () => hover.setAlpha(0));
    }
    zone.on('pointerdown', () => {
      if (locked) {
        playSound('error');
        this.showHint('Уровень откроется после победы в предыдущем');
        return;
      }
      playSound('tap');
      this.scene.start('Puzzle', { levelId: entry.id });
    });
  }

  private drawLock(graphics: Phaser.GameObjects.Graphics, cx: number, cy: number): void {
    graphics.lineStyle(3, color(UI_COLORS.inkMuted), 1);
    graphics.beginPath();
    graphics.arc(cx, cy - 6, 10, Math.PI, 0, false);
    graphics.strokePath();
    graphics.fillStyle(color(UI_COLORS.inkMuted), 1);
    graphics.fillRoundedRect(cx - 14, cy - 6, 28, 22, 5);
  }

  // ── ежедневный пазл ─────────────────────────────────────────────────────

  private drawDailyCard(): void {
    const box = dailyBox();
    const dateKey = todayKey();
    const stars = this.progress.dailyStars(dateKey);
    const left = box.x - box.width / 2;
    const top = box.y - box.height / 2;
    this.dailyCenter.x = box.x;
    this.dailyCenter.y = box.y;

    const card = this.add.graphics();
    card.fillStyle(color(UI_COLORS.surfaceDark), 1);
    card.fillRoundedRect(left, top, box.width, box.height, 24);
    card.lineStyle(1.5, color(stars > 0 ? UI_COLORS.success : UI_COLORS.line), 1);
    card.strokeRoundedRect(left, top, box.width, box.height, 24);

    this.add.text(left + 24, top + 14, 'ПАЗЛ ДНЯ', {
      fontFamily: FONT,
      fontSize: '14px',
      fontStyle: 'bold',
      color: BRAND.cyan,
    }).setOrigin(0, 0);
    this.add.text(left + 150, top + 16, dateKey.split('-').reverse().join('.'), {
      fontFamily: FONT,
      fontSize: '12px',
      color: UI_COLORS.inkMuted,
    }).setOrigin(0, 0);

    const starText = stars > 0 ? '★'.repeat(stars) : 'ещё не пройден';
    this.add.text(left + box.width - 24, top + 14, starText, {
      fontFamily: FONT,
      fontSize: '14px',
      color: stars > 0 ? BRAND.pink : UI_COLORS.inkMuted,
    }).setOrigin(1, 0);

    const zone = this.add.zone(box.x, box.y, box.width, box.height)
      .setDepth(10)
      .setInteractive({ useHandCursor: true });
    zone.on('pointerover', () => card.lineStyle(2, color(UI_COLORS.success), 1));
    zone.on('pointerout', () => card.lineStyle(1.5, color(stars > 0 ? UI_COLORS.success : UI_COLORS.line), 1));
    zone.on('pointerdown', () => {
      playSound('tap');
      this.scene.start('Puzzle', { dailyDate: dateKey });
    });
  }

  // ── подсказка и сброс ───────────────────────────────────────────────────

  private showHint(message: string): void {
    this.hint?.setText(message);
    this.time.delayedCall(2200, () => {
      if (this.hint?.text === message) this.hint.setText('');
    });
  }

  private createResetButton(): void {
    const label = this.add.text(GAME_WIDTH - 130, 712, 'Сбросить прогресс', {
      fontFamily: FONT,
      fontSize: '11px',
      color: UI_COLORS.inkMuted,
    }).setOrigin(1, 0).setInteractive({ useHandCursor: true });

    label.on('pointerover', () => label.setColor(UI_COLORS.danger));
    label.on('pointerout', () => {
      if (!this.resetArmed) label.setColor(UI_COLORS.inkMuted);
    });
    label.on('pointerdown', () => {
      playSound('tap');
      if (!this.resetArmed) {
        this.resetArmed = true;
        label.setText('Точно? Нажмите ещё раз').setColor(UI_COLORS.danger);
        this.resetTimer?.remove(false);
        this.resetTimer = this.time.delayedCall(3200, () => {
          this.resetArmed = false;
          label.setText('Сбросить прогресс').setColor(UI_COLORS.inkMuted);
        });
        return;
      }
      this.resetTimer?.remove(false);
      this.progress.reset();
      this.scene.restart();
    });
  }
}
