import type { BookingStatus } from '../brand';
import type { Level } from '../level/types';

export interface BookingState {
  id: string;
  guest: string;
  room: string;
  from: number;
  to: number;
  category: string;
  status: BookingStatus;
  paidUntil: number | null;
  group: string | null;
  vip: boolean;
}

export interface MoveResult {
  ok: boolean;
  reason?: string;
}

export interface GoalStatus {
  type: 'placeAll' | 'vipStaysInRoom';
  title: string;
  detail: string;
  done: boolean;
}

interface HistoryEntry {
  bookingId: string;
  room: string;
  usedActions: number;
}

function copyBooking(booking: BookingState): BookingState {
  return { ...booking };
}

function overlaps(a: Pick<BookingState, 'from' | 'to'>, b: Pick<BookingState, 'from' | 'to'>): boolean {
  return a.from < b.to && b.from < a.to;
}

function nightWord(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return 'ночей';
  if (last === 1) return 'ночь';
  if (last >= 2 && last <= 4) return 'ночи';
  return 'ночей';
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

/** Игровое состояние без Phaser: переносы, конфликты, история и цели. */
export class PuzzleState {
  readonly level: Level;

  private readonly initialBookings: BookingState[];
  private currentBookings: BookingState[];
  private history: HistoryEntry[] = [];
  private actionCount = 0;

  constructor(level: Level) {
    this.level = level;
    this.initialBookings = level.bookings.map(copyBooking);
    this.currentBookings = this.initialBookings.map(copyBooking);
  }

  get bookings(): readonly BookingState[] {
    return this.currentBookings.map(copyBooking);
  }

  get usedActions(): number {
    return this.actionCount;
  }

  get actionsLeft(): number {
    return Math.max(0, this.level.actions.total - this.actionCount);
  }

  get conflicts(): number {
    let count = 0;
    for (const room of this.level.rooms) {
      const bookings = this.currentBookings.filter((booking) => booking.room === room.id);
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

  get movedTimes(): number {
    return this.usedActions;
  }

  booking(id: string): BookingState | undefined {
    const booking = this.currentBookings.find((item) => item.id === id);
    return booking ? copyBooking(booking) : undefined;
  }

  roomBookings(roomId: string): BookingState[] {
    return this.currentBookings
      .filter((booking) => booking.room === roomId)
      .map(copyBooking)
      .sort((a, b) => a.from - b.from || a.to - b.to || a.id.localeCompare(b.id));
  }

  conflictsFor(bookingId: string): number {
    const booking = this.currentBookings.find((item) => item.id === bookingId);
    if (!booking) return 0;
    return this.currentBookings.filter(
      (other) => other.id !== booking.id && other.room === booking.room && overlaps(booking, other),
    ).length;
  }

  canMove(bookingId: string, roomId: string): MoveResult {
    const booking = this.currentBookings.find((item) => item.id === bookingId);
    if (!booking) return { ok: false, reason: 'Бронь не найдена' };
    if (booking.status === 'checkedIn') {
      return { ok: false, reason: 'Гость уже заехал — бронь заморожена' };
    }
    if (roomId === booking.room) {
      return { ok: false, reason: `Бронь уже в номере ${roomId}` };
    }
    if (this.actionsLeft <= 0) return { ok: false, reason: 'Действия закончились' };

    const occupied = this.currentBookings.filter(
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
        : nightWord(count) === 'ночи'
          ? `В номере ${roomId} заняты ночи ${ranges}`
          : `В номере ${roomId} занято ${count} ночей: ${ranges}`;
      return { ok: false, reason };
    }

    return { ok: true };
  }

  move(bookingId: string, roomId: string): MoveResult {
    const result = this.canMove(bookingId, roomId);
    if (!result.ok) return result;
    const booking = this.currentBookings.find((item) => item.id === bookingId);
    if (!booking) return { ok: false, reason: 'Бронь не найдена' };

    this.history.push({ bookingId, room: booking.room, usedActions: this.actionCount });
    booking.room = roomId;
    this.actionCount += 1;
    return { ok: true };
  }

  undo(): boolean {
    const entry = this.history.pop();
    if (!entry) return false;
    const booking = this.currentBookings.find((item) => item.id === entry.bookingId);
    if (!booking) return false;
    booking.room = entry.room;
    this.actionCount = entry.usedActions;
    return true;
  }

  canUndo(): boolean {
    return this.history.length > 0;
  }

  restart(): void {
    this.currentBookings = this.initialBookings.map(copyBooking);
    this.actionCount = 0;
    this.history = [];
  }

  goals(): GoalStatus[] {
    const vip = this.currentBookings.find((booking) => booking.vip);
    return this.level.goals.map((goal): GoalStatus => {
      if (goal.type === 'placeAll') {
        const conflicts = this.conflicts;
        return {
          type: goal.type,
          title: 'Все брони размещены',
          detail: conflicts === 0 ? 'Готово' : `Пересечений: ${conflicts}`,
          done: conflicts === 0,
        };
      }
      return {
        type: goal.type,
        title: 'VIP в своём номере',
        detail: vip ? `${vip.guest} · номер ${vip.room}` : `Целевой номер ${goal.room}`,
        done: vip?.room === goal.room,
      };
    });
  }

  vipRoom(): string | null {
    return this.currentBookings.find((booking) => booking.vip)?.room ?? null;
  }
}
