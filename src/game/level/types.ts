import type { BookingStatus } from '../brand';

/** Тип кровати в номере. `transformer` подходит под любой запрос. */
export type BedType = 'double' | 'twin' | 'transformer';

/** Запрос гостя по кровати. `any` — без предпочтения. */
export type BedRequest = 'any' | 'double' | 'twin';

export interface Category {
  id: string;
  title: string;
  rate: number;
}

export interface Room {
  id: string;
  category: string;
  bed: BedType;
}

export type LevelGoal =
  | { type: 'placeAll' }
  | { type: 'vipStaysInRoom'; room: string }
  | { type: 'revenueTarget' }
  | { type: 'groupInOneRoom'; group: string }
  | { type: 'keepBooking'; booking: string }
  | { type: 'mergeGuest'; guest: string };

export interface LevelBooking {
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
  /** Запрос гостя по кровати; по умолчанию `any`. */
  bed: BedRequest;
  /** Через сколько действий уровня просроченная бронь отменится (null — риска нет). */
  cancelAtAction: number | null;
  /** Части одной брони, разделённой сплитом, делят этот id. */
  splitGroup: string | null;
  /** Предоплата взята — риска отмены больше нет. */
  prepaid: boolean;
}

export interface Level {
  id: string;
  number: number;
  title: string;
  subtitle: string;
  nights: number;
  startDate: string;
  categories: Category[];
  rooms: Room[];
  bookings: LevelBooking[];
  actions: { total: number; prepayment: number };
  goals: LevelGoal[];
  targets: { revenue: number; loyaltyMin: number };
}

/** Запись манифеста `public/levels/index.json` — для экрана выбора уровня. */
export interface LevelIndexEntry {
  id: string;
  number: number;
  title: string;
  subtitle: string;
  rule: string;
}

export interface LevelIndex {
  levels: LevelIndexEntry[];
}
