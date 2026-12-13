import { BED_REQUEST_TITLES, BED_TITLES, bedFits } from '../level/beds';
import type { Category, Level, LevelBooking, LevelGoal, Room } from '../level/types';
import { formatMoney, nightsText, rub, signedRub } from '../format';

/** Текущее состояние брони: копия данных уровня, которую меняют ходы. */
export type BookingState = LevelBooking;

export interface CancelledBooking {
  id: string;
  guest: string;
  room: string;
  from: number;
  to: number;
  category: string;
  atAction: number;
}

export interface MoveResult {
  ok: boolean;
  reason?: string;
}

export interface GoalStatus {
  type: LevelGoal['type'];
  title: string;
  detail: string;
  done: boolean;
}

export interface Rating {
  completed: boolean;
  stars: number;
  revenue: number;
  revenueTarget: number;
  loyalty: number;
  loyaltyMin: number;
  relocations: number;
  cancelled: number;
  starRevenue: boolean;
  starLoyalty: boolean;
}

export interface RevenueEstimate {
  ok: boolean;
  reason?: string;
  delta: number;
  kind: 'same' | 'upgrade' | 'downgrade';
}

export interface StateEvent {
  kind: 'move' | 'split' | 'merge' | 'prepay' | 'cancel';
  message: string;
  tone: 'good' | 'bad' | 'info';
}

export interface RiskInfo {
  bookingId: string;
  guest: string;
  actionsLeft: number;
}

interface Snapshot {
  bookings: BookingState[];
  cancelled: CancelledBooking[];
  usedActions: number;
  prepaymentsUsed: number;
}

function copyBooking(booking: BookingState): BookingState {
  return { ...booking };
}

function cloneSnapshot(snapshot: Snapshot): Snapshot {
  return {
    bookings: snapshot.bookings.map(copyBooking),
    cancelled: snapshot.cancelled.map((item) => ({ ...item })),
    usedActions: snapshot.usedActions,
    prepaymentsUsed: snapshot.prepaymentsUsed,
  };
}

function overlaps(a: Pick<BookingState, 'from' | 'to'>, b: Pick<BookingState, 'from' | 'to'>): boolean {
  return a.from < b.to && b.from < a.to;
}

/** Сжимает занятые ночи в короткие диапазоны для сообщения об ошибке. */
function formatRanges(nights: readonly number[]): string {
  const ranges: string[] = [];
  let start = nights[0];
  let previous = nights[0];
  if (start === undefined || previous === undefined) return '';

  for (let index = 1; index < nights.length; index += 1) {
    const night = nights[index];
    if (night === undefined) continue;
    if (night === previous + 1) {
      previous = night;
      continue;
    }
    ranges.push(start === previous ? `${start}` : `${start}–${previous}`);
    start = night;
    previous = night;
  }
  ranges.push(start === previous ? `${start}` : `${start}–${previous}`);

  const visible = ranges.slice(0, 3).join(', ');
  return ranges.length > 3 ? `${visible}, …` : visible;
}

/** Стоимость одной ночи: гость платит свой тариф, а разница до тарифа номера — потеря. */
function nightRevenue(booking: Pick<BookingState, 'category'>, room: Room, categories: Map<string, Category>): number {
  const booked = categories.get(booking.category)?.rate ?? 0;
  const actual = categories.get(room.category)?.rate ?? booked;
  return booked - Math.abs(booked - actual);
}

/** Игровое состояние без Phaser: ходы, деньги, лояльность, звёзды и цели. */
export class PuzzleState {
  readonly level: Level;

  private readonly initial: Snapshot;
  private current: Snapshot;
  private history: Snapshot[] = [];
  private readonly categories: Map<string, Category>;
  private readonly rooms: Map<string, Room>;
  private readonly initialRoomById: Map<string, string>;

  /** Событие последнего хода — сцена показывает его тостом. */
  lastEvent: StateEvent | null = null;

  constructor(level: Level) {
    this.level = level;
    this.categories = new Map(level.categories.map((category) => [category.id, category]));
    this.rooms = new Map(level.rooms.map((room) => [room.id, room]));
    const started: Snapshot = {
      bookings: level.bookings.map(copyBooking),
      cancelled: [],
      usedActions: 0,
      prepaymentsUsed: 0,
    };
    this.initial = cloneSnapshot(started);
    this.current = cloneSnapshot(started);
    this.initialRoomById = new Map(level.bookings.map((booking) => [booking.id, booking.room]));
  }

  // ── чтение состояния ────────────────────────────────────────────────────

  get bookings(): readonly BookingState[] {
    return this.current.bookings.map(copyBooking);
  }

  get cancelled(): readonly CancelledBooking[] {
    return this.current.cancelled.map((item) => ({ ...item }));
  }

  get usedActions(): number {
    return this.current.usedActions;
  }

  get actionsLeft(): number {
    return Math.max(0, this.level.actions.total - this.current.usedActions);
  }

  get prepaymentsLeft(): number {
    return Math.max(0, this.level.actions.prepayment - this.current.prepaymentsUsed);
  }

  get conflicts(): number {
    let count = 0;
    for (const room of this.level.rooms) {
      const bookings = this.current.bookings.filter((booking) => booking.room === room.id);
      for (let first = 0; first < bookings.length; first += 1) {
        const a = bookings[first];
        if (!a) continue;
        for (let second = first + 1; second < bookings.length; second += 1) {
          const b = bookings[second];
          if (b && overlaps(a, b)) count += 1;
        }
      }
    }
    return count;
  }

  get solved(): boolean {
    return this.goals().every((goal) => goal.done);
  }

  /** Выручка: сумма тарифов размещения за вычетом стоимости бесплатных апгрейдов. */
  get revenue(): number {
    let total = 0;
    for (const booking of this.current.bookings) {
      const room = this.rooms.get(booking.room);
      if (!room) continue;
      const nights = booking.to - booking.from;
      total += nights * nightRevenue(booking, room, this.categories);
    }
    return total;
  }

  get revenueTarget(): number {
    return this.level.targets.revenue;
  }

  /** Максимум, который уровень может принести, если все стоят в своих категориях. */
  get revenuePotential(): number {
    return this.current.bookings.reduce((sum, booking) => {
      const rate = this.categories.get(booking.category)?.rate ?? 0;
      return sum + rate * (booking.to - booking.from);
    }, 0);
  }

  /** Потеря выручки на смене категорий: апгрейды и даунгрейды. */
  get categoryLoss(): number {
    return this.current.bookings.reduce((sum, booking) => {
      const booked = this.categories.get(booking.category)?.rate ?? 0;
      const actual = this.rooms.get(booking.room)?.category;
      const actualRate = actual ? (this.categories.get(actual)?.rate ?? booked) : booked;
      return sum + Math.abs(booked - actualRate) * (booking.to - booking.from);
    }, 0);
  }

  get loyalty(): number {
    return this.loyaltyOf(this.current.bookings, this.current.cancelled);
  }

  get loyaltyMin(): number {
    return this.level.targets.loyaltyMin;
  }

  /** Переселения заехавших гостей: заморозка делает их невозможными, счётчик подтверждает 0. */
  get relocations(): number {
    return this.current.bookings.filter(
      (booking) => booking.status === 'checkedIn' && this.initialRoomById.get(booking.id) !== booking.room,
    ).length;
  }

  get rating(): Rating {
    const revenue = this.revenue;
    const loyalty = this.loyalty;
    const completed = this.solved;
    const starRevenue = revenue >= this.level.targets.revenue;
    const starLoyalty = loyalty >= this.level.targets.loyaltyMin && this.relocations === 0;
    return {
      completed,
      stars: completed ? 1 + (starRevenue ? 1 : 0) + (starLoyalty ? 1 : 0) : 0,
      revenue,
      revenueTarget: this.level.targets.revenue,
      loyalty,
      loyaltyMin: this.level.targets.loyaltyMin,
      relocations: this.relocations,
      cancelled: this.current.cancelled.length,
      starRevenue,
      starLoyalty,
    };
  }

  private loyaltyOf(bookings: readonly BookingState[], cancelled: readonly CancelledBooking[]): number {
    const splitGroups = new Set<string>();
    let downgrades = 0;
    let prepaid = 0;
    for (const booking of bookings) {
      if (booking.splitGroup) splitGroups.add(booking.splitGroup);
      const room = this.rooms.get(booking.room);
      const roomRank = room ? this.rankOf(room.category) : 0;
      if (room && roomRank < this.rankOf(booking.category)) downgrades += 1;
      if (booking.prepaid) prepaid += 1;
    }
    const penalty = splitGroups.size * 10 + downgrades * 5 + prepaid * 5 + cancelled.length * 20;
    return Math.max(0, Math.min(100, 100 - penalty));
  }

  // ── справочники ─────────────────────────────────────────────────────────

  booking(id: string): BookingState | undefined {
    const booking = this.current.bookings.find((item) => item.id === id);
    return booking ? copyBooking(booking) : undefined;
  }

  room(id: string): Room | undefined {
    return this.rooms.get(id);
  }

  category(id: string): Category | undefined {
    return this.categories.get(id);
  }

  categoryTitle(id: string): string {
    return this.categories.get(id)?.title ?? id;
  }

  rankOf(categoryId: string): number {
    return this.level.categories.findIndex((category) => category.id === categoryId);
  }

  /** Категория брони выше или ниже категории номера. */
  changeKind(bookingId: string, roomId: string): 'same' | 'upgrade' | 'downgrade' {
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    const room = this.rooms.get(roomId);
    if (!booking || !room) return 'same';
    const diff = this.rankOf(room.category) - this.rankOf(booking.category);
    if (diff > 0) return 'upgrade';
    if (diff < 0) return 'downgrade';
    return 'same';
  }

  roomBookings(roomId: string): BookingState[] {
    return this.current.bookings
      .filter((booking) => booking.room === roomId)
      .map(copyBooking)
      .sort((a, b) => a.from - b.from || a.to - b.to || a.id.localeCompare(b.id));
  }

  conflictsFor(bookingId: string): number {
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    if (!booking) return 0;
    return this.current.bookings.filter(
      (other) => other.id !== booking.id && other.room === booking.room && overlaps(booking, other),
    ).length;
  }

  /** Ближайшая бронь под риском отмены: для HUD и подсветки. */
  activeRisk(): RiskInfo | null {
    let nearest: RiskInfo | null = null;
    for (const booking of this.current.bookings) {
      if (booking.cancelAtAction === null || booking.prepaid) continue;
      const left = booking.cancelAtAction - this.current.usedActions;
      if (left > 0 && (!nearest || left < nearest.actionsLeft)) {
        nearest = { bookingId: booking.id, guest: booking.guest, actionsLeft: left };
      }
    }
    return nearest;
  }

  riskFor(bookingId: string): number | null {
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    if (!booking || booking.cancelAtAction === null || booking.prepaid) return null;
    return Math.max(0, booking.cancelAtAction - this.current.usedActions);
  }

  // ── перенос ─────────────────────────────────────────────────────────────

  canMove(bookingId: string, roomId: string): MoveResult {
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    if (!booking) return { ok: false, reason: 'Бронь не найдена' };
    if (booking.status === 'checkedIn') {
      return { ok: false, reason: 'Гость уже заехал — бронь заморожена' };
    }
    if (roomId === booking.room) {
      return { ok: false, reason: `Бронь уже в номере ${roomId}` };
    }
    if (this.actionsLeft <= 0) return { ok: false, reason: 'Действия закончились' };

    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, reason: 'Номер не найден' };
    if (!bedFits(room.bed, booking.bed)) {
      return {
        ok: false,
        reason: `Кровать не подходит: «${BED_TITLES[room.bed]}» в ${roomId}, а гостю — ${BED_REQUEST_TITLES[booking.bed].toLowerCase()}`,
      };
    }

    const occupied = this.current.bookings.filter(
      (other) => other.id !== booking.id && other.room === roomId && overlaps(booking, other),
    );
    if (occupied.length > 0) {
      const nights: number[] = [];
      for (let night = booking.from; night < booking.to; night += 1) {
        if (occupied.some((other) => other.from <= night && night < other.to)) {
          nights.push(night);
        }
      }
      const count = nights.length;
      const ranges = formatRanges(nights);
      const reason = count === 1
        ? `В номере ${roomId} занята ночь ${ranges}`
        : nightWordIsFew(count)
          ? `В номере ${roomId} заняты ночи ${ranges}`
          : `В номере ${roomId} занято ${count} ночей: ${ranges}`;
      return { ok: false, reason };
    }

    return { ok: true };
  }

  move(bookingId: string, roomId: string): MoveResult {
    const result = this.canMove(bookingId, roomId);
    if (!result.ok) return result;
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    const room = this.rooms.get(roomId);
    if (!booking || !room) return { ok: false, reason: 'Бронь или номер не найдены' };

    const before = this.revenue;
    this.pushHistory();
    booking.room = roomId;
    this.current.usedActions += 1;

    const delta = this.revenue - before;
    const kind = this.changeKind(bookingId, roomId);
    const kindText = kind === 'upgrade' ? 'Апсейл' : kind === 'downgrade' ? 'Даунгрейд' : 'Перенос';
    this.lastEvent = {
      kind: 'move',
      tone: kind === 'upgrade' ? 'info' : kind === 'downgrade' ? 'bad' : 'info',
      message: `${kindText}: ${booking.guest} → номер ${roomId}, выручка ${signedRub(delta)}`,
    };
    this.advanceRisk();
    return { ok: true };
  }

  // ── сплит и склейка ─────────────────────────────────────────────────────

  canSplit(bookingId: string): MoveResult {
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    if (!booking) return { ok: false, reason: 'Бронь не найдена' };
    if (booking.status === 'checkedIn') {
      return { ok: false, reason: 'Гость уже заехал — бронь заморожена' };
    }
    if (booking.to - booking.from < 2) {
      return { ok: false, reason: 'Сплит возможен только для проживания от 2 ночей' };
    }
    if (booking.splitGroup) {
      return { ok: false, reason: 'Бронь уже разделена — сначала склейте части' };
    }
    if (this.actionsLeft <= 0) return { ok: false, reason: 'Действия закончились' };
    return { ok: true };
  }

  canSplitAt(bookingId: string, night: number): MoveResult {
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    if (!booking) return { ok: false, reason: 'Бронь не найдена' };
    if (night <= booking.from || night >= booking.to) {
      return { ok: false, reason: 'Ночь переезда должна быть внутри проживания' };
    }
    return { ok: true };
  }

  canSplitTo(bookingId: string, night: number, roomId: string): MoveResult {
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    if (!booking) return { ok: false, reason: 'Бронь не найдена' };
    if (roomId === booking.room) return { ok: false, reason: 'Для второй части нужен другой номер' };
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, reason: 'Номер не найден' };
    if (!bedFits(room.bed, booking.bed)) {
      return {
        ok: false,
        reason: `Кровать не подходит: в ${roomId} «${BED_TITLES[room.bed]}»`,
      };
    }
    const clash = this.current.bookings.find(
      (other) => other.id !== booking.id && other.room === roomId && other.from < booking.to && night < other.to,
    );
    if (clash) {
      return { ok: false, reason: `В номере ${roomId} занято с ночи ${clash.from}` };
    }
    return { ok: true };
  }

  split(bookingId: string, night: number, roomId: string): MoveResult {
    const result = this.canSplit(bookingId);
    if (!result.ok) return result;
    for (const check of [this.canSplitAt(bookingId, night), this.canSplitTo(bookingId, night, roomId)]) {
      if (!check.ok) return check;
    }
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    if (!booking) return { ok: false, reason: 'Бронь не найдена' };

    this.pushHistory();
    const oldTo = booking.to;
    const oldPaid = booking.paidUntil;
    const groupId = booking.splitGroup ?? `split-${booking.id}`;

    const second: BookingState = {
      ...booking,
      id: `${booking.id}#2`,
      room: roomId,
      from: night,
      to: oldTo,
      splitGroup: groupId,
      cancelAtAction: null,
      paidUntil: oldPaid !== null && oldPaid >= oldTo ? oldTo : null,
      // Предоплата одна на всю бронь: лояльность не должна штрафоваться дважды.
      prepaid: false,
    };
    booking.to = night;
    booking.splitGroup = groupId;
    booking.paidUntil = oldPaid !== null ? Math.min(oldPaid, night) : null;
    this.current.bookings.push(second);

    this.current.usedActions += 1;
    this.lastEvent = {
      kind: 'split',
      tone: 'bad',
      message: `Сплит: ${booking.guest} переезжает в ${roomId} с ночи ${night} (−10 к лояльности)`,
    };
    this.advanceRisk();
    return { ok: true };
  }

  mergeCandidates(bookingId: string): BookingState[] {
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    if (!booking) return [];
    return this.current.bookings.filter((other) => {
      if (other.id === booking.id) return false;
      if (other.guest !== booking.guest) return false;
      if (other.status === 'checkedIn' || booking.status === 'checkedIn') return false;
      return other.to === booking.from || other.from === booking.to;
    }).map(copyBooking);
  }

  canMerge(firstId: string, secondId: string): MoveResult {
    const first = this.current.bookings.find((item) => item.id === firstId);
    const second = this.current.bookings.find((item) => item.id === secondId);
    if (!first || !second) return { ok: false, reason: 'Бронь не найдена' };
    if (first.id === second.id) return { ok: false, reason: 'Нужны две разные брони' };
    if (first.guest !== second.guest) return { ok: false, reason: 'Склейка — только брони одного гостя' };
    if (first.status === 'checkedIn' || second.status === 'checkedIn') {
      return { ok: false, reason: 'Гость уже заехал — бронь заморожена' };
    }
    if (first.bed !== second.bed) {
      return { ok: false, reason: 'У частей разные запросы по кровати' };
    }
    if (first.to !== second.from && second.to !== first.from) {
      return { ok: false, reason: 'Склеивать можно только проживания подряд' };
    }
    const earlier = first.from <= second.from ? first : second;
    const later = earlier.id === first.id ? second : first;
    const room = this.rooms.get(later.room);
    if (!room) return { ok: false, reason: 'Номер не найден' };
    if (!bedFits(room.bed, earlier.bed)) {
      return { ok: false, reason: `Кровать не подходит: в ${later.room} «${BED_TITLES[room.bed]}»` };
    }
    const clash = this.current.bookings.find(
      (other) =>
        other.id !== earlier.id
        && other.id !== later.id
        && other.room === later.room
        && other.from < later.to
        && earlier.from < other.to,
    );
    if (clash) {
      return { ok: false, reason: `В номере ${later.room} мешает бронь до ночи ${clash.to}` };
    }
    if (this.actionsLeft <= 0) return { ok: false, reason: 'Действия закончились' };
    return { ok: true };
  }

  merge(firstId: string, secondId: string): MoveResult {
    const result = this.canMerge(firstId, secondId);
    if (!result.ok) return result;
    const first = this.current.bookings.find((item) => item.id === firstId);
    const second = this.current.bookings.find((item) => item.id === secondId);
    if (!first || !second) return { ok: false, reason: 'Бронь не найдена' };
    const earlier = first.from <= second.from ? first : second;
    const later = earlier.id === first.id ? second : first;

    this.pushHistory();
    const risks = [first.cancelAtAction, second.cancelAtAction].filter((value): value is number => value !== null);
    const merged: BookingState = {
      ...earlier,
      from: earlier.from,
      to: later.to,
      room: later.room,
      splitGroup: null,
      status: earlier.status,
      paidUntil: earlier.paidUntil !== null && later.paidUntil !== null ? later.to : null,
      vip: earlier.vip || later.vip,
      group: earlier.group !== null && earlier.group === later.group ? earlier.group : null,
      cancelAtAction: risks.length > 0 ? Math.min(...risks) : null,
      prepaid: earlier.prepaid || later.prepaid,
    };
    this.current.bookings = this.current.bookings.filter(
      (item) => item.id !== first.id && item.id !== second.id,
    );
    this.current.bookings.push(merged);
    this.current.usedActions += 1;
    this.lastEvent = {
      kind: 'merge',
      tone: 'good',
      message: `Склейка: ${merged.guest} — одна бронь ${merged.from}–${merged.to} в номере ${merged.room}`,
    };
    this.advanceRisk();
    return { ok: true };
  }

  // ── предоплата и риск отмены ────────────────────────────────────────────

  canPrepay(bookingId: string): MoveResult {
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    if (!booking) return { ok: false, reason: 'Бронь не найдена' };
    if (booking.status !== 'unpaid' && booking.status !== 'overdue') {
      return { ok: false, reason: 'Бронь уже оплачена' };
    }
    if (booking.prepaid) return { ok: false, reason: 'Предоплата уже взята' };
    if (this.prepaymentsLeft <= 0) return { ok: false, reason: 'Пул предоплат исчерпан' };
    if (this.actionsLeft <= 0) return { ok: false, reason: 'Действия закончились' };
    return { ok: true };
  }

  prepay(bookingId: string): MoveResult {
    const result = this.canPrepay(bookingId);
    if (!result.ok) return result;
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    if (!booking) return { ok: false, reason: 'Бронь не найдена' };

    this.pushHistory();
    booking.prepaid = true;
    this.current.usedActions += 1;
    this.current.prepaymentsUsed += 1;
    this.lastEvent = {
      kind: 'prepay',
      tone: 'info',
      message: `Предоплата: ${booking.guest} — риск отмены снят (−5 к лояльности)`,
    };
    this.advanceRisk();
    return { ok: true };
  }

  /** Детерминированная отмена просроченных неоплаченных броней после действия. */
  private advanceRisk(): void {
    const firing = this.current.bookings.filter(
      (booking) => booking.cancelAtAction !== null
        && !booking.prepaid
        && this.current.usedActions >= booking.cancelAtAction,
    );
    for (const booking of firing) {
      this.current.bookings = this.current.bookings.filter((item) => item.id !== booking.id);
      this.current.cancelled.push({
        id: booking.id,
        guest: booking.guest,
        room: booking.room,
        from: booking.from,
        to: booking.to,
        category: booking.category,
        atAction: this.current.usedActions,
      });
      this.lastEvent = {
        kind: 'cancel',
        tone: 'bad',
        message: `Бронь ${booking.guest} отменена: не оплачена. Номер ${booking.room} освободился (−20 к лояльности)`,
      };
    }
  }

  // ── прогноз хода (для подсказки в панели действий) ──────────────────────

  estimateMove(bookingId: string, roomId: string): RevenueEstimate {
    const check = this.canMove(bookingId, roomId);
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    const room = this.rooms.get(roomId);
    if (!booking || !room) return { ok: false, reason: 'Бронь или номер не найдены', delta: 0, kind: 'same' };
    const before = nightRevenue(booking, this.rooms.get(booking.room) ?? room, this.categories);
    const after = nightRevenue(booking, room, this.categories);
    return {
      ok: check.ok,
      ...(check.reason ? { reason: check.reason } : {}),
      delta: (after - before) * (booking.to - booking.from),
      kind: this.changeKind(bookingId, roomId),
    };
  }

  /** Короткая подпись хода для панели действий. */
  describeMove(bookingId: string, roomId: string): string {
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    if (!booking) return '';
    const nights = booking.to - booking.from;
    const estimate = this.estimateMove(bookingId, roomId);
    if (!estimate.ok) return estimate.reason ?? 'Перенос невозможен';
    if (estimate.kind === 'same') {
      return `Тот же тариф · выручка ${signedRub(estimate.delta)}`;
    }
    const from = this.categoryTitle(booking.category);
    const to = this.categoryTitle(this.rooms.get(roomId)?.category ?? booking.category);
    const label = estimate.kind === 'upgrade' ? 'Апсейл' : 'Даунгрейд';
    return `${label}: ${from} → ${to} · ${nightsText(nights)} · ${signedRub(estimate.delta)}`;
  }

  /** Текст про стоимость апсейла: разница тарифов за ночь. */
  upgradeNote(bookingId: string, roomId: string): string | null {
    const booking = this.current.bookings.find((item) => item.id === bookingId);
    const room = this.rooms.get(roomId);
    if (!booking || !room) return null;
    const booked = this.categories.get(booking.category)?.rate ?? 0;
    const actual = this.categories.get(room.category)?.rate ?? booked;
    if (actual <= booked) return null;
    return `Апсейл: номер дороже тарифа гостя на ${rub(actual - booked)} за ночь`;
  }

  // ── история и цели ──────────────────────────────────────────────────────

  private pushHistory(): void {
    this.history.push(cloneSnapshot(this.current));
    if (this.history.length > 60) this.history.shift();
    this.lastEvent = null;
  }

  undo(): boolean {
    const entry = this.history.pop();
    if (!entry) return false;
    this.current = entry;
    this.lastEvent = null;
    return true;
  }

  canUndo(): boolean {
    return this.history.length > 0;
  }

  restart(): void {
    this.current = cloneSnapshot(this.initial);
    this.history = [];
    this.lastEvent = null;
  }

  goals(): GoalStatus[] {
    const active = this.current.bookings;
    const vip = active.find((booking) => booking.vip);
    return this.level.goals.map((goal): GoalStatus => {
      if (goal.type === 'placeAll') {
        const conflicts = this.conflicts;
        const cancelled = this.current.cancelled.length;
        let detail = 'Готово';
        if (conflicts > 0) detail = `Пересечений: ${conflicts}`;
        if (cancelled > 0) detail = `Отменено броней: ${cancelled}`;
        return {
          type: goal.type,
          title: 'Все брони размещены',
          detail,
          done: conflicts === 0 && cancelled === 0,
        };
      }
      if (goal.type === 'vipStaysInRoom') {
        return {
          type: goal.type,
          title: 'VIP в своём номере',
          detail: vip ? `${vip.guest} · номер ${vip.room}` : `Целевой номер ${goal.room}`,
          done: vip?.room === goal.room,
        };
      }
      if (goal.type === 'revenueTarget') {
        return {
          type: goal.type,
          title: 'Выручка не ниже цели',
          detail: `${formatMoney(this.revenue)} / ${formatMoney(this.level.targets.revenue)} ₽`,
          done: this.revenue >= this.level.targets.revenue,
        };
      }
      if (goal.type === 'groupInOneRoom') {
        const groupBookings = active.filter((booking) => booking.group === goal.group);
        const rooms = new Set(groupBookings.map((booking) => booking.room));
        return {
          type: goal.type,
          title: 'Группа в одном номере',
          detail: groupBookings.length === 0
            ? 'Группа не размещена'
            : rooms.size === 1
              ? `Номер ${[...rooms][0] ?? ''}`
              : `Номеров: ${rooms.size}`,
          done: groupBookings.length > 0 && rooms.size === 1,
        };
      }
      if (goal.type === 'keepBooking') {
        const booking = active.find((item) => item.id === goal.booking);
        const cancelled = this.current.cancelled.some((item) => item.id === goal.booking);
        const riskLeft = booking && booking.cancelAtAction !== null && !booking.prepaid
          ? Math.max(0, booking.cancelAtAction - this.current.usedActions)
          : null;
        return {
          type: goal.type,
          title: 'Бронь сохранена',
          detail: cancelled
            ? 'Отменена — не оплачена'
            : !booking
              ? 'Бронь не найдена'
              : riskLeft !== null
                ? `${booking.guest} · риск отмены через ${riskLeft}`
                : `${booking.guest} · предоплата взята`,
          done: !cancelled && booking !== undefined && riskLeft === null,
        };
      }
      const guestBookings = active.filter((booking) => booking.guest === goal.guest);
      return {
        type: goal.type,
        title: 'Одна бронь у гостя',
        detail: guestBookings.length === 0
          ? 'Гостя нет на поле'
          : guestBookings.length === 1
            ? `${goal.guest} · ${guestBookings[0]?.room ?? ''}`
            : `Броней: ${guestBookings.length}`,
        done: guestBookings.length === 1,
      };
    });
  }

  vipRoom(): string | null {
    return this.current.bookings.find((booking) => booking.vip)?.room ?? null;
  }
}

function nightWordIsFew(count: number): boolean {
  const last = count % 10;
  const lastTwo = count % 100;
  if (lastTwo >= 11 && lastTwo <= 14) return false;
  return last >= 2 && last <= 4;
}
