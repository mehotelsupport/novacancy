/**
 * Палитра бренда. Единственный источник цветов для игры и UI.
 * Значения согласованы с docs/context/sections/brand.md.
 */
export const BRAND = {
  header: '#343446',
  text: '#2D212D',
  bg: '#FFFFFF',
  surface: '#F9F9F9',
  gridSoft: '#F1F1F1',
  gridStrong: '#DBE8E7',
  pink: '#FF6E9C',
  cyan: '#8FE9F5',
  dark: '#1B1B24',
} as const;

/** Цвет бара брони = статус брони, а не декор. */
export const BOOKING_STATUS_COLOR = {
  paid: '#A4D6A7',
  unpaid: '#ECDF6F',
  overdue: '#E06A6A',
  checkedIn: '#BAA2C2',
  checkedOut: '#EEAFBE',
  group: '#80DDE6',
} as const;

export type BookingStatus = keyof typeof BOOKING_STATUS_COLOR;

/** Цвета тёмного игрового UI этапа Ф1. */
export const UI_COLORS = {
  surfaceDark: '#23232E',
  surfaceDarkAlt: '#1F1F29',
  line: '#343446',
  ink: '#F4F4F8',
  inkMuted: '#9A9AAE',
  success: '#8FE9F5',
  danger: '#E06A6A',
  conflict: '#FF6E9C',
  toast: '#2B2B38',
} as const;
