import type { BookingStatus } from '../brand';

export type BedType = 'double' | 'twin' | 'transformer';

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
  | { type: 'vipStaysInRoom'; room: string };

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
}

export interface Level {
  id: string;
  title: string;
  nights: number;
  startDate: string;
  categories: Category[];
  rooms: Room[];
  bookings: LevelBooking[];
  actions: { total: number; prepayment: number };
  goals: LevelGoal[];
  targets: { revenue: number; loyaltyMin: number };
}
