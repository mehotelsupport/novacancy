import { BOOKING_STATUS_COLOR } from '../brand';
import type { BookingStatus } from '../brand';
import { BED_TITLES, bedFits } from './beds';
import type {
  BedRequest,
  BedType,
  Category,
  Level,
  LevelBooking,
  LevelGoal,
  Room,
} from './types';

type UnknownRecord = Record<string, unknown>;

const BEDS: readonly BedType[] = ['double', 'twin', 'transformer'];
const BED_REQUESTS: readonly BedRequest[] = ['any', 'double', 'twin'];

function fail(message: string): never {
  throw new Error(message);
}

function objectAt(value: unknown, path: string): UnknownRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(`${path} — ожидается объект`);
  }
  return value as UnknownRecord;
}

function arrayAt(value: unknown, path: string, nonEmpty = false): unknown[] {
  if (!Array.isArray(value)) {
    fail(`${path} — ожидается массив`);
  }
  if (nonEmpty && value.length === 0) {
    fail(`${path} — массив не должен быть пустым`);
  }
  return value;
}

function stringAt(value: unknown, path: string, nonEmpty = true): string {
  if (typeof value !== 'string' || (nonEmpty && value.trim().length === 0)) {
    fail(`${path} — ожидается ${nonEmpty ? 'непустая строка' : 'строка'}`);
  }
  return value;
}

function numberAt(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`${path} — ожидается конечное число`);
  }
  return value;
}

function integerAt(value: unknown, path: string): number {
  const number = numberAt(value, path);
  if (!Number.isInteger(number)) {
    fail(`${path} — ожидается целое число`);
  }
  return number;
}

function booleanAt(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') {
    fail(`${path} — ожидается boolean`);
  }
  return value;
}

function parseStartDate(value: unknown): string {
  const date = stringAt(value, 'startDate');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    fail('startDate — ожидается дата в формате YYYY-MM-DD');
  }
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    fail('startDate — некорректная календарная дата');
  }
  return date;
}

function parseCategories(value: unknown): Category[] {
  const ids = new Set<string>();
  return arrayAt(value, 'categories', true).map((item, index) => {
    const path = `categories[${index}]`;
    const raw = objectAt(item, path);
    const id = stringAt(raw.id, `${path}.id`);
    if (ids.has(id)) {
      fail(`${path}.id — повторяющийся id «${id}»`);
    }
    ids.add(id);
    const rate = numberAt(raw.rate, `${path}.rate`);
    if (rate <= 0) {
      fail(`${path}.rate — тариф должен быть больше 0`);
    }
    return { id, title: stringAt(raw.title, `${path}.title`), rate };
  });
}

function parseRooms(value: unknown, categoryIds: ReadonlySet<string>): Room[] {
  const ids = new Set<string>();
  return arrayAt(value, 'rooms', true).map((item, index) => {
    const path = `rooms[${index}]`;
    const raw = objectAt(item, path);
    const id = stringAt(raw.id, `${path}.id`);
    if (ids.has(id)) {
      fail(`${path}.id — повторяющийся id «${id}»`);
    }
    ids.add(id);
    const category = stringAt(raw.category, `${path}.category`);
    if (!categoryIds.has(category)) {
      fail(`${path}.category — неизвестная категория «${category}»`);
    }
    const bed = stringAt(raw.bed, `${path}.bed`);
    if (!BEDS.includes(bed as BedType)) {
      fail(`${path}.bed — ожидается double, twin или transformer`);
    }
    return { id, category, bed: bed as BedType };
  });
}

function parseBookings(
  value: unknown,
  nights: number,
  roomsById: ReadonlyMap<string, Room>,
  categoryIds: ReadonlySet<string>,
): LevelBooking[] {
  const ids = new Set<string>();
  const bookings = arrayAt(value, 'bookings', true).map((item, index): LevelBooking => {
    const path = `bookings[${index}]`;
    const raw = objectAt(item, path);
    const id = stringAt(raw.id, `${path}.id`);
    if (ids.has(id)) {
      fail(`${path}.id — повторяющийся id «${id}»`);
    }
    ids.add(id);

    const room = stringAt(raw.room, `${path}.room`);
    const roomData = roomsById.get(room);
    if (!roomData) {
      fail(`${path}.room — неизвестный номер «${room}»`);
    }
    const category = stringAt(raw.category, `${path}.category`);
    if (!categoryIds.has(category)) {
      fail(`${path}.category — неизвестная категория «${category}»`);
    }

    const from = integerAt(raw.from, `${path}.from`);
    const to = integerAt(raw.to, `${path}.to`);
    if (from < 1 || from >= to || to > nights + 1) {
      fail(`${path} — требуется 1 <= from < to <= ${nights + 1}`);
    }

    const status = stringAt(raw.status, `${path}.status`);
    if (!Object.prototype.hasOwnProperty.call(BOOKING_STATUS_COLOR, status)) {
      fail(`${path}.status — неизвестный статус «${status}»`);
    }

    let paidUntil: number | null = null;
    if (raw.paidUntil !== null && raw.paidUntil !== undefined) {
      paidUntil = integerAt(raw.paidUntil, `${path}.paidUntil`);
      if (paidUntil < from || paidUntil > to) {
        fail(`${path}.paidUntil — требуется null или целое от from до to`);
      }
    }

    let bed: BedRequest = 'any';
    if (raw.bed !== undefined && raw.bed !== null) {
      const rawBed = stringAt(raw.bed, `${path}.bed`);
      if (!BED_REQUESTS.includes(rawBed as BedRequest)) {
        fail(`${path}.bed — ожидается any, double или twin`);
      }
      bed = rawBed as BedRequest;
    }
    if (!bedFits(roomData.bed, bed)) {
      fail(
        `${path}.bed — стартовый номер ${room} не подходит: «${BED_TITLES[roomData.bed]}» `
          + `при запросе «${bed}». Несовместимость кровати на старте недопустима`,
      );
    }

    let cancelAtAction: number | null = null;
    if (raw.cancelAtAction !== null && raw.cancelAtAction !== undefined) {
      cancelAtAction = integerAt(raw.cancelAtAction, `${path}.cancelAtAction`);
      if (cancelAtAction < 1) {
        fail(`${path}.cancelAtAction — требуется целое не меньше 1`);
      }
      if (status !== 'unpaid' && status !== 'overdue') {
        fail(`${path}.cancelAtAction — риск отмены бывает только у unpaid/overdue`);
      }
    }

    let splitGroup: string | null = null;
    if (raw.splitGroup !== null && raw.splitGroup !== undefined) {
      splitGroup = stringAt(raw.splitGroup, `${path}.splitGroup`);
    }

    if (raw.group !== null && raw.group !== undefined && typeof raw.group !== 'string') {
      fail(`${path}.group — ожидается null или строка`);
    }

    return {
      id,
      guest: stringAt(raw.guest, `${path}.guest`),
      room,
      from,
      to,
      category,
      status: status as BookingStatus,
      paidUntil,
      group: (raw.group as string | null | undefined) ?? null,
      vip: booleanAt(raw.vip, `${path}.vip`),
      bed,
      cancelAtAction,
      splitGroup,
      prepaid: raw.prepaid === undefined ? false : booleanAt(raw.prepaid, `${path}.prepaid`),
    };
  });

  for (let first = 0; first < bookings.length; first += 1) {
    const a = bookings[first];
    if (!a || a.status !== 'checkedIn') continue;
    for (let second = first + 1; second < bookings.length; second += 1) {
      const b = bookings[second];
      if (!b || b.status !== 'checkedIn' || a.room !== b.room) continue;
      if (a.from < b.to && b.from < a.to) {
        fail(`номер ${a.room}: заехавшие брони ${a.id} и ${b.id} пересекаются по ночам`);
      }
    }
  }

  const splitParts = new Map<string, LevelBooking[]>();
  for (const booking of bookings) {
    if (!booking.splitGroup) continue;
    const parts = splitParts.get(booking.splitGroup) ?? [];
    parts.push(booking);
    splitParts.set(booking.splitGroup, parts);
  }
  for (const [group, parts] of splitParts) {
    if (parts.length !== 2) {
      fail(`splitGroup «${group}» — ожидаются ровно две части, найдено ${parts.length}`);
    }
    const [first, second] = parts;
    if (!first || !second) continue;
    if (first.guest !== second.guest) {
      fail(`splitGroup «${group}» — части принадлежат разным гостям`);
    }
    const earlier = first.from <= second.from ? first : second;
    const later = earlier === first ? second : first;
    if (earlier.to !== later.from) {
      fail(`splitGroup «${group}» — части должны идти подряд (выезд = заезд)`);
    }
  }

  return bookings;
}

function parseGoals(
  value: unknown,
  roomsById: ReadonlyMap<string, Room>,
  bookings: readonly LevelBooking[],
): LevelGoal[] {
  const bookingIds = new Set(bookings.map((booking) => booking.id));
  return arrayAt(value, 'goals').map((item, index): LevelGoal => {
    const path = `goals[${index}]`;
    const raw = objectAt(item, path);
    const type = stringAt(raw.type, `${path}.type`);
    if (type === 'placeAll' || type === 'revenueTarget') {
      return { type };
    }
    if (type === 'vipStaysInRoom') {
      const room = stringAt(raw.room, `${path}.room`);
      if (!roomsById.has(room)) {
        fail(`${path}.room — неизвестный номер «${room}»`);
      }
      return { type, room };
    }
    if (type === 'groupInOneRoom') {
      const group = stringAt(raw.group, `${path}.group`);
      if (!bookings.some((booking) => booking.group === group)) {
        fail(`${path}.group — нет броней с группой «${group}»`);
      }
      return { type, group };
    }
    if (type === 'mergeGuest') {
      const guest = stringAt(raw.guest, `${path}.guest`);
      if (bookings.filter((booking) => booking.guest === guest).length < 2) {
        fail(`${path}.guest — для mergeGuest нужно минимум две брони гостя «${guest}»`);
      }
      return { type, guest };
    }
    if (type === 'keepBooking') {
      const booking = stringAt(raw.booking, `${path}.booking`);
      if (!bookingIds.has(booking)) {
        fail(`${path}.booking — неизвестная бронь «${booking}»`);
      }
      return { type, booking };
    }
    return fail(`${path}.type — неподдерживаемая цель «${type}»`);
  });
}

/** Проверяет внешний JSON и возвращает независимую типизированную модель уровня. */
export function parseLevel(raw: unknown, source = 'JSON уровня'): Level {
  try {
    return parseLevelUnsafe(raw);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'неизвестная ошибка';
    throw new Error(`${source}: ${message}`);
  }
}

function parseLevelUnsafe(raw: unknown): Level {
  const root = objectAt(raw, 'корень');
  const id = stringAt(root.id, 'id');
  const number = root.number === undefined ? 1 : integerAt(root.number, 'number');
  // 0 — ежедневный пазл вне лестницы уровней; обычные уровни начинаются с 1.
  if (number < 0) {
    fail('number — требуется целое не меньше 0');
  }
  const title = stringAt(root.title, 'title');
  const subtitle = root.subtitle === undefined ? '' : stringAt(root.subtitle, 'subtitle', false);
  const nights = integerAt(root.nights, 'nights');
  if (nights < 1 || nights > 31) {
    fail('nights — требуется целое от 1 до 31');
  }
  const startDate = parseStartDate(root.startDate);
  const categories = parseCategories(root.categories);
  const categoryIds = new Set(categories.map((category) => category.id));
  const rooms = parseRooms(root.rooms, categoryIds);
  const roomsById = new Map(rooms.map((room) => [room.id, room]));
  const bookings = parseBookings(root.bookings, nights, roomsById, categoryIds);
  const goals = parseGoals(root.goals, roomsById, bookings);

  if (goals.some((goal) => goal.type === 'vipStaysInRoom') && !bookings.some((booking) => booking.vip)) {
    fail('goals — для vipStaysInRoom нужна хотя бы одна VIP-бронь');
  }

  const actions = objectAt(root.actions, 'actions');
  const total = integerAt(actions.total, 'actions.total');
  if (total < 1) {
    fail('actions.total — требуется целое не меньше 1');
  }
  const prepayment = integerAt(actions.prepayment, 'actions.prepayment');
  if (prepayment < 0) {
    fail('actions.prepayment — требуется целое не меньше 0');
  }

  const targets = objectAt(root.targets, 'targets');
  const revenue = numberAt(targets.revenue, 'targets.revenue');
  const loyaltyMin = numberAt(targets.loyaltyMin, 'targets.loyaltyMin');
  if (revenue < 0) {
    fail('targets.revenue — значение не должно быть отрицательным');
  }
  if (loyaltyMin < 0 || loyaltyMin > 100) {
    fail('targets.loyaltyMin — требуется от 0 до 100');
  }

  return {
    id,
    number,
    title,
    subtitle,
    nights,
    startDate,
    categories,
    rooms,
    bookings,
    actions: { total, prepayment },
    goals,
    targets: { revenue, loyaltyMin },
  };
}
