import Phaser from 'phaser';
import { BOOKING_STATUS_COLOR, BRAND, UI_COLORS } from '../brand';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { parseLevel } from '../level/parseLevel';
import type { BedType, Level, Room } from '../level/types';
import { PuzzleState } from '../puzzle/PuzzleState';
import type { BookingState } from '../puzzle/PuzzleState';
import { createButton } from '../ui/createButton';

const LEVEL_KEY = 'level-01';
const FONT = 'Inter, Segoe UI, sans-serif';
const FIELD_LEFT = 20;
const ROOM_COLUMN_WIDTH = 140;
const GRID_LEFT = FIELD_LEFT + ROOM_COLUMN_WIDTH;
const NIGHT_WIDTH = 56;
const GRID_RIGHT = 944;
const FIELD_WIDTH = GRID_RIGHT - FIELD_LEFT;
const NIGHTS_TOP = 124;
const NIGHTS_HEADER_HEIGHT = 36;
const ROWS_TOP = NIGHTS_TOP + NIGHTS_HEADER_HEIGHT;
const ROW_HEIGHT = 66;
const GRID_BOTTOM = 688;
const GOALS_X = 964;
const GOALS_WIDTH = 296;
const BED_TITLES: Record<BedType, string> = {
  double: 'Двуспальная',
  twin: 'Две кровати',
  transformer: 'Трансформер',
};
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'] as const;
const MONTHS = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
] as const;
const STATUS_LEGEND = [
  { status: 'paid', title: 'Оплачено' },
  { status: 'unpaid', title: 'Не оплачено' },
  { status: 'overdue', title: 'Просрочено' },
  { status: 'checkedIn', title: 'Заехал — заморожен' },
  { status: 'group', title: 'Группа' },
] as const;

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

function overlaps(a: BookingState, b: BookingState): boolean {
  return a.from < b.to && b.from < a.to;
}

function nightsLabel(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return 'ночей';
  if (last === 1) return 'ночь';
  if (last >= 2 && last <= 4) return 'ночи';
  return 'ночей';
}

/** Основной экран уровня: шахматка, переносы, цели и победа. */
export class PuzzleScene extends Phaser.Scene {
  private state!: PuzzleState;
  private staticLayer: Phaser.GameObjects.Container | null = null;
  private highlightLayer: Phaser.GameObjects.Container | null = null;
  private boardLayer: Phaser.GameObjects.Container | null = null;
  private hudLayer: Phaser.GameObjects.Container | null = null;
  private goalsLayer: Phaser.GameObjects.Container | null = null;
  private barViews = new Map<string, BarView>();
  private selectedId: string | null = null;
  private selectionTween: Phaser.Tweens.Tween | null = null;
  private selectionFrame: Phaser.GameObjects.Graphics | null = null;
  private activeDrag: ActiveDrag | null = null;
  private ghost: Phaser.GameObjects.Container | null = null;
  private hoverRoom: string | null = null;
  private toast: Phaser.GameObjects.Container | null = null;
  private toastTimer: Phaser.Time.TimerEvent | null = null;
  private victoryOverlay: Phaser.GameObjects.Container | null = null;
  private victoryShown = false;
  private isAnimating = false;

  constructor() {
    super('Puzzle');
  }

  preload(): void {
    this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'Загрузка уровня', {
      fontFamily: FONT,
      fontSize: '24px',
      color: UI_COLORS.ink,
    }).setOrigin(0.5);
    this.load.json(LEVEL_KEY, `${import.meta.env.BASE_URL}levels/level-01.json`);
  }

  create(): void {
    this.cameras.main.setBackgroundColor(BRAND.dark);
    this.children.removeAll(true);

    let level: Level;
    try {
      level = parseLevel(this.cache.json.get(LEVEL_KEY));
    } catch (error: unknown) {
      this.showLevelError(error);
      return;
    }

    this.state = new PuzzleState(level);
    this.victoryShown = false;
    this.isAnimating = false;
    this.victoryOverlay = null;
    this.staticLayer = this.add.container(0, 0).setDepth(0);
    this.highlightLayer = this.add.container(0, 0).setDepth(10);
    this.drawStatic(level);
    this.createRowInput(level);
    this.setupInput();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown, this);
    this.refresh();
  }

  private showLevelError(error: unknown): void {
    const message = error instanceof Error ? error.message : 'level-01.json: неизвестная ошибка';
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
      x: GAME_WIDTH / 2,
      y: 480,
      width: 180,
      height: 52,
      label: 'Обновить',
      fillColor: BRAND.pink,
      textColor: BRAND.text,
      radius: 26,
      onClick: () => window.location.reload(),
    });
  }

  private drawStatic(level: Level): void {
    const layer = this.staticLayer;
    if (!layer) return;
    const gridWidth = level.nights * NIGHT_WIDTH;
    const rowsHeight = level.rooms.length * ROW_HEIGHT;

    const header = this.add.graphics();
    header.fillStyle(color(UI_COLORS.line), 1);
    header.fillRect(0, 0, GAME_WIDTH, 92);
    layer.add(header);
    layer.add(this.add.text(20, 16, level.title, {
      fontFamily: FONT,
      fontSize: '28px',
      fontStyle: 'bold',
      color: UI_COLORS.ink,
    }));
    layer.add(this.add.text(20, 52, `${level.rooms.length} комнат · ${level.nights} ночей`, {
      fontFamily: FONT,
      fontSize: '14px',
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
      square.fillRoundedRect(x, 716, 12, 12, 2);
      layer.add(square);
      const label = this.add.text(x + 20, 713, item.title, {
        fontFamily: FONT,
        fontSize: '13px',
        color: UI_COLORS.inkMuted,
      });
      layer.add(label);
      x += label.width + 42;
    }
    layer.add(this.add.text(GOALS_X, 704,
      'Перетащите бронь в свободный номер. Номера с подсветкой — куда можно переселить.', {
        fontFamily: FONT,
        fontSize: '12px',
        color: UI_COLORS.inkMuted,
        wordWrap: { width: GOALS_WIDTH },
        lineSpacing: 4,
      }));
  }

  private createRowInput(level: Level): void {
    level.rooms.forEach((room, index) => {
      const zone = this.add.zone(FIELD_LEFT, ROWS_TOP + index * ROW_HEIGHT, FIELD_WIDTH, ROW_HEIGHT)
        .setOrigin(0)
        .setDepth(5)
        .setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => {
        if (!this.selectedId || this.isAnimating || this.victoryShown) return;
        this.tryMove(this.selectedId, room.id);
      });
    });
  }

  private setupInput(): void {
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);
    this.input.on('pointerdown', this.onGlobalPointerDown, this);
    this.input.keyboard?.on('keydown', this.onKeyDown, this);
  }

  private onShutdown(): void {
    this.input.off('pointermove', this.onPointerMove, this);
    this.input.off('pointerup', this.onPointerUp, this);
    this.input.off('pointerdown', this.onGlobalPointerDown, this);
    this.input.keyboard?.off('keydown', this.onKeyDown, this);
    this.selectionTween?.stop();
    this.toastTimer?.remove(false);
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.clearSelection();
      return;
    }
    if (event.code === 'KeyZ' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!this.isAnimating && !this.victoryShown && this.state.undo()) this.refresh();
      return;
    }
    if (event.code === 'KeyR' && !event.ctrlKey && !event.metaKey && !this.isAnimating) {
      this.restartLevel();
    }
  }

  private onGlobalPointerDown(_pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]): void {
    if (over.length === 0 && !this.victoryShown) this.clearSelection();
  }

  private refresh(): void {
    this.clearSelection();
    this.boardLayer?.destroy(true);
    this.hudLayer?.destroy(true);
    this.goalsLayer?.destroy(true);
    this.barViews.clear();

    this.boardLayer = this.add.container(0, 0).setDepth(20);
    this.hudLayer = this.add.container(0, 0).setDepth(30);
    this.goalsLayer = this.add.container(0, 0).setDepth(30);
    this.drawRoomsAndBars();
    this.drawHud();
    this.drawGoals();

    if (this.state.solved) this.showVictory();
  }

  private drawRoomsAndBars(): void {
    const layer = this.boardLayer;
    if (!layer) return;
    const categories = new Map(this.state.level.categories.map((category) => [category.id, category.title]));

    this.state.level.rooms.forEach((room, roomIndex) => {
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
      layer.add(this.add.text(32, y + 34, categories.get(room.category) ?? room.category, {
        fontFamily: FONT,
        fontSize: '11px',
        color: UI_COLORS.inkMuted,
      }));
      layer.add(this.add.text(32, y + 49, BED_TITLES[room.bed], {
        fontFamily: FONT,
        fontSize: '10px',
        color: UI_COLORS.inkMuted,
      }));
      this.drawRoomBars(roomIndex, bookings, roomConflict);
    });
  }

  private drawRoomBars(roomIndex: number, bookings: BookingState[], roomConflict: boolean): void {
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
    const height = roomConflict ? Math.min(44, Math.floor((ROW_HEIGHT - 8) / laneCount) - 4) : 44;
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
      container.add(graphics);

      const fontSize = height < 36 ? 12 : 15;
      container.add(this.add.text(10, height / 2, booking.guest, {
        fontFamily: FONT,
        fontSize: `${fontSize}px`,
        fontStyle: 'bold',
        color: BRAND.text,
      }).setOrigin(0, 0.5));
      const nightCount = booking.to - booking.from;
      if (height >= 36 && width >= 160) {
        container.add(this.add.text(width - 10, 7, `${nightCount} ${nightsLabel(nightCount)}`, {
          fontFamily: FONT,
          fontSize: '11px',
          color: BRAND.text,
        }).setOrigin(1, 0));
      }
      if (booking.status === 'checkedIn' && nightCount >= 3) {
        container.add(this.add.text(width - 10, height - 5, 'ЗАЕХАЛ', {
          fontFamily: FONT,
          fontSize: '9px',
          fontStyle: 'bold',
          color: BRAND.text,
        }).setOrigin(1, 1).setAlpha(0.75));
      }

      container.setSize(width, height);
      container.setInteractive({
        hitArea: new Phaser.Geom.Rectangle(0, 0, width, height),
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

  private drawHud(): void {
    const layer = this.hudLayer;
    if (!layer) return;
    layer.add(this.add.text(1260, 26, `Действия ${this.state.usedActions} / ${this.state.level.actions.total}`, {
      fontFamily: FONT,
      fontSize: '20px',
      fontStyle: 'bold',
      color: UI_COLORS.ink,
    }).setOrigin(1, 0));

    const undo = createButton(this, {
      x: 1120 - 65,
      y: 68,
      width: 130,
      height: 32,
      label: 'Отменить',
      fillColor: UI_COLORS.surfaceDark,
      borderColor: UI_COLORS.inkMuted,
      textColor: UI_COLORS.ink,
      fontSize: 14,
      radius: 8,
      onClick: () => {
        if (!this.isAnimating && !this.victoryShown && this.state.undo()) this.refresh();
      },
    });
    undo.setEnabled(this.state.canUndo() && !this.victoryShown);
    layer.add(undo.container);

    const restart = createButton(this, {
      x: 1260 - 60,
      y: 68,
      width: 120,
      height: 32,
      label: 'Заново',
      fillColor: UI_COLORS.surfaceDark,
      borderColor: UI_COLORS.inkMuted,
      textColor: UI_COLORS.ink,
      fontSize: 14,
      radius: 8,
      onClick: () => {
        if (!this.isAnimating) this.restartLevel();
      },
    });
    layer.add(restart.container);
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
    layer.add(this.add.text(GOALS_X + 20, NIGHTS_TOP + 20, 'ЦЕЛИ', {
      fontFamily: FONT,
      fontSize: '13px',
      fontStyle: 'bold',
      color: UI_COLORS.inkMuted,
      letterSpacing: 2,
    }));

    const goals = this.state.goals();
    goals.forEach((goal, index) => {
      const y = NIGHTS_TOP + 62 + index * 82;
      const icon = this.add.graphics();
      if (goal.done) {
        icon.fillStyle(color(UI_COLORS.success), 1);
        icon.fillCircle(GOALS_X + 28, y + 9, 9);
        icon.lineStyle(2, color(BRAND.text), 1);
        icon.lineBetween(GOALS_X + 23, y + 9, GOALS_X + 27, y + 13);
        icon.lineBetween(GOALS_X + 27, y + 13, GOALS_X + 34, y + 4);
      } else {
        icon.lineStyle(1.5, color(UI_COLORS.inkMuted), 1);
        icon.strokeCircle(GOALS_X + 28, y + 9, 9);
      }
      layer.add(icon);
      layer.add(this.add.text(GOALS_X + 48, y - 2, goal.title, {
        fontFamily: FONT,
        fontSize: '16px',
        fontStyle: 'bold',
        color: UI_COLORS.ink,
      }));
      layer.add(this.add.text(GOALS_X + 48, y + 25, goal.detail, {
        fontFamily: FONT,
        fontSize: '12px',
        color: UI_COLORS.inkMuted,
      }));
    });

    const dividerY = NIGHTS_TOP + 70 + goals.length * 82;
    panel.lineStyle(1, color(UI_COLORS.line), 1);
    panel.lineBetween(GOALS_X + 20, dividerY, GOALS_X + GOALS_WIDTH - 20, dividerY);
    layer.add(this.add.text(GOALS_X + 20, dividerY + 20, 'ДЕЙСТВИЯ', {
      fontFamily: FONT,
      fontSize: '12px',
      fontStyle: 'bold',
      color: UI_COLORS.inkMuted,
      letterSpacing: 1.5,
    }));
    layer.add(this.add.text(GOALS_X + 20, dividerY + 45,
      `${this.state.usedActions} / ${this.state.level.actions.total}`, {
        fontFamily: FONT,
        fontSize: '34px',
        fontStyle: 'bold',
        color: UI_COLORS.ink,
      }));
    layer.add(this.add.text(GOALS_X + 20, dividerY + 88, 'потрачено', {
      fontFamily: FONT,
      fontSize: '12px',
      color: UI_COLORS.inkMuted,
    }));
    layer.add(this.add.text(GOALS_X + 20, dividerY + 124,
      'Розовая обводка — брони пересекаются по ночам. Номер с розовой полосой — в нём конфликт.', {
        fontFamily: FONT,
        fontSize: '12px',
        color: UI_COLORS.inkMuted,
        wordWrap: { width: GOALS_WIDTH - 40 },
        lineSpacing: 4,
      }));
    layer.add(this.add.text(GOALS_X + 20, GRID_BOTTOM - 78,
      'Перенос — 1 действие.\nЗаехавшие брони заморожены.', {
        fontFamily: FONT,
        fontSize: '12px',
        color: UI_COLORS.inkMuted,
        wordWrap: { width: GOALS_WIDTH - 40 },
        lineSpacing: 4,
      }));
  }

  private onBookingPointerDown(bookingId: string, pointer: Phaser.Input.Pointer): void {
    if (this.isAnimating || this.victoryShown) return;
    const booking = this.state.booking(bookingId);
    if (!booking) return;
    if (booking.status === 'checkedIn') {
      this.showToast('Гость уже заехал — бронь заморожена');
      return;
    }
    if (this.state.actionsLeft === 0) {
      this.showToast('Действия закончились — отмените ход или начните заново');
      return;
    }

    if (this.selectedId !== bookingId) {
      this.clearSelection();
      this.selectedId = bookingId;
      const view = this.barViews.get(bookingId);
      if (view) {
        this.selectionFrame = this.add.graphics().setDepth(25);
        this.selectionFrame.lineStyle(3, color(UI_COLORS.success), 1);
        this.selectionFrame.strokeRoundedRect(
          view.container.x - 1,
          view.container.y - 1,
          view.width + 2,
          view.height + 2,
          9,
        );
        this.selectionTween = this.tweens.add({
          targets: view.container,
          alpha: { from: 1, to: 0.72 },
          duration: 420,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      }
    }
    this.drawHighlights();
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
    if (!drag || drag.pointerId !== pointer.id || this.isAnimating) return;
    const distance = Math.hypot(pointer.x - drag.startX, pointer.y - drag.startY);
    if (!drag.dragging && distance >= 8) {
      drag.dragging = true;
      this.createGhost(drag.bookingId);
    }
    if (!drag.dragging) return;

    const view = this.barViews.get(drag.bookingId);
    if (this.ghost && view) {
      this.ghost.setPosition(pointer.x - view.width / 2, pointer.y - view.height / 2);
    }
    const room = this.roomAt(pointer.x, pointer.y)?.id ?? null;
    if (room !== this.hoverRoom) {
      this.hoverRoom = room;
      this.drawHighlights();
    }
  }

  private onPointerUp(pointer: Phaser.Input.Pointer): void {
    const drag = this.activeDrag;
    if (!drag || drag.pointerId !== pointer.id) return;
    this.activeDrag = null;
    if (!drag.dragging) return;
    const room = this.roomAt(pointer.x, pointer.y);
    if (!room) {
      this.clearSelection();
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

  private drawHighlights(): void {
    const layer = this.highlightLayer;
    if (!layer) return;
    layer.removeAll(true);
    if (!this.selectedId) return;
    const graphics = this.add.graphics();
    this.state.level.rooms.forEach((room, index) => {
      const y = ROWS_TOP + index * ROW_HEIGHT;
      const allowed = this.state.canMove(this.selectedId ?? '', room.id).ok;
      if (allowed) {
        graphics.fillStyle(color(UI_COLORS.success), 0.08);
        graphics.fillRect(GRID_LEFT, y, GRID_RIGHT - GRID_LEFT, ROW_HEIGHT);
        graphics.fillStyle(color(UI_COLORS.success), 0.16);
        graphics.fillRect(FIELD_LEFT, y, ROOM_COLUMN_WIDTH, ROW_HEIGHT);
        graphics.fillStyle(color(UI_COLORS.success), 0.9);
        graphics.fillRect(FIELD_LEFT, y, 3, ROW_HEIGHT);
      } else {
        graphics.fillStyle(0x000000, 0.3);
        graphics.fillRect(GRID_LEFT, y, GRID_RIGHT - GRID_LEFT, ROW_HEIGHT);
        graphics.fillRect(FIELD_LEFT, y, ROOM_COLUMN_WIDTH, ROW_HEIGHT);
      }
    });
    if (this.hoverRoom) {
      const index = this.state.level.rooms.findIndex((room) => room.id === this.hoverRoom);
      if (index >= 0) {
        graphics.lineStyle(2, color(UI_COLORS.success), 0.85);
        graphics.strokeRect(FIELD_LEFT + 1, ROWS_TOP + index * ROW_HEIGHT + 1, FIELD_WIDTH - 2, ROW_HEIGHT - 2);
      }
    }
    layer.add(graphics);
  }

  private roomAt(x: number, y: number): Room | null {
    if (x < FIELD_LEFT || x > GRID_RIGHT || y < ROWS_TOP || y >= GRID_BOTTOM) return null;
    const index = Math.floor((y - ROWS_TOP) / ROW_HEIGHT);
    return this.state.level.rooms[index] ?? null;
  }

  private tryMove(bookingId: string, roomId: string): void {
    const check = this.state.canMove(bookingId, roomId);
    if (!check.ok) {
      this.showToast(check.reason ?? 'Перенос невозможен');
      this.clearSelection();
      return;
    }
    const result = this.state.move(bookingId, roomId);
    if (!result.ok) {
      this.showToast(result.reason ?? 'Перенос невозможен');
      this.clearSelection();
      return;
    }

    const view = this.barViews.get(bookingId);
    const booking = this.state.booking(bookingId);
    const roomIndex = this.state.level.rooms.findIndex((room) => room.id === roomId);
    if (!view || !booking || roomIndex < 0) {
      this.refresh();
      return;
    }
    const targetX = GRID_LEFT + (booking.from - 1) * NIGHT_WIDTH + 3;
    const targetY = ROWS_TOP + roomIndex * ROW_HEIGHT + (ROW_HEIGHT - view.height) / 2;
    this.isAnimating = true;
    this.clearSelection();
    this.tweens.add({
      targets: view.container,
      x: targetX,
      y: targetY,
      duration: 180,
      ease: 'Sine.easeInOut',
      onComplete: () => {
        this.isAnimating = false;
        this.refresh();
      },
    });
  }

  private clearSelection(): void {
    this.selectionTween?.stop();
    this.selectionTween = null;
    this.selectionFrame?.destroy();
    this.selectionFrame = null;
    if (this.selectedId) {
      const view = this.barViews.get(this.selectedId);
      view?.container.setAlpha(1);
    }
    this.selectedId = null;
    this.activeDrag = null;
    this.hoverRoom = null;
    this.ghost?.destroy(true);
    this.ghost = null;
    this.highlightLayer?.removeAll(true);
  }

  private restartLevel(): void {
    this.state.restart();
    this.hideVictory();
    this.isAnimating = false;
    this.refresh();
  }

  private showToast(message: string): void {
    this.toastTimer?.remove(false);
    this.toast?.destroy(true);
    const toast = this.add.container(GAME_WIDTH / 2, 660).setDepth(2000);
    const text = this.add.text(0, 0, message, {
      fontFamily: FONT,
      fontSize: '15px',
      color: UI_COLORS.ink,
      align: 'center',
      wordWrap: { width: 820 },
    }).setOrigin(0.5);
    const width = Math.max(220, Math.min(880, text.width + 44));
    const height = Math.max(44, text.height + 20);
    const background = this.add.graphics();
    background.fillStyle(color(UI_COLORS.toast), 1);
    background.fillRoundedRect(-width / 2, -height / 2, width, height, height / 2);
    background.lineStyle(1.5, color(BRAND.pink), 1);
    background.strokeRoundedRect(-width / 2, -height / 2, width, height, height / 2);
    toast.add([background, text]);
    this.toast = toast;
    this.toastTimer = this.time.delayedCall(1800, () => {
      if (this.toast === toast) {
        toast.destroy(true);
        this.toast = null;
        this.toastTimer = null;
      }
    });
  }

  private showVictory(): void {
    if (this.victoryShown) return;
    this.victoryShown = true;
    this.clearSelection();
    const overlay = this.add.container(0, 0).setDepth(1000);
    const blocker = this.add.zone(0, 0, GAME_WIDTH, GAME_HEIGHT)
      .setOrigin(0)
      .setInteractive({ useHandCursor: true });
    overlay.add(blocker);
    const shade = this.add.graphics();
    shade.fillStyle(0x000000, 0.72);
    shade.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    overlay.add(shade);

    const panel = this.add.graphics();
    panel.fillStyle(color(UI_COLORS.surfaceDark), 1);
    panel.fillRoundedRect(GAME_WIDTH / 2 - 310, GAME_HEIGHT / 2 - 190, 620, 380, 16);
    panel.lineStyle(2, color(UI_COLORS.success), 1);
    panel.strokeRoundedRect(GAME_WIDTH / 2 - 310, GAME_HEIGHT / 2 - 190, 620, 380, 16);
    overlay.add(panel);
    overlay.add(this.add.text(GAME_WIDTH / 2, 250, 'ПОБЕДА', {
      fontFamily: FONT,
      fontSize: '46px',
      fontStyle: 'bold',
      color: BRAND.pink,
    }).setOrigin(0.5).setShadow(0, 0, BRAND.pink, 20, false, true));
    overlay.add(this.add.text(GAME_WIDTH / 2, 310,
      `${this.state.level.title} · ${this.state.level.nights} ночей`, {
        fontFamily: FONT,
        fontSize: '20px',
        color: UI_COLORS.ink,
      }).setOrigin(0.5));
    overlay.add(this.add.text(GAME_WIDTH / 2, 344,
      `Действий: ${this.state.usedActions} из ${this.state.level.actions.total}`, {
        fontFamily: FONT,
        fontSize: '16px',
        color: UI_COLORS.inkMuted,
      }).setOrigin(0.5));

    this.state.goals().forEach((goal, index) => {
      const y = 386 + index * 30;
      const check = this.add.graphics();
      check.lineStyle(2, color(UI_COLORS.success), 1);
      check.lineBetween(420, y + 5, 426, y + 11);
      check.lineBetween(426, y + 11, 438, y - 3);
      overlay.add(check);
      overlay.add(this.add.text(450, y - 5, goal.title, {
        fontFamily: FONT,
        fontSize: '16px',
        color: UI_COLORS.ink,
      }));
    });

    const again = createButton(this, {
      x: GAME_WIDTH / 2 - 120,
      y: 542,
      width: 220,
      height: 52,
      label: 'Играть заново',
      fillColor: UI_COLORS.success,
      textColor: BRAND.text,
      radius: 26,
      onClick: () => this.restartLevel(),
    });
    overlay.add(again.container);
    const title = createButton(this, {
      x: GAME_WIDTH / 2 + 120,
      y: 542,
      width: 220,
      height: 52,
      label: 'На титул',
      fillColor: UI_COLORS.surfaceDark,
      borderColor: UI_COLORS.inkMuted,
      textColor: UI_COLORS.ink,
      radius: 26,
      onClick: () => this.scene.start('Title'),
    });
    overlay.add(title.container);
    this.victoryOverlay = overlay;
  }

  private hideVictory(): void {
    this.victoryOverlay?.destroy(true);
    this.victoryOverlay = null;
    this.victoryShown = false;
  }
}
