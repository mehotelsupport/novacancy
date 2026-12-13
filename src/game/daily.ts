import type { BedRequest, BedType, Category, Level, LevelBooking, LevelGoal, Room } from './level/types';

/**
 * Ежедневный пазл Ф3: детерминированная генерация от даты, без бэкенда и без Math.random.
 * Схема: строим эталонное размещение без конфликтов, затем детерминированно «ломаем» его
 * K переносами. Обратные переносы — готовое решение уровня, поэтому пазл всегда решаем.
 * Тот же генератор переиспользуется в Ф6.
 */

export type DailyStep =
  | { kind: 'move'; booking: string; room: string }
  | { kind: 'prepay'; booking: string };

export interface DailyPuzzle {
  dateKey: string;
  seed: number;
  level: Level;
  solution: DailyStep[];
}

const NIGHTS = 14;

const CATEGORIES: Category[] = [
  { id: 'standard', title: 'Стандарт', rate: 4500 },
  { id: 'comfort', title: 'Комфорт', rate: 6200 },
  { id: 'suite', title: 'Люкс', rate: 9400 },
];

const ROOMS: Room[] = [
  { id: '101', category: 'standard', bed: 'double' },
  { id: '102', category: 'standard', bed: 'twin' },
  { id: '103', category: 'standard', bed: 'double' },
  { id: '201', category: 'comfort', bed: 'double' },
  { id: '202', category: 'comfort', bed: 'transformer' },
  { id: '203', category: 'comfort', bed: 'twin' },
  { id: '301', category: 'suite', bed: 'double' },
  { id: '302', category: 'suite', bed: 'transformer' },
];

const GUESTS = [
  'Ким', 'Волков', 'Лисов', 'Мороз', 'Гринёва', 'Тихонов', 'Пахомова', 'Северин',
  'Никитин', 'Ахметова', 'Белова', 'Романов', 'Зайцев', 'Лапина', 'Кравцов', 'Ершов',
  'Наумов', 'Соколова', 'Ветрова', 'Дорохов', 'Лебедев', 'Орлова', 'Смирнов', 'Кузнецова',
];

/** FNV-1a: стабильный seed из строки даты. */
function hashSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(rng() * (index + 1));
    const swap = result[index];
    result[index] = result[other] as T;
    result[other] = swap as T;
  }
  return result;
}

function overlaps(a: { from: number; to: number }, b: { from: number; to: number }): boolean {
  return a.from < b.to && b.from < a.to;
}

function bedFits(roomBed: BedType, request: BedRequest): boolean {
  if (request === 'any') return true;
  if (roomBed === 'transformer') return true;
  return roomBed === request;
}

function dateLabel(dateKey: string): string {
  const [year, month, day] = dateKey.split('-');
  return `${day ?? ''}.${month ?? ''}.${year ?? ''}`;
}

/** Локальная дата браузера в формате YYYY-MM-DD — ключ ежедневного пазла. */
export function todayKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Проверка ключа даты: ровно YYYY-MM-DD без проверки календаря (она не нужна генератору). */
export function isDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

interface BuildResult {
  bookings: LevelBooking[];
  scrambled: string[];
  riskBooking: string | null;
}

function baseBookings(rng: () => number): LevelBooking[] {
  const extraRooms = new Set(shuffled(ROOMS, rng).slice(0, 4).map((room) => room.id));
  const bookings: LevelBooking[] = [];

  for (const room of ROOMS) {
    const blocks = extraRooms.has(room.id) ? 2 : 1;
    let night = 1 + Math.floor(rng() * 2);
    for (let block = 0; block < blocks; block += 1) {
      const length = 2 + Math.floor(rng() * 3);
      const from = night;
      const to = Math.min(from + length, NIGHTS + 1);
      if (to - from < 2) break;

      const bed: BedRequest = room.bed === 'transformer'
        ? rng() < 0.5 ? 'any' : rng() < 0.5 ? 'double' : 'twin'
        : rng() < 0.35 ? room.bed : 'any';

      bookings.push({
        id: `b${String(bookings.length + 1).padStart(2, '0')}`,
        guest: GUESTS[bookings.length % GUESTS.length] ?? 'Гость',
        room: room.id,
        from,
        to,
        category: room.category,
        status: 'paid',
        paidUntil: to,
        group: null,
        vip: false,
        bed,
        cancelAtAction: null,
        splitGroup: null,
        prepaid: false,
      });
      night = to + Math.floor(rng() * 2);
    }
  }

  return bookings;
}

function scramble(bookings: LevelBooking[], rng: () => number): BuildResult {
  const movable = bookings.filter(
    (booking) => booking.status !== 'checkedIn' && booking.cancelAtAction === null,
  );
  let target = 2 + Math.floor(rng() * 3);
  target = Math.min(target, movable.length);

  for (; target >= 1; target -= 1) {
    const sources: LevelBooking[] = [];
    const sourceRooms = new Set<string>();
    const usedTargets = new Set<string>();

    for (const booking of shuffled(movable, rng)) {
      if (sources.length >= target) break;
      if (sourceRooms.has(booking.room)) continue;
      sources.push(booking);
      sourceRooms.add(booking.room);
    }
    if (sources.length < target) continue;

    const moves: Array<{ booking: LevelBooking; room: Room }> = [];
    for (const booking of sources) {
      const candidates = shuffled(ROOMS, rng).filter((room) => {
        if (room.id === booking.room) return false;
        if (sourceRooms.has(room.id)) return false;
        if (usedTargets.has(room.id)) return false;
        if (!bedFits(room.bed, booking.bed)) return false;
        const occupants = bookings.filter((other) => other.room === room.id && other.id !== booking.id);
        return occupants.some((other) => overlaps(booking, other) && other.status !== 'checkedIn');
      });
      const room = candidates[0];
      if (!room) break;
      usedTargets.add(room.id);
      moves.push({ booking, room });
    }
    if (moves.length < target) continue;

    for (const move of moves) move.booking.room = move.room.id;
    return {
      bookings,
      scrambled: moves.map((move) => move.booking.id),
      riskBooking: null,
    };
  }

  // Крайний случай: один перенос в занятый номер. Возможен только на вырожденном конфиге.
  const victim = bookings.find((booking) => booking.status !== 'checkedIn') ?? bookings[0];
  if (!victim) return { bookings, scrambled: [], riskBooking: null };
  const room = ROOMS.find((candidate) =>
    candidate.id !== victim.room
    && bedFits(candidate.bed, victim.bed)
    && bookings.some((other) => other.room === candidate.id && overlaps(victim, other)),
  );
  if (room) victim.room = room.id;
  return { bookings, scrambled: room ? [victim.id] : [], riskBooking: null };
}

export function generateDailyPuzzle(dateKey: string): DailyPuzzle {
  const seed = hashSeed(dateKey);
  const rng = mulberry32(seed);

  const bookings = baseBookings(rng);

  // Один заехавший гость — напоминание о заморозке.
  const frozenCandidate = bookings[Math.floor(rng() * bookings.length)];
  if (frozenCandidate) {
    frozenCandidate.status = 'checkedIn';
  }

  // Один риск отмены: неоплаченная бронь, которую спасает предоплата.
  const riskCandidate = bookings.find(
    (booking) => booking.status !== 'checkedIn' && booking.id !== frozenCandidate?.id,
  );
  if (riskCandidate) {
    riskCandidate.status = 'unpaid';
    riskCandidate.paidUntil = null;
    riskCandidate.cancelAtAction = 3;
  }

  const originRooms = new Map(bookings.map((booking) => [booking.id, booking.room]));
  const { scrambled } = scramble(bookings, rng);
  const riskBooking = riskCandidate?.id ?? null;

  // Эталон: все брони в номерах своих категорий (исходное размещение).
  const revenue = bookings.reduce((total, booking) => {
    const rate = CATEGORIES.find((category) => category.id === booking.category)?.rate ?? 0;
    return total + rate * (booking.to - booking.from);
  }, 0);
  const loyalty = riskBooking ? 95 : 100;

  const goals: LevelGoal[] = [
    { type: 'placeAll' },
    { type: 'revenueTarget' },
  ];
  if (riskBooking) goals.push({ type: 'keepBooking', booking: riskBooking });

  const solution: DailyStep[] = [];
  const prepay = riskBooking ?? bookings.find((booking) => booking.cancelAtAction !== null)?.id ?? null;
  if (prepay) solution.push({ kind: 'prepay', booking: prepay });

  // Обратные переносы: исходные комнаты свободны, цель не пересекается с ними.
  for (const bookingId of [...scrambled].reverse()) {
    const booking = bookings.find((item) => item.id === bookingId);
    const room = originRooms.get(bookingId);
    if (!booking || !room) continue;
    solution.push({ kind: 'move', booking: booking.id, room });
  }

  const level: Level = {
    id: `daily-${dateKey}`,
    number: 0,
    title: 'Пазл дня',
    subtitle: dateLabel(dateKey),
    nights: NIGHTS,
    startDate: dateKey,
    categories: CATEGORIES.map((category) => ({ ...category })),
    rooms: ROOMS.map((room) => ({ ...room })),
    bookings,
    actions: { total: scrambled.length + 2, prepayment: riskBooking ? 1 : 0 },
    goals,
    targets: { revenue, loyaltyMin: loyalty },
  };

  return { dateKey, seed, level, solution };
}
