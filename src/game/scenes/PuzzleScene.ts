import Phaser from 'phaser';
import { BOOKING_STATUS_COLOR, BRAND, UI_COLORS } from '../brand';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { formatMoney, nightsText } from '../format';
import { BED_SHORT, bedFits } from '../level/beds';
import { parseLevel } from '../level/parseLevel';
import type { Level, LevelIndex } from '../level/types';
import { PuzzleState } from '../puzzle/PuzzleState';
import type { BookingState, CancelledBooking } from '../puzzle/PuzzleState';
import { generateDailyPuzzle, isDateKey } from '../daily';
import { Progress } from '../progress';
import { playSound } from '../sound';
import { TEST_MODE, isTestLevel } from '../testMode';
import { testLog } from '../testLog';
import { createButton } from '../ui/createButton';
import { createSoundToggle } from '../ui/soundToggle';

const FONT = 'Inter, Segoe UI, sans-serif';

const FIELD_LEFT = 20;
const ROOM_COLUMN_WIDTH = 140;
const GRID_LEFT = FIELD_LEFT + ROOM_COLUMN_WIDTH;
const NIGHT_WIDTH = 56;
const GRID_RIGHT = 944;
const FIELD_WIDTH = GRID_RIGHT - FIELD_LEFT;
const HEADER_HEIGHT = 92;
const NIGHTS_TOP = 124;
const NIGHTS_HEADER_HEIGHT = 36;
const ROWS_TOP = NIGHTS_TOP + NIGHTS_HEADER_HEIGHT;
const ROW_HEIGHT = 66;
const GRID_BOTTOM = 688;
const GOALS_X = 964;
const GOALS_WIDTH = 296;
const ACTION_Y = 748;
const ACTION_HEIGHT = 48;
// Полоса между сеткой (688) и панелью действий: легенда сверху, тост снизу.
// Раньше тост висел на y=710 и накрывал легенду — теперь у каждого своя строка.
const LEGEND_Y = 690;
const TOAST_Y = 728;

const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'] as const;
const MONTHS = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
] as const;
const STATUS_LEGEND = [
  { status: 'paid', title: 'Оплачено' },
  { status: 'unpaid', title: 'Не оплачено' },
  { status: 'overdue', title: 'Просрочено' },
  { status: 'checkedIn', title: 'Заехал' },
  { status: 'group', title: 'Группа' },
] as const;

type Mode =
  | { kind: 'split'; bookingId: string; night: number | null }
  | { kind: 'merge'; bookingId: string };

interface BarView {
  container: Phaser.GameObjects.Container;
  width: number;
  height: number;
}

interface ActiveDrag {
  bookingId: string;
  pointerId: number;
  startX: number;
  startY: number;
  dragging: boolean;
}

function color(hex: string): number {
  return Phaser.Display.Color.HexStringToColor(hex).color;
}

function overlaps(a: { from: number; to: number }, b: { from: number; to: number }): boolean {
  return a.from < b.to && b.from < a.to;
}

function actionsLabel(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return 'действий';
  if (last === 1) return 'действие';
  if (last >= 2 && last <= 4) return 'действия';
  return 'действий';
}

/** Имя файла уровня по id: l04 → level-04.json. */
export function levelFile(levelId: string): string {
  const number = levelId.replace(/^l/, '');
  return `level-${number.padStart(2, '0')}.json`;
}

/** Основной экран уровня: шахматка, ходы, деньги, лояльность и звёзды. */
export class PuzzleScene extends Phaser.Scene {
  private levelId = 'l01';
  private dailyDate: string | null = null;
  private progress: Progress = Progress.load();
  private state!: PuzzleState;
  private index: LevelIndex | null = null;

  private staticLayer: Phaser.GameObjects.Container | null = null;
  private highlightLayer: Phaser.GameObjects.Container | null = null;
  private boardLayer: Phaser.GameObjects.Container | null = null;
  private hudLayer: Phaser.GameObjects.Container | null = null;
  private goalsLayer: Phaser.GameObjects.Container | null = null;
  private actionLayer: Phaser.GameObjects.Container | null = null;

  private barViews = new Map<string, BarView>();
  private selectedId: string | null = null;
  private mode: Mode | null = null;
  private selectionTween: Phaser.Tweens.Tween | null = null;
  private activeDrag: ActiveDrag | null = null;
  private ghost: Phaser.GameObjects.Container | null = null;
  private hoverRoom: string | null = null;
  private toast: Phaser.GameObjects.Container | null = null;
  private toastTimer: Phaser.Time.TimerEvent | null = null;
  private victoryOverlay: Phaser.GameObjects.Container | null = null;
  private victoryButtons: Phaser.GameObjects.Container | null = null;
  private victoryShown = false;
  private isAnimating = false;

  constructor() {
    super('Puzzle');
  }

  init(data: { levelId?: string; dailyDate?: string }): void {
    this.levelId = data.levelId ?? 'l01';
    this.dailyDate = data.dailyDate ?? null;
  }

  preload(): void {
    this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'Загрузка уровня', {
      fontFamily: FONT,
      fontSize: '24px',
      color: UI_COLORS.ink,
    }).setOrigin(0.5);
    const base = import.meta.env.BASE_URL;
    // Ежедневный пазл генерируется в памяти, файл уровня не нужен.
    if (!this.dailyDate) {
      this.load.json(`level:${this.levelId}`, `${base}levels/${levelFile(this.levelId)}`);
    }
    this.load.json('level-index', `${base}levels/index.json`);
  }

  create(): void {
    this.cameras.main.setBackgroundColor(BRAND.dark);
    this.children.removeAll(true);

    const index = this.cache.json.get('level-index') as LevelIndex | undefined;
    this.index = index && Array.isArray(index.levels) ? index : null;
    this.progress = Progress.load();

    let level: Level;
    try {
      if (this.dailyDate) {
        if (!isDateKey(this.dailyDate)) throw new Error('Некорректная дата ежедневного пазла');
        level = parseLevel(generateDailyPuzzle(this.dailyDate).level, 'Пазл дня');
      } else {
        level = parseLevel(this.cache.json.get(`level:${this.levelId}`), levelFile(this.levelId));
      }
    } catch (error: unknown) {
      this.showLevelError(error);
      return;
    }

    this.state = new PuzzleState(level);
    if (TEST_MODE) this.startTestAttempt();
    this.victoryShown = false;
    this.isAnimating = false;
    this.victoryOverlay = null;
    this.victoryButtons = null;
    this.selectedId = null;
    this.mode = null;
    this.hoverRoom = null;
    this.barViews.clear();

    this.staticLayer = this.add.container(0, 0).setDepth(0);
    this.highlightLayer = this.add.container(0, 0).setDepth(10);
    this.boardLayer = this.add.container(0, 0).setDepth(20);
    this.hudLayer = this.add.container(0, 0).setDepth(30);
    this.goalsLayer = this.add.container(0, 0).setDepth(40);
    this.actionLayer = this.add.container(0, 0).setDepth(50);

    this.drawStatic(level);
    this.createRowInput(level);
    this.setupInput();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown, this);
    this.refresh();
  }

  private showLevelError(error: unknown): void {
    const message = error instanceof Error ? error.message : `${levelFile(this.levelId)}: неизвестная ошибка`;
    this.add.text(GAME_WIDTH / 2, 290, 'Уровень не загрузился', {
      fontFamily: FONT,
      fontSize: '34px',
      fontStyle: 'bold',
      color: UI_COLORS.ink,
    }).setOrigin(0.5);
    this.add.text(GAME_WIDTH / 2, 355, message, {
      fontFamily: FONT,
      fontSize: '16px',
      color: UI_COLORS.danger,
      align: 'center',
      wordWrap: { width: 820 },
    }).setOrigin(0.5);
    createButton(this, {
      x: GAME_WIDTH / 2 - 110,
      y: 480,
      width: 200,
      height: 52,
      label: 'К уровням',
      fillColor: UI_COLORS.surfaceDark,
      borderColor: UI_COLORS.inkMuted,
      textColor: UI_COLORS.ink,
      radius: 26,
      onClick: () => this.scene.start('LevelSelect'),
    });
    createButton(this, {
      x: GAME_WIDTH / 2 + 110,
      y: 480,
      width: 200,
      height: 52,
      label: 'Обновить',
      fillColor: BRAND.pink,
      textColor: BRAND.text,
      radius: 26,
      onClick: () => window.location.reload(),
    });
  }

  // ── статика: шапка, сетка, легенда ──────────────────────────────────────

  private drawStatic(level: Level): void {
    const layer = this.staticLayer;
    if (!layer) return;
    const gridWidth = level.nights * NIGHT_WIDTH;
    const rowsHeight = level.rooms.length * ROW_HEIGHT;

    const header = this.add.graphics();
    header.fillStyle(color(UI_COLORS.line), 1);
    header.fillRect(0, 0, GAME_WIDTH, HEADER_HEIGHT);
    layer.add(header);

    layer.add(this.add.text(20, 8, level.title, {
      fontFamily: FONT,
      fontSize: '24px',
      fontStyle: 'bold',
      color: UI_COLORS.ink,
    }));
    layer.add(this.add.text(20, 40, level.number === 0
      ? `Пазл дня · ${level.subtitle}`
      : `Уровень ${level.number} · ${level.subtitle}`, {
      fontFamily: FONT,
      fontSize: '12px',
      color: UI_COLORS.inkMuted,
    }));

    const background = this.add.graphics();
    const start = Date.parse(`${level.startDate}T00:00:00.000Z`);
    for (let night = 1; night <= level.nights; night += 1) {
      const date = new Date(start + (night - 1) * 86_400_000);
      const weekday = date.getUTCDay();
      const weekend = weekday === 0 || weekday === 6;
      const x = GRID_LEFT + (night - 1) * NIGHT_WIDTH;
      if (night % 2 === 0) {
        background.fillStyle(color(UI_COLORS.surfaceDarkAlt), 1);
        background.fillRect(x, ROWS_TOP, NIGHT_WIDTH, rowsHeight);
      }
      if (weekend) {
        background.fillStyle(0xffffff, 0.025);
        background.fillRect(x, NIGHTS_TOP, NIGHT_WIDTH, NIGHTS_HEADER_HEIGHT + rowsHeight);
      }
      const centerX = x + NIGHT_WIDTH / 2;
      layer.add(this.add.text(centerX, NIGHTS_TOP + 2, `${date.getUTCDate()}`, {
        fontFamily: FONT,
        fontSize: '16px',
        fontStyle: 'bold',
        color: weekend ? BRAND.pink : UI_COLORS.ink,
      }).setOrigin(0.5, 0));
      layer.add(this.add.text(centerX, NIGHTS_TOP + 23, WEEKDAYS[weekday] ?? '', {
        fontFamily: FONT,
        fontSize: '10px',
        color: UI_COLORS.inkMuted,
      }).setOrigin(0.5, 0));
    }

    level.rooms.forEach((_room, index) => {
      const y = ROWS_TOP + index * ROW_HEIGHT;
      background.fillStyle(color(index % 2 === 0 ? UI_COLORS.surfaceDark : UI_COLORS.surfaceDarkAlt), 1);
      background.fillRect(FIELD_LEFT, y, ROOM_COLUMN_WIDTH, ROW_HEIGHT);
    });
    layer.add(background);

    const startDate = new Date(start);
    layer.add(this.add.text(32, NIGHTS_TOP + 5, 'НОЧИ', {
      fontFamily: FONT,
      fontSize: '11px',
      fontStyle: 'bold',
      color: UI_COLORS.inkMuted,
      letterSpacing: 1.5,
    }));
    layer.add(this.add.text(32, NIGHTS_TOP + 21,
      `${MONTHS[startDate.getUTCMonth()] ?? ''} ${startDate.getUTCFullYear()}`, {
        fontFamily: FONT,
        fontSize: '10px',
        color: UI_COLORS.inkMuted,
      }));

    const grid = this.add.graphics();
    grid.lineStyle(1, color(UI_COLORS.line), 0.9);
    for (let night = 0; night <= level.nights; night += 1) {
      const x = GRID_LEFT + night * NIGHT_WIDTH;
      grid.lineBetween(x, NIGHTS_TOP, x, ROWS_TOP + rowsHeight);
    }
    for (let row = 0; row <= level.rooms.length; row += 1) {
      const y = ROWS_TOP + row * ROW_HEIGHT;
      grid.lineBetween(FIELD_LEFT, y, GRID_LEFT + gridWidth, y);
    }
    grid.lineBetween(GRID_LEFT, NIGHTS_TOP, GRID_LEFT, ROWS_TOP + rowsHeight);
    layer.add(grid);

    this.drawLegend(level);
  }

  private drawLegend(level: Level): void {
    const layer = this.staticLayer;
    if (!layer) return;
    const statuses = new Set(level.bookings.map((booking) => booking.status));
    let x = FIELD_LEFT;
    for (const item of STATUS_LEGEND) {
      if (!statuses.has(item.status)) continue;
      const square = this.add.graphics();
      square.fillStyle(color(BOOKING_STATUS_COLOR[item.status]), 1);
      square.fillRoundedRect(x, LEGEND_Y + 3, 11, 11, 2);
      layer.add(square);
      const label = this.add.text(x + 17, LEGEND_Y, item.title, {
        fontFamily: FONT,
        fontSize: '12px',
        color: UI_COLORS.inkMuted,
      });
      layer.add(label);
      x += label.width + 34;
    }

    const dot = this.add.graphics();
    dot.fillStyle(color(UI_COLORS.success), 1);
    dot.fillCircle(x + 6, LEGEND_Y + 9, 4);
    layer.add(dot);
    const dotLabel = this.add.text(x + 15, LEGEND_Y, 'стык выезд/заезд', {
      fontFamily: FONT,
      fontSize: '12px',
      color: UI_COLORS.inkMuted,
    });
    layer.add(dotLabel);
    x += dotLabel.width + 34;

    const hasRisk = level.bookings.some((booking) => booking.cancelAtAction !== null);
    if (hasRisk) {
      const risk = this.add.graphics();
      risk.fillStyle(color(UI_COLORS.danger), 1);
      risk.fillCircle(x + 6, LEGEND_Y + 9, 4);
      layer.add(risk);
      const riskLabel = this.add.text(x + 15, LEGEND_Y, 'риск отмены', {
        fontFamily: FONT,
        fontSize: '12px',
        color: UI_COLORS.inkMuted,
      });
      layer.add(riskLabel);
      x += riskLabel.width + 34;
    }

    if (level.bookings.some((booking) => booking.prepaid) || level.actions.prepayment > 0) {
      const guard = this.add.graphics();
      guard.fillStyle(color(UI_COLORS.success), 1);
      guard.fillCircle(x + 6, LEGEND_Y + 9, 4);
      guard.lineStyle(1.5, color(UI_COLORS.success), 1);
      guard.strokeCircle(x + 6, LEGEND_Y + 9, 7);
      layer.add(guard);
      const guardLabel = this.add.text(x + 15, LEGEND_Y, 'предоплата', {
        fontFamily: FONT,
        fontSize: '12px',
        color: UI_COLORS.inkMuted,
      });
      layer.add(guardLabel);
      x += guardLabel.width + 34;
    }

    const categoryMismatch = level.bookings.some((booking) => {
      const room = level.rooms.find((item) => item.id === booking.room);
      if (!room) return false;
      return level.categories.findIndex((category) => category.id === room.category)
        !== level.categories.findIndex((category) => category.id === booking.category);
    });
    if (categoryMismatch) {
      const up = this.add.graphics();
      up.fillStyle(color(BRAND.pink), 1);
      up.fillRect(x, LEGEND_Y + 3, 4, 11);
      layer.add(up);
      const upLabel = this.add.text(x + 12, LEGEND_Y, 'апсейл', {
        fontFamily: FONT,
        fontSize: '12px',
        color: UI_COLORS.inkMuted,
      });
      layer.add(upLabel);
      x += 12 + upLabel.width + 24;

      const down = this.add.graphics();
      down.fillStyle(color(UI_COLORS.danger), 1);
      down.fillRect(x, LEGEND_Y + 3, 4, 11);
      layer.add(down);
      const downLabel = this.add.text(x + 12, LEGEND_Y, 'даунгрейд', {
        fontFamily: FONT,
        fontSize: '12px',
        color: UI_COLORS.inkMuted,
      });
      layer.add(downLabel);
    }
  }

  private createRowInput(level: Level): void {
    level.rooms.forEach((room, index) => {
      const y = ROWS_TOP + index * ROW_HEIGHT;
      const zone = this.add.zone(FIELD_LEFT, y, FIELD_WIDTH, ROW_HEIGHT)
        .setOrigin(0)
        .setDepth(5)
        .setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => this.onRowTap(room.id));

      // Номер комнаты — отдельная зона. На трёх дорожках бар весит 15 px, пальцем в него
      // не попасть; тап по номеру выбирает бронь этой комнаты по кругу.
      const numberZone = this.add.zone(FIELD_LEFT, y, ROOM_COLUMN_WIDTH, ROW_HEIGHT)
        .setOrigin(0)
        .setDepth(6)
        .setInteractive({ useHandCursor: true });
      numberZone.on('pointerdown', () => this.onRowTap(room.id));
    });
  }

  /** Тап по строке комнаты: цель хода, цель сплита или выбор брони по номеру комнаты. */
  private onRowTap(roomId: string): void {
    if (this.isAnimating || this.victoryShown) return;
    if (this.mode?.kind === 'split') {
      if (this.mode.night === null) {
        this.showToast('Сначала выберите ночь переезда в баре брони', 'info');
      } else {
        this.trySplit(roomId, this.mode.night);
      }
      return;
    }
    if (this.mode?.kind === 'merge') {
      this.showToast('Выберите вторую часть брони этого гостя', 'info');
      return;
    }
    if (this.selectedId) {
      const selected = this.state.booking(this.selectedId);
      const movableHere = this.state
        .roomBookings(roomId)
        .filter((booking) => booking.status !== 'checkedIn');
      // Повторный тап по номеру комнаты с выбранной броней листает брони этой комнаты:
      // так трёхдорожечная комната выбирается пальцем, без попадания в 15-пиксельный бар.
      if (selected && selected.room === roomId && movableHere.length > 1) {
        this.pickRoomBooking(roomId);
        return;
      }
      this.tryMove(this.selectedId, roomId);
      return;
    }
    this.pickRoomBooking(roomId);
  }

  /**
   * Выбор брони тапом по номеру комнаты. Нужен для комнат с тремя дорожками:
   * там бар 15 px, и попасть в него мышью/пальцем неудобно.
   */
  private pickRoomBooking(roomId: string): void {
    const movable = this.state
      .roomBookings(roomId)
      .filter((booking) => booking.status !== 'checkedIn')
      .sort((a, b) => a.from - b.from);
    if (movable.length === 0) {
      const hasFrozen = this.state.roomBookings(roomId).length > 0;
      this.showToast(
        hasFrozen ? 'В этой комнате только заехавшие брони — они заморожены' : 'В комнате нет броней',
        'info',
      );
      return;
    }
    if (this.state.actionsLeft === 0) {
      this.showToast('Действия закончились — отмените ход или начните заново', 'bad');
      return;
    }
    const ids = movable.map((booking) => booking.id);
    const current = this.selectedId ? ids.indexOf(this.selectedId) : -1;
    const nextIndex = (current + 1) % ids.length;
    const nextId = ids[nextIndex];
    if (!nextId) return;
    this.clearSelection();
    this.selectedId = nextId;
    playSound('select');
    this.drawHighlights();
    this.drawActionBar();
    const booking = this.state.booking(nextId);
    if (booking) {
      const parts = [booking.guest, nightsText(booking.to - booking.from)];
      if (movable.length > 1) parts.push(`${nextIndex + 1} из ${movable.length}`);
      this.showToast(`${parts.join(' · ')} — выберите номер для переноса`, 'info');
    }
  }

  private setupInput(): void {
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);
    this.input.on('pointerdown', this.onGlobalPointerDown, this);
    this.input.keyboard?.on('keydown', this.onKeyDown, this);
  }

  private onShutdown(): void {
    if (TEST_MODE && this.state) {
      testLog.endCurrentAttempt('left', undefined, this.state.level.id);
    }
    this.input.off('pointermove', this.onPointerMove, this);
    this.input.off('pointerup', this.onPointerUp, this);
    this.input.off('pointerdown', this.onGlobalPointerDown, this);
    this.input.keyboard?.off('keydown', this.onKeyDown, this);
    this.selectionTween?.stop();
    this.toastTimer?.remove(false);
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.mode) {
        this.mode = null;
        this.drawHighlights();
        this.drawActionBar();
      } else {
        this.clearSelection();
      }
      return;
    }
    if (event.code === 'KeyZ' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!this.isAnimating && !this.victoryShown && this.state.undo()) {
        if (TEST_MODE) testLog.updateActions(this.state.level.id, this.state.usedActions);
        this.refresh();
      }
      return;
    }
    if (event.code === 'KeyR' && !event.ctrlKey && !event.metaKey && !this.isAnimating) {
      this.restartLevel();
    }
  }

  private onGlobalPointerDown(_pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]): void {
    if (over.length === 0 && !this.victoryShown) {
      if (this.mode) {
        this.mode = null;
        this.drawHighlights();
        this.drawActionBar();
      } else {
        this.clearSelection();
      }
    }
  }

  // ── перерисовка ─────────────────────────────────────────────────────────

  private refresh(): void {
    this.clearSelection();
    this.boardLayer?.destroy(true);
    this.hudLayer?.destroy(true);
    this.goalsLayer?.destroy(true);
    this.actionLayer?.destroy(true);
    this.barViews.clear();

    this.boardLayer = this.add.container(0, 0).setDepth(20);
    this.hudLayer = this.add.container(0, 0).setDepth(30);
    this.goalsLayer = this.add.container(0, 0).setDepth(40);
    this.actionLayer = this.add.container(0, 0).setDepth(50);

    this.drawRoomsAndBars();
    this.drawHud();
    this.drawGoals();
    this.drawActionBar();

    if (this.state.solved) this.showVictory();
  }

  private afterAction(): void {
    const event = this.state.lastEvent;
    if (TEST_MODE) testLog.updateActions(this.state.level.id, this.state.usedActions);
    this.refresh();
    if (event && !this.victoryShown) this.showToast(event.message, event.tone);
  }

  private drawRoomsAndBars(): void {
    const layer = this.boardLayer;
    if (!layer) return;
    const level = this.state.level;

    level.rooms.forEach((room, roomIndex) => {
      const bookings = this.state.roomBookings(room.id);
      const roomConflict = bookings.some((booking) => this.state.conflictsFor(booking.id) > 0);
      const y = ROWS_TOP + roomIndex * ROW_HEIGHT;

      if (roomConflict) {
        const marker = this.add.graphics();
        marker.fillStyle(color(UI_COLORS.conflict), 1);
        marker.fillRect(FIELD_LEFT, y, 3, ROW_HEIGHT);
        layer.add(marker);
      }
      layer.add(this.add.text(32, y + 8, room.id, {
        fontFamily: FONT,
        fontSize: '20px',
        fontStyle: 'bold',
        color: roomConflict ? UI_COLORS.conflict : UI_COLORS.ink,
      }));
      layer.add(this.add.text(32, y + 34, this.state.categoryTitle(room.category), {
        fontFamily: FONT,
        fontSize: '11px',
        color: UI_COLORS.inkMuted,
      }));
      layer.add(this.add.text(32, y + 49, BED_SHORT[room.bed], {
        fontFamily: FONT,
        fontSize: '9px',
        fontStyle: 'bold',
        color: UI_COLORS.inkMuted,
        letterSpacing: 1,
      }));

      this.drawRoomBars(roomIndex, bookings, roomConflict);
      this.drawJunctions(roomIndex, bookings);
    });

    for (const cancelled of this.state.cancelled) {
      this.drawCancelled(cancelled);
    }
  }

  private drawRoomBars(
    roomIndex: number,
    bookings: BookingState[],
    roomConflict: boolean,
  ): void {
    const layer = this.boardLayer;
    if (!layer) return;
    const lanes: BookingState[][] = [];
    const laneByBooking = new Map<string, number>();
    for (const booking of bookings) {
      let lane = 0;
      if (roomConflict) {
        lane = lanes.findIndex((items) => items.every((other) => !overlaps(booking, other)));
        if (lane < 0) lane = lanes.length;
      }
      if (!lanes[lane]) lanes[lane] = [];
      lanes[lane]?.push(booking);
      laneByBooking.set(booking.id, lane);
    }

    const laneCount = Math.max(1, lanes.length);
    const height = roomConflict ? Math.min(40, Math.floor((ROW_HEIGHT - 8) / laneCount) - 4) : 44;
    const laneStep = (ROW_HEIGHT - 8) / laneCount;

    for (const booking of bookings) {
      const lane = laneByBooking.get(booking.id) ?? 0;
      const x = GRID_LEFT + (booking.from - 1) * NIGHT_WIDTH + 3;
      const width = (booking.to - booking.from) * NIGHT_WIDTH - 6;
      const y = roomConflict
        ? ROWS_TOP + roomIndex * ROW_HEIGHT + 4 + lane * laneStep + (laneStep - height) / 2
        : ROWS_TOP + roomIndex * ROW_HEIGHT + (ROW_HEIGHT - height) / 2;
      const container = this.add.container(x, y);
      const graphics = this.add.graphics();
      const statusColor = color(BOOKING_STATUS_COLOR[booking.status]);
      graphics.fillStyle(statusColor, 1);
      graphics.fillRoundedRect(0, 0, width, height, 8);
      const roomCategory = this.state.level.rooms[roomIndex]?.category ?? booking.category;
      const diff = this.state.rankOf(roomCategory) - this.state.rankOf(booking.category);

      if (booking.paidUntil !== null && booking.paidUntil > booking.from && booking.paidUntil < booking.to) {
        const paidWidth = (booking.paidUntil - booking.from) * NIGHT_WIDTH;
        graphics.fillStyle(color(BOOKING_STATUS_COLOR.paid), 1);
        graphics.fillRoundedRect(0, 0, paidWidth, height, 8);
        graphics.fillRect(8, 0, paidWidth - 8, height);
      }

      const conflicted = this.state.conflictsFor(booking.id) > 0;
      if (booking.status === 'checkedIn') {
        graphics.lineStyle(2, color(UI_COLORS.ink), 0.65);
        graphics.strokeRoundedRect(2, 2, width - 4, height - 4, 6);
      }
      if (conflicted) {
        graphics.lineStyle(2, color(UI_COLORS.conflict), 1);
        graphics.strokeRoundedRect(0, 0, width, height, 8);
      }
      if (booking.id === this.selectedId) {
        graphics.lineStyle(3, color(UI_COLORS.success), 1);
        graphics.strokeRoundedRect(-1, -1, width + 2, height + 2, 9);
      }
      const risk = this.state.riskFor(booking.id);
      if (risk !== null) {
        graphics.lineStyle(2, color(UI_COLORS.danger), 0.9);
        graphics.strokeRoundedRect(1, 1, width - 2, height - 2, 7);
      }
      // Полоска слева: номер другой категории, чем бронь. Апсейл — розовый, даунгрейд — красный.
      if (diff !== 0) {
        graphics.fillStyle(color(diff > 0 ? BRAND.pink : UI_COLORS.danger), 1);
        graphics.fillRect(1, 2, 3, height - 4);
      }
      container.add(graphics);

      const fontSize = height < 36 ? 12 : 15;
      container.add(this.add.text(10, height / 2 - 2, booking.guest, {
        fontFamily: FONT,
        fontSize: `${fontSize}px`,
        fontStyle: 'bold',
        color: BRAND.text,
      }).setOrigin(0, 0.5));

      const nightCount = booking.to - booking.from;
      if (height >= 36 && width >= 120) {
        container.add(this.add.text(width - 8, 4, `${nightCount} н`, {
          fontFamily: FONT,
          fontSize: '9px',
          color: BRAND.text,
        }).setOrigin(1, 0).setAlpha(0.7));
      }

      // Верхний левый угол: категория, кровать, риск.
      const badgeParts: string[] = [];
      if (diff > 0) badgeParts.push('↑');
      if (diff < 0) badgeParts.push('↓');
      if (booking.bed !== 'any') badgeParts.push(BED_SHORT[booking.bed]);
      if (risk !== null) badgeParts.push(`РИСК ${risk}`);
      else if (booking.prepaid) badgeParts.push('ГАРАНТ');
      if (badgeParts.length > 0 && height >= 36 && width >= 100) {
        container.add(this.add.text(10, 2, badgeParts.join(' · '), {
          fontFamily: FONT,
          fontSize: '8px',
          fontStyle: 'bold',
          color: BRAND.text,
        }).setOrigin(0, 0).setAlpha(0.9));
      }

      if (booking.status === 'checkedIn' && nightCount >= 2 && width >= 150) {
        container.add(this.add.text(width - 8, height - 4, 'ЗАЕХАЛ', {
          fontFamily: FONT,
          fontSize: '8px',
          fontStyle: 'bold',
          color: BRAND.text,
        }).setOrigin(1, 1).setAlpha(0.75));
      } else if (booking.splitGroup) {
        const part = this.splitPartLabel(booking);
        if (part && width >= 120) {
          container.add(this.add.text(width - 8, height - 4, part, {
            fontFamily: FONT,
            fontSize: '8px',
            fontStyle: 'bold',
            color: BRAND.text,
          }).setOrigin(1, 1).setAlpha(0.75));
        }
      }

      container.setSize(width, height);
      // У контейнера origin 0.5, поэтому Phaser смещает локальные координаты на половину
      // размера: hit-area начинается с (width/2, height/2), иначе кликается только левая половина бара.
      container.setInteractive({
        hitArea: new Phaser.Geom.Rectangle(width / 2, height / 2, width, height),
        hitAreaCallback: Phaser.Geom.Rectangle.Contains,
        useHandCursor: true,
      });
      container.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        this.onBookingPointerDown(booking.id, pointer);
      });
      layer.add(container);
      this.barViews.set(booking.id, { container, width, height });
    }
  }

  /** Подпись части разделённой брони: «1/2», «2/2». */
  private splitPartLabel(booking: BookingState): string | null {
    if (!booking.splitGroup) return null;
    const parts = this.state.bookings
      .filter((item) => item.splitGroup === booking.splitGroup)
      .sort((a, b) => a.from - b.from);
    if (parts.length < 2) return null;
    const index = parts.findIndex((item) => item.id === booking.id);
    return index >= 0 ? `${index + 1}/${parts.length}` : null;
  }

  /** Точка на стыке: выезд одной брони = заезд следующей, это не конфликт. */
  private drawJunctions(roomIndex: number, bookings: BookingState[]): void {    const layer = this.boardLayer;
    if (!layer) return;
    for (const first of bookings) {
      for (const second of bookings) {
        if (first.id === second.id || first.to !== second.from) continue;
        const x = GRID_LEFT + (first.to - 1) * NIGHT_WIDTH;
        const y = ROWS_TOP + roomIndex * ROW_HEIGHT + ROW_HEIGHT / 2;
        const dot = this.add.graphics();
        dot.fillStyle(color(BRAND.dark), 1);
        dot.fillCircle(x, y, 5);
        dot.fillStyle(color(UI_COLORS.success), 1);
        dot.fillCircle(x, y, 3.5);
        layer.add(dot);
      }
    }
  }

  private drawCancelled(cancelled: CancelledBooking): void {
    const layer = this.boardLayer;
    if (!layer) return;
    const roomIndex = this.state.level.rooms.findIndex((room) => room.id === cancelled.room);
    if (roomIndex < 0) return;
    const x = GRID_LEFT + (cancelled.from - 1) * NIGHT_WIDTH + 3;
    const width = (cancelled.to - cancelled.from) * NIGHT_WIDTH - 6;
    const y = ROWS_TOP + roomIndex * ROW_HEIGHT + 11;
    const graphics = this.add.graphics();
    graphics.fillStyle(0x000000, 0.35);
    graphics.fillRoundedRect(x, y, width, 44, 8);
    graphics.lineStyle(1.5, color(UI_COLORS.danger), 0.9);
    graphics.strokeRoundedRect(x, y, width, 44, 8);
    layer.add(graphics);
    layer.add(this.add.text(x + width / 2, y + 22, 'ОТМЕНЕНА', {
      fontFamily: FONT,
      fontSize: '10px',
      fontStyle: 'bold',
      color: UI_COLORS.danger,
    }).setOrigin(0.5));
  }

  private drawHud(): void {
    const layer = this.hudLayer;
    if (!layer) return;
    const rating = this.state.rating;

    this.drawChip(layer, 330, 'ВЫРУЧКА', `${formatMoney(rating.revenue)} / ${formatMoney(rating.revenueTarget)}`,
      rating.revenue >= rating.revenueTarget ? UI_COLORS.success : UI_COLORS.ink);
    this.drawChip(layer, 540, 'ЛОЯЛЬНОСТЬ', `${rating.loyalty} / ${rating.loyaltyMin}`,
      rating.loyalty >= rating.loyaltyMin ? UI_COLORS.success : UI_COLORS.danger);
    this.drawChip(layer, 670, 'ДЕЙСТВИЯ', `${this.state.usedActions} / ${this.state.level.actions.total}`,
      this.state.actionsLeft > 0 ? UI_COLORS.ink : UI_COLORS.danger);
    if (this.state.level.actions.prepayment > 0) {
      this.drawChip(layer, 810, 'ПРЕДОПЛАТЫ', `${this.state.prepaymentsLeft} / ${this.state.level.actions.prepayment}`,
        this.state.prepaymentsLeft > 0 ? UI_COLORS.ink : UI_COLORS.inkMuted);
    }

    const risk = this.state.activeRisk();
    if (risk) {
      layer.add(this.add.text(20, 64,
        `Риск: бронь ${risk.guest} отменится через ${risk.actionsLeft} ${actionsLabel(risk.actionsLeft)}`,
        {
          fontFamily: FONT,
          fontSize: '12px',
          fontStyle: 'bold',
          color: UI_COLORS.danger,
        }));
    }

    const levelsButton = createButton(this, {
      x: 950,
      y: 70,
      width: 100,
      height: 28,
      label: 'Уровни',
      fillColor: UI_COLORS.surfaceDark,
      borderColor: UI_COLORS.inkMuted,
      textColor: UI_COLORS.ink,
      fontSize: 13,
      radius: 8,
      onClick: () => this.scene.start('LevelSelect'),
    });
    layer.add(levelsButton.container);

    const undoMove = createButton(this, {
      x: 1065,
      y: 70,
      width: 110,
      height: 28,
      label: 'Отменить',
      fillColor: UI_COLORS.surfaceDark,
      borderColor: UI_COLORS.inkMuted,
      textColor: UI_COLORS.ink,
      fontSize: 13,
      radius: 8,
      onClick: () => {
        if (!this.isAnimating && !this.victoryShown && this.state.undo()) {
          if (TEST_MODE) testLog.updateActions(this.state.level.id, this.state.usedActions);
          this.refresh();
        }
      },
    });
    undoMove.setEnabled(this.state.canUndo() && !this.victoryShown);
    layer.add(undoMove.container);

    const restart = createButton(this, {
      x: 1195,
      y: 70,
      width: 120,
      height: 28,
      label: 'Заново',
      fillColor: UI_COLORS.surfaceDark,
      borderColor: UI_COLORS.inkMuted,
      textColor: UI_COLORS.ink,
      fontSize: 13,
      radius: 8,
      onClick: () => {
        if (!this.isAnimating) this.restartLevel();
      },
    });
    layer.add(restart.container);

    // Звук: переключатель в шапке, чтобы не уходить в меню ради «тише».
    layer.add(createSoundToggle(this, 1195, 22, 150, 24));
  }

  private drawChip(
    layer: Phaser.GameObjects.Container,
    x: number,
    label: string,
    value: string,
    valueColor: string,
  ): void {
    layer.add(this.add.text(x, 4, label, {
      fontFamily: FONT,
      fontSize: '9px',
      fontStyle: 'bold',
      color: UI_COLORS.inkMuted,
      letterSpacing: 1.4,
    }));
    layer.add(this.add.text(x, 17, value, {
      fontFamily: FONT,
      fontSize: '15px',
      fontStyle: 'bold',
      color: valueColor,
    }));
  }

  private drawGoals(): void {
    const layer = this.goalsLayer;
    if (!layer) return;
    const panel = this.add.graphics();
    panel.fillStyle(color(UI_COLORS.surfaceDark), 1);
    panel.fillRoundedRect(GOALS_X, NIGHTS_TOP, GOALS_WIDTH, GRID_BOTTOM - NIGHTS_TOP, 12);
    panel.lineStyle(1, color(UI_COLORS.line), 1);
    panel.strokeRoundedRect(GOALS_X, NIGHTS_TOP, GOALS_WIDTH, GRID_BOTTOM - NIGHTS_TOP, 12);
    layer.add(panel);
    layer.add(this.add.text(GOALS_X + 20, NIGHTS_TOP + 16, 'ЦЕЛИ', {
      fontFamily: FONT,
      fontSize: '12px',
      fontStyle: 'bold',
      color: UI_COLORS.inkMuted,
      letterSpacing: 2,
    }));

    const goals = this.state.goals();
    const rowHeight = goals.length > 3 ? 54 : 60;
    let y = NIGHTS_TOP + 44;
    goals.forEach((goal) => {
      const icon = this.add.graphics();
      if (goal.done) {
        icon.fillStyle(color(UI_COLORS.success), 1);
        icon.fillCircle(GOALS_X + 27, y + 9, 9);
        icon.lineStyle(2, color(BRAND.text), 1);
        icon.lineBetween(GOALS_X + 22, y + 9, GOALS_X + 26, y + 13);
        icon.lineBetween(GOALS_X + 26, y + 13, GOALS_X + 33, y + 4);
      } else {
        icon.lineStyle(1.5, color(UI_COLORS.inkMuted), 1);
        icon.strokeCircle(GOALS_X + 27, y + 9, 9);
      }
      layer.add(icon);
      layer.add(this.add.text(GOALS_X + 46, y - 2, goal.title, {
        fontFamily: FONT,
        fontSize: '14px',
        fontStyle: 'bold',
        color: UI_COLORS.ink,
      }));
      layer.add(this.add.text(GOALS_X + 46, y + 19, goal.detail, {
        fontFamily: FONT,
        fontSize: '11px',
        color: goal.done ? UI_COLORS.success : UI_COLORS.inkMuted,
        wordWrap: { width: GOALS_WIDTH - 66 },
      }));
      y += rowHeight;
    });

    panel.lineStyle(1, color(UI_COLORS.line), 1);
    panel.lineBetween(GOALS_X + 20, y + 4, GOALS_X + GOALS_WIDTH - 20, y + 4);

    // Звёзды: условие каждой видно прямо в панели.
    const rating = this.state.rating;
    const starY = y + 20;
    layer.add(this.add.text(GOALS_X + 20, starY + 12, 'ЗВЁЗДЫ', {
      fontFamily: FONT,
      fontSize: '10px',
      fontStyle: 'bold',
      color: UI_COLORS.inkMuted,
      letterSpacing: 1.5,
    }));
    const stars = [
      { filled: rating.completed, caption: 'пройден' },
      { filled: rating.completed && rating.starRevenue, caption: 'выручка' },
      { filled: rating.completed && rating.starLoyalty, caption: 'лояльность' },
    ];
    stars.forEach((star, index) => {
      const starX = GOALS_X + 34 + index * 46;
      layer.add(this.add.text(starX, starY + 28, '★', {
        fontFamily: FONT,
        fontSize: '28px',
        color: star.filled ? BRAND.pink : UI_COLORS.line,
      }).setOrigin(0.5).setShadow(0, 0, BRAND.pink, star.filled ? 12 : 0, false, true));
      layer.add(this.add.text(starX, starY + 50, star.caption, {
        fontFamily: FONT,
        fontSize: '9px',
        color: star.filled ? UI_COLORS.ink : UI_COLORS.inkMuted,
      }).setOrigin(0.5, 0));
    });

    const rulesY = starY + 70;
    panel.lineBetween(GOALS_X + 20, rulesY, GOALS_X + GOALS_WIDTH - 20, rulesY);
    layer.add(this.add.text(GOALS_X + 20, rulesY + 12, 'ПРАВИЛА', {
      fontFamily: FONT,
      fontSize: '10px',
      fontStyle: 'bold',
      color: UI_COLORS.inkMuted,
      letterSpacing: 1.5,
    }));

    const lines: string[] = [];
    if (this.state.level.bookings.some((booking) => booking.bed !== 'any')) {
      lines.push('Кровать: ДВ — двуспальная, 2К — две, ТФ — подходит всем.');
    }
    lines.push('Смена категории: апсейл отдаёт номер дороже тарифа гостя и снижает выручку.');
    lines.push('Сплит и склейка — по 1 действию. Стык выезд/заезд — не переселение.');
    if (this.state.level.actions.prepayment > 0) {
      lines.push('Предоплата снимает риск отмены: пул предоплат ограничен.');
    }
    if (this.state.level.bookings.some((booking) => booking.cancelAtAction !== null)) {
      lines.push('Просроченная бронь отменяется сама — следите за счётчиком риска.');
    }
    lines.push('Лояльность: отмена −20, сплит −10, даунгрейд −5, предоплата −5.');
    layer.add(this.add.text(GOALS_X + 20, rulesY + 30, lines.join('\n'), {
      fontFamily: FONT,
      fontSize: '11px',
      color: UI_COLORS.inkMuted,
      wordWrap: { width: GOALS_WIDTH - 40 },
      lineSpacing: 5,
    }));
  }

  private drawActionBar(): void {
    const layer = this.actionLayer;
    if (!layer) return;
    if (this.victoryShown) return;

    if (!this.selectedId || !this.state.booking(this.selectedId)) {
      layer.add(this.add.text(FIELD_LEFT + 8, ACTION_Y + 16,
        'Выберите бронь на баре или тапните номер комнаты: перенос, апгрейд, сплит, склейка, предоплата.', {
          fontFamily: FONT,
          fontSize: '12px',
          color: UI_COLORS.inkMuted,
        }));
      return;
    }

    const booking = this.state.booking(this.selectedId);
    if (!booking) return;
    const panel = this.add.graphics();
    panel.fillStyle(color(UI_COLORS.surfaceDark), 1);
    panel.fillRoundedRect(FIELD_LEFT, ACTION_Y, GAME_WIDTH - FIELD_LEFT * 2, ACTION_HEIGHT, 10);
    panel.lineStyle(1, color(UI_COLORS.line), 1);
    panel.strokeRoundedRect(FIELD_LEFT, ACTION_Y, GAME_WIDTH - FIELD_LEFT * 2, ACTION_HEIGHT, 10);
    layer.add(panel);

    const nightCount = booking.to - booking.from;
    const bookedTitle = this.state.categoryTitle(booking.category);
    const roomCategoryId = this.state.room(booking.room)?.category ?? booking.category;
    const categoryText = roomCategoryId === booking.category
      ? bookedTitle
      : `${bookedTitle} → ${this.state.categoryTitle(roomCategoryId)}`;
    const head = `${booking.guest} · ${booking.room} · ${nightsText(nightCount)} · ${categoryText}`;
    layer.add(this.add.text(FIELD_LEFT + 18, ACTION_Y + 7, head, {
      fontFamily: FONT,
      fontSize: '13px',
      fontStyle: 'bold',
      color: UI_COLORS.ink,
    }));

    const preview = this.actionPreview(booking);
    layer.add(this.add.text(FIELD_LEFT + 18, ACTION_Y + 26, preview.text, {
      fontFamily: FONT,
      fontSize: '11px',
      color: preview.color,
      wordWrap: { width: 620 },
    }));

    if (this.mode) {
      const cancelMode = createButton(this, {
        x: 1170,
        y: ACTION_Y + ACTION_HEIGHT / 2,
        width: 160,
        height: 30,
        label: 'Отменить режим',
        fillColor: UI_COLORS.surfaceDark,
        borderColor: UI_COLORS.inkMuted,
        textColor: UI_COLORS.ink,
        fontSize: 12,
        radius: 8,
        onClick: () => {
          this.mode = null;
          this.drawHighlights();
          this.drawActionBar();
        },
      });
      layer.add(cancelMode.container);
      return;
    }

    const buttons: Array<{ label: string; enabled: boolean; onClick: () => void }> = [];
    const split = this.state.canSplit(booking.id);
    buttons.push({
      label: 'Сплит',
      enabled: split.ok,
      onClick: () => {
        this.mode = { kind: 'split', bookingId: booking.id, night: null };
        this.drawHighlights();
        this.drawActionBar();
        this.showToast(split.ok
          ? 'Сплит: кликните по ночи в баре — с неё гость переедет'
          : (split.reason ?? 'Сплит недоступен'), split.ok ? 'info' : 'bad');
      },
    });

    const candidates = this.state.mergeCandidates(booking.id);
    const mergeable = candidates.some((candidate) => this.state.canMerge(booking.id, candidate.id).ok);
    buttons.push({
      label: 'Склейка',
      enabled: mergeable,
      onClick: () => {
        this.mode = { kind: 'merge', bookingId: booking.id };
        this.drawHighlights();
        this.drawActionBar();
        this.showToast(candidates.length > 0
          ? 'Склейка: выберите вторую часть брони этого гостя'
          : 'Нет второй части подряд у этого гостя', candidates.length > 0 ? 'info' : 'bad');
      },
    });

    if (booking.status === 'unpaid' || booking.status === 'overdue' || booking.prepaid) {
      const prepay = this.state.canPrepay(booking.id);
      buttons.push({
        label: 'Предоплата',
        enabled: prepay.ok,
        onClick: () => {
          const result = this.state.prepay(booking.id);
          if (!result.ok) {
            this.showToast(result.reason ?? 'Предоплата недоступна', 'bad');
            return;
          }
          playSound('move');
          this.afterAction();
        },
      });
    }

    buttons.push({
      label: 'Снять',
      enabled: true,
      onClick: () => this.clearSelection(),
    });

    let x = GAME_WIDTH - FIELD_LEFT - 60;
    for (let index = buttons.length - 1; index >= 0; index -= 1) {
      const button = buttons[index];
      if (!button) continue;
      const handle = createButton(this, {
        x,
        y: ACTION_Y + ACTION_HEIGHT / 2,
        width: 108,
        height: 30,
        label: button.label,
        fillColor: UI_COLORS.surfaceDark,
        borderColor: UI_COLORS.inkMuted,
        textColor: UI_COLORS.ink,
        fontSize: 12,
        radius: 8,
        onClick: button.onClick,
      });
      handle.setEnabled(button.enabled);
      layer.add(handle.container);
      x -= 116;
    }
  }

  private actionPreview(booking: BookingState): { text: string; color: string } {
    if (this.mode?.kind === 'split') {
      if (this.mode.night === null) {
        return { text: 'Ночь переезда: кликните по ночи внутри бара — там гость сменит номер.', color: UI_COLORS.ink };
      }
      return {
        text: `Переезд с ночи ${this.mode.night}: выберите номер для второй части (1 действие).`,
        color: UI_COLORS.success,
      };
    }
    if (this.mode?.kind === 'merge') {
      return { text: 'Выберите вторую часть брони этого гостя — они склеятся в одну.', color: UI_COLORS.ink };
    }
    if (this.hoverRoom) {
      const estimate = this.state.estimateMove(booking.id, this.hoverRoom);
      if (!estimate.ok) {
        return { text: estimate.reason ?? 'Перенос невозможен', color: UI_COLORS.danger };
      }
      const note = this.state.upgradeNote(booking.id, this.hoverRoom);
      return {
        text: `${this.state.describeMove(booking.id, this.hoverRoom)}${note ? `. ${note}` : ''}`,
        color: estimate.kind === 'upgrade' ? UI_COLORS.danger : UI_COLORS.success,
      };
    }
    return {
      text: 'Выберите номер для переноса. Смена категории пересчитывает выручку.',
      color: UI_COLORS.inkMuted,
    };
  }

  // ── подсветка допустимых комнат ─────────────────────────────────────────

  private drawHighlights(): void {
    const layer = this.highlightLayer;
    if (!layer) return;
    layer.removeAll(true);
    if (!this.selectedId) return;
    const booking = this.state.booking(this.selectedId);
    if (!booking) return;

    const mode = this.mode;
    const pickNight = mode?.kind === 'split' && mode.night === null;
    const targetNight = mode?.kind === 'split' ? mode.night : null;

    const graphics = this.add.graphics();
    this.state.level.rooms.forEach((room, index) => {
      const y = ROWS_TOP + index * ROW_HEIGHT;
      const allowed = targetNight !== null
        ? this.state.canSplitTo(booking.id, targetNight, room.id).ok
        : mode === null
          ? this.state.canMove(booking.id, room.id).ok
          : false;
      if (allowed && !pickNight) {
        graphics.fillStyle(color(UI_COLORS.success), 0.08);
        graphics.fillRect(GRID_LEFT, y, GRID_RIGHT - GRID_LEFT, ROW_HEIGHT);
        graphics.fillStyle(color(UI_COLORS.success), 0.16);
        graphics.fillRect(FIELD_LEFT, y, ROOM_COLUMN_WIDTH, ROW_HEIGHT);
        graphics.fillStyle(color(UI_COLORS.success), 0.9);
        graphics.fillRect(FIELD_LEFT, y, 3, ROW_HEIGHT);
      } else if (!pickNight) {
        graphics.fillStyle(0x000000, 0.3);
        graphics.fillRect(GRID_LEFT, y, GRID_RIGHT - GRID_LEFT, ROW_HEIGHT);
        graphics.fillRect(FIELD_LEFT, y, ROOM_COLUMN_WIDTH, ROW_HEIGHT);
      }
    });

    if (this.hoverRoom && mode === null) {
      const index = this.state.level.rooms.findIndex((room) => room.id === this.hoverRoom);
      if (index >= 0) {
        graphics.lineStyle(2, color(UI_COLORS.success), 0.85);
        graphics.strokeRect(FIELD_LEFT + 1, ROWS_TOP + index * ROW_HEIGHT + 1, FIELD_WIDTH - 2, ROW_HEIGHT - 2);
      }
    }
    layer.add(graphics);

    // Красная метка на комнатах, куда не пускает кровать.
    const roomLabels = this.add.container(0, 0);
    const requestedBed = booking.bed;
    if (requestedBed !== 'any') {
      this.state.level.rooms.forEach((room, index) => {
        if (bedFits(room.bed, requestedBed)) return;
        const y = ROWS_TOP + index * ROW_HEIGHT + ROW_HEIGHT / 2 - 7;
        const badge = this.add.graphics();
        badge.fillStyle(color(UI_COLORS.danger), 0.95);
        badge.fillRoundedRect(GRID_LEFT - 32, y, 26, 14, 4);
        roomLabels.add(badge);
        roomLabels.add(this.add.text(GRID_LEFT - 19, y + 7, BED_SHORT[room.bed], {
          fontFamily: FONT,
          fontSize: '9px',
          fontStyle: 'bold',
          color: BRAND.text,
        }).setOrigin(0.5));
      });
    }
    layer.add(roomLabels);

    // Точки-границы для сплита.
    if (pickNight) {
      const bar = this.barViews.get(booking.id);
      const ticks = this.add.graphics();
      for (let night = booking.from + 1; night < booking.to; night += 1) {
        const x = GRID_LEFT + (night - 1) * NIGHT_WIDTH;
        ticks.lineStyle(2, color(UI_COLORS.success), 0.9);
        ticks.lineBetween(x, bar?.container.y ?? ROWS_TOP, x, (bar?.container.y ?? ROWS_TOP) + (bar?.height ?? 44));
        layer.add(this.add.text(x, (bar?.container.y ?? ROWS_TOP) - 12, `${night}`, {
          fontFamily: FONT,
          fontSize: '10px',
          fontStyle: 'bold',
          color: UI_COLORS.success,
        }).setOrigin(0.5));
      }
      layer.add(ticks);
    }

    // Подсветка второй части при склейке.
    if (mode?.kind === 'merge') {
      const candidates = this.state.mergeCandidates(mode.bookingId);
      for (const candidate of candidates) {
        const view = this.barViews.get(candidate.id);
        if (!view) continue;
        const frame = this.add.graphics();
        frame.lineStyle(3, color(UI_COLORS.success), 1);
        frame.strokeRoundedRect(view.container.x - 2, view.container.y - 2, view.width + 4, view.height + 4, 10);
        layer.add(frame);
      }
    }

    if (this.selectedId) {
      const view = this.barViews.get(this.selectedId);
      if (view && !this.selectionTween) {
        this.startSelectionPulse(view.container);
      }
    }
  }

  private startSelectionPulse(container: Phaser.GameObjects.Container): void {
    this.selectionTween = this.tweens.add({
      targets: container,
      alpha: { from: 1, to: 0.72 },
      duration: 420,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  // ── ввод ────────────────────────────────────────────────────────────────

  private onBookingPointerDown(bookingId: string, pointer: Phaser.Input.Pointer): void {
    if (this.isAnimating || this.victoryShown) return;
    const booking = this.state.booking(bookingId);
    if (!booking) return;

    if (this.mode?.kind === 'merge') {
      if (this.mode.bookingId === bookingId) {
        this.showToast('Выберите другую бронь этого же гостя', 'info');
        return;
      }
      const result = this.state.merge(this.mode.bookingId, bookingId);
      if (!result.ok) {
        this.showToast(result.reason ?? 'Склейка невозможна', 'bad');
        return;
      }
      playSound('move');
      this.afterAction();
      return;
    }

    if (this.mode?.kind === 'split') {
      if (bookingId !== this.mode.bookingId) {
        this.showToast('Сначала выберите ночь переезда в баре этой брони', 'bad');
        return;
      }
      const view = this.barViews.get(bookingId);
      if (!view) return;
      const offset = pointer.x - view.container.x;
      const index = Math.floor(offset / NIGHT_WIDTH);
      const night = Phaser.Math.Clamp(booking.from + index, booking.from + 1, booking.to - 1);
      this.mode = { kind: 'split', bookingId, night };
      this.drawHighlights();
      this.drawActionBar();
      return;
    }

    if (booking.status === 'checkedIn') {
      this.showToast('Гость уже заехал — бронь заморожена', 'bad');
      return;
    }
    if (this.state.actionsLeft === 0) {
      this.showToast('Действия закончились — отмените ход или начните заново', 'bad');
      return;
    }

    if (this.selectedId !== bookingId) {
      this.clearSelection();
      this.selectedId = bookingId;
      playSound('select');
      this.drawHighlights();
      this.drawActionBar();
    }
    this.activeDrag = {
      bookingId,
      pointerId: pointer.id,
      startX: pointer.x,
      startY: pointer.y,
      dragging: false,
    };
  }

  private onPointerMove(pointer: Phaser.Input.Pointer): void {
    const drag = this.activeDrag;
    if (drag) {
      if (drag.pointerId !== pointer.id || this.isAnimating) return;
      const distance = Math.hypot(pointer.x - drag.startX, pointer.y - drag.startY);
      if (!drag.dragging && distance >= 8) {
        drag.dragging = true;
        this.createGhost(drag.bookingId);
        if (this.selectedId) this.drawActionBar();
      }
      if (!drag.dragging) return;

      const view = this.barViews.get(drag.bookingId);
      if (this.ghost && view) {
        this.ghost.setPosition(pointer.x - view.width / 2, pointer.y - view.height / 2);
      }
    }

    const room = this.roomAt(pointer.x, pointer.y)?.id ?? null;
    if (room !== this.hoverRoom) {
      this.hoverRoom = room;
      if (this.selectedId && !this.mode) {
        this.drawHighlights();
        this.drawActionBar();
      } else if (this.selectedId) {
        this.drawActionBar();
      }
    }
  }

  private onPointerUp(pointer: Phaser.Input.Pointer): void {
    const drag = this.activeDrag;
    if (!drag || drag.pointerId !== pointer.id) return;
    this.activeDrag = null;
    if (!drag.dragging) return;
    this.ghost?.destroy(true);
    this.ghost = null;
    const room = this.roomAt(pointer.x, pointer.y);
    if (!room) {
      this.drawActionBar();
      return;
    }
    this.tryMove(drag.bookingId, room.id);
  }

  private createGhost(bookingId: string): void {
    this.ghost?.destroy(true);
    const booking = this.state.booking(bookingId);
    const view = this.barViews.get(bookingId);
    if (!booking || !view) return;
    const ghost = this.add.container(0, 0).setDepth(500).setAlpha(0.85);
    const graphics = this.add.graphics();
    graphics.fillStyle(color(BOOKING_STATUS_COLOR[booking.status]), 1);
    graphics.fillRoundedRect(0, 0, view.width, view.height, 8);
    graphics.lineStyle(2, color(UI_COLORS.success), 1);
    graphics.strokeRoundedRect(0, 0, view.width, view.height, 8);
    ghost.add(graphics);
    ghost.add(this.add.text(10, view.height / 2, booking.guest, {
      fontFamily: FONT,
      fontSize: `${view.height < 36 ? 12 : 15}px`,
      fontStyle: 'bold',
      color: BRAND.text,
    }).setOrigin(0, 0.5));
    this.ghost = ghost;
  }

  private roomAt(x: number, y: number): { id: string } | null {
    if (x < FIELD_LEFT || x > GRID_RIGHT || y < ROWS_TOP || y >= GRID_BOTTOM) return null;
    const index = Math.floor((y - ROWS_TOP) / ROW_HEIGHT);
    return this.state.level.rooms[index] ?? null;
  }

  private tryMove(bookingId: string, roomId: string): void {
    const check = this.state.canMove(bookingId, roomId);
    if (!check.ok) {
      this.showToast(check.reason ?? 'Перенос невозможен', 'bad');
      return;
    }
    const result = this.state.move(bookingId, roomId);
    if (!result.ok) {
      this.showToast(result.reason ?? 'Перенос невозможен', 'bad');
      return;
    }

    const view = this.barViews.get(bookingId);
    const booking = this.state.booking(bookingId);
    const roomIndex = this.state.level.rooms.findIndex((room) => room.id === roomId);
    if (!view || !booking || roomIndex < 0) {
      this.afterAction();
      return;
    }
    const targetX = GRID_LEFT + (booking.from - 1) * NIGHT_WIDTH + 3;
    const targetY = ROWS_TOP + roomIndex * ROW_HEIGHT + (ROW_HEIGHT - view.height) / 2;
    this.isAnimating = true;
    this.clearSelection();
    playSound('move');
    // Перенос: бар уезжает на новое место и чуть «пружинит» в конце.
    this.tweens.add({
      targets: view.container,
      x: targetX,
      y: targetY,
      duration: 200,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.isAnimating = false;
        this.afterAction();
      },
    });
    this.tweens.add({
      targets: view.container,
      scaleX: { from: 1.06, to: 1 },
      scaleY: { from: 0.96, to: 1 },
      duration: 240,
      ease: 'Back.easeOut',
    });
  }

  private trySplit(roomId: string, night: number): void {
    const mode = this.mode;
    if (mode?.kind !== 'split') return;
    const result = this.state.split(mode.bookingId, night, roomId);
    if (!result.ok) {
      this.showToast(result.reason ?? 'Сплит невозможен', 'bad');
      return;
    }
    this.mode = null;
    playSound('move');
    this.afterAction();
  }

  private clearSelection(): void {
    this.selectionTween?.stop();
    this.selectionTween = null;
    if (this.selectedId) {
      const view = this.barViews.get(this.selectedId);
      view?.container.setAlpha(1);
    }
    this.selectedId = null;
    this.mode = null;
    this.activeDrag = null;
    this.hoverRoom = null;
    this.ghost?.destroy(true);
    this.ghost = null;
    this.highlightLayer?.removeAll(true);
    this.drawActionBar();
  }

  private restartLevel(): void {
    if (TEST_MODE) testLog.endCurrentAttempt('restarted', undefined, this.state.level.id);
    this.state.restart();
    this.hideVictory();
    this.isAnimating = false;
    this.refresh();
    if (TEST_MODE) this.startTestAttempt();
  }

  /** Режим теста Ф5: начало попытки на уровне из последовательности l01 → l04 → l07. */
  private startTestAttempt(): void {
    if (!TEST_MODE || !isTestLevel(this.state.level.id)) return;
    testLog.startAttempt({
      id: this.state.level.id,
      number: this.state.level.number,
      title: this.state.level.title,
      actionsTotal: this.state.level.actions.total,
    });
  }

  // ── тосты и итог ────────────────────────────────────────────────────────

  private showToast(message: string, tone: 'good' | 'bad' | 'info' = 'info'): void {
    if (tone === 'bad' && TEST_MODE && this.state) {
      testLog.recordError(this.state.level.id, message, this.state.usedActions);
    }
    if (tone === 'bad') playSound('error');
    this.toastTimer?.remove(false);
    this.toast?.destroy(true);
    // Тост живёт в своей строке под легендой (TOAST_Y), а не поверх неё.
    const toast = this.add.container(GAME_WIDTH / 2, TOAST_Y).setDepth(2000);
    const text = this.add.text(0, 0, message, {
      fontFamily: FONT,
      fontSize: '14px',
      color: UI_COLORS.ink,
      align: 'center',
      // Ширина почти на весь экран: сообщения в одну строку и не растут вверх на легенду.
      wordWrap: { width: 1180 },
    }).setOrigin(0.5);
    const width = Math.max(240, Math.min(1200, text.width + 44));
    const height = Math.max(36, text.height + 16);
    const background = this.add.graphics();
    background.fillStyle(color(UI_COLORS.toast), 0.98);
    background.fillRoundedRect(-width / 2, -height / 2, width, height, height / 2);
    const border = tone === 'good' ? UI_COLORS.success : tone === 'bad' ? UI_COLORS.danger : BRAND.pink;
    background.lineStyle(1.5, color(border), 1);
    background.strokeRoundedRect(-width / 2, -height / 2, width, height, height / 2);
    toast.add([background, text]);
    this.toast = toast;
    // Появление снизу на 6 px — тост не «выскакивает», но и не задерживает ход.
    toast.setAlpha(0);
    toast.y = TOAST_Y + 6;
    this.tweens.add({
      targets: toast,
      alpha: 1,
      y: TOAST_Y,
      duration: 130,
      ease: 'Sine.easeOut',
    });
    this.toastTimer = this.time.delayedCall(2100, () => {
      if (this.toast === toast) {
        toast.destroy(true);
        this.toast = null;
        this.toastTimer = null;
      }
    });
  }

  private nextLevelId(): string | null {
    const entries = this.index?.levels ?? [];
    const position = entries.findIndex((entry) => entry.id === this.state.level.id);
    if (position < 0 || position + 1 >= entries.length) return null;
    return entries[position + 1]?.id ?? null;
  }

  private showVictory(): void {
    if (this.victoryShown) return;
    this.victoryShown = true;
    this.clearSelection();
    this.toast?.destroy(true);
    this.toast = null;

    const rating = this.state.rating;
    // Прогресс пишем только после победы: звёзды и разблокировка следующего уровня.
    // В режиме теста Ф5 победы идут в отдельный лог и не открывают уровни обычному игроку.
    if (TEST_MODE) {
      if (isTestLevel(this.state.level.id)) {
        testLog.endCurrentAttempt('won', {
          stars: rating.stars,
          revenue: rating.revenue,
          loyalty: rating.loyalty,
          completed: rating.completed,
          actionsUsed: this.state.usedActions,
          actionsTotal: this.state.level.actions.total,
        }, this.state.level.id);
      }
    } else if (this.dailyDate) {
      this.progress.recordDaily(this.dailyDate, rating.stars);
    } else {
      this.progress.recordWin(this.state.level.id, rating.stars);
    }
    const overlay = this.add.container(0, 0).setDepth(3000);
    const blocker = this.add.zone(0, 0, GAME_WIDTH, GAME_HEIGHT)
      .setOrigin(0)
      .setInteractive({ useHandCursor: true });
    overlay.add(blocker);
    const shade = this.add.graphics();
    shade.fillStyle(0x000000, 0.74);
    shade.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    overlay.add(shade);

    const panelWidth = 720;
    const panelHeight = 470;
    const panelX = (GAME_WIDTH - panelWidth) / 2;
    const panelY = (GAME_HEIGHT - panelHeight) / 2;
    const panel = this.add.graphics();
    panel.fillStyle(color(UI_COLORS.surfaceDark), 1);
    panel.fillRoundedRect(panelX, panelY, panelWidth, panelHeight, 18);
    panel.lineStyle(2, color(UI_COLORS.success), 1);
    panel.strokeRoundedRect(panelX, panelY, panelWidth, panelHeight, 18);
    overlay.add(panel);

    overlay.add(this.add.text(GAME_WIDTH / 2, panelY + 30, 'УРОВЕНЬ ПРОЙДЕН', {
      fontFamily: FONT,
      fontSize: '34px',
      fontStyle: 'bold',
      color: BRAND.pink,
    }).setOrigin(0.5, 0).setShadow(0, 0, BRAND.pink, 18, false, true));
    overlay.add(this.add.text(GAME_WIDTH / 2, panelY + 76,
      this.state.level.number === 0
        ? `Пазл дня · ${this.state.level.subtitle}`
        : `${this.state.level.number}. ${this.state.level.title}`, {
        fontFamily: FONT,
        fontSize: '18px',
        color: UI_COLORS.ink,
      }).setOrigin(0.5, 0));

    const starConditions = [
      { filled: rating.completed, caption: 'пройден' },
      { filled: rating.completed && rating.starRevenue, caption: 'выручка' },
      { filled: rating.completed && rating.starLoyalty, caption: 'лояльность' },
    ];
    const starTexts: Phaser.GameObjects.Text[] = [];
    starConditions.forEach((star, index) => {
      const x = GAME_WIDTH / 2 + (index - 1) * 110;
      const starText = this.add.text(x, panelY + 130, '★', {
        fontFamily: FONT,
        fontSize: '56px',
        color: star.filled ? BRAND.pink : UI_COLORS.line,
      }).setOrigin(0.5, 0).setShadow(0, 0, BRAND.pink, star.filled ? 22 : 0, false, true);
      overlay.add(starText);
      starTexts.push(starText);
      overlay.add(this.add.text(x, panelY + 192, star.caption, {
        fontFamily: FONT,
        fontSize: '11px',
        color: star.filled ? UI_COLORS.ink : UI_COLORS.inkMuted,
      }).setOrigin(0.5, 0));
    });

    // Анимация победы: панель выезжает снизу, звёзды по одной «вспыхивают».
    overlay.setAlpha(0);
    overlay.y = 14;
    this.tweens.add({
      targets: overlay,
      alpha: 1,
      y: 0,
      duration: 220,
      ease: 'Sine.easeOut',
    });
    playSound('win');
    starConditions.forEach((star, index) => {
      const starText = starTexts[index];
      if (!starText) return;
      starText.setScale(0);
      this.tweens.add({
        targets: starText,
        scale: 1,
        duration: 260,
        delay: 140 + index * 130,
        ease: 'Back.easeOut',
      });
      if (star.filled) {
        this.time.delayedCall(140 + index * 130, () => playSound('star'));
      }
    });

    const rows: Array<{ label: string; value: string; ok: boolean }> = [
      {
        label: 'Выручка',
        value: `${formatMoney(rating.revenue)} / ${formatMoney(rating.revenueTarget)} ₽`,
        ok: rating.starRevenue,
      },
      {
        label: 'Лояльность',
        value: `${rating.loyalty} / ${rating.loyaltyMin}`,
        ok: rating.starLoyalty,
      },
      {
        label: 'Действия',
        value: `${this.state.usedActions} из ${this.state.level.actions.total}`,
        ok: true,
      },
      {
        label: 'Отмены броней',
        value: `${rating.cancelled}`,
        ok: rating.cancelled === 0,
      },
      {
        label: 'Переселения заехавших',
        value: `${rating.relocations}`,
        ok: rating.relocations === 0,
      },
    ];
    rows.forEach((row, index) => {
      const y = panelY + 218 + index * 26;
      overlay.add(this.add.text(panelX + 150, y, row.label, {
        fontFamily: FONT,
        fontSize: '13px',
        color: UI_COLORS.inkMuted,
      }));
      overlay.add(this.add.text(panelX + panelWidth - 150, y, row.value, {
        fontFamily: FONT,
        fontSize: '13px',
        fontStyle: 'bold',
        color: row.ok ? UI_COLORS.ink : UI_COLORS.danger,
      }).setOrigin(1, 0));
    });

    const nextId = TEST_MODE && isTestLevel(this.state.level.id)
      ? testLog.nextAfterLevel(this.state.level.id)
      : this.nextLevelId();
    const buttonY = panelY + panelHeight - 52;
    // Кнопки живут отдельным слоем выше затемнения, иначе блокирующая зона перехватывает клик.
    const buttons = this.add.container(0, 0).setDepth(3001);
    this.victoryButtons = buttons;
    buttons.setAlpha(0);
    this.tweens.add({
      targets: buttons,
      alpha: 1,
      duration: 200,
      delay: 140,
      ease: 'Sine.easeOut',
    });
    if (nextId) {
      buttons.add(createButton(this, {
        x: GAME_WIDTH / 2 - 170,
        y: buttonY,
        width: 200,
        height: 46,
        label: 'Дальше',
        fillColor: UI_COLORS.success,
        textColor: BRAND.text,
        fontSize: 15,
        radius: 23,
        onClick: () => {
          this.scene.restart({ levelId: nextId });
        },
      }).container);
    }
    buttons.add(createButton(this, {
      x: nextId ? GAME_WIDTH / 2 + 40 : GAME_WIDTH / 2 - 100,
      y: buttonY,
      width: 180,
      height: 46,
      label: 'Заново',
      fillColor: UI_COLORS.surfaceDark,
      borderColor: UI_COLORS.inkMuted,
      textColor: UI_COLORS.ink,
      fontSize: 14,
      radius: 23,
      onClick: () => this.restartLevel(),
    }).container);
    buttons.add(createButton(this, {
      x: nextId ? GAME_WIDTH / 2 + 190 : GAME_WIDTH / 2 + 100,
      y: buttonY,
      width: 160,
      height: 46,
      label: 'К уровням',
      fillColor: UI_COLORS.surfaceDark,
      borderColor: UI_COLORS.inkMuted,
      textColor: UI_COLORS.ink,
      fontSize: 14,
      radius: 23,
      onClick: () => this.scene.start('LevelSelect'),
    }).container);

    this.victoryOverlay = overlay;
  }

  private hideVictory(): void {
    this.victoryOverlay?.destroy(true);
    this.victoryOverlay = null;
    this.victoryButtons?.destroy(true);
    this.victoryButtons = null;
    this.victoryShown = false;
  }
}
