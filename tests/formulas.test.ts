import { describe, expect, it } from 'vitest';
import { PuzzleState } from '../src/game/puzzle/PuzzleState';
import type { Level } from '../src/game/level/types';

type TestBooking = Level['bookings'][number];
type LevelOverrides = Partial<Pick<Level, 'rooms' | 'bookings' | 'targets' | 'actions' | 'goals'>>;

function makeBooking(id: string, overrides: Partial<TestBooking> = {}): TestBooking {
  return {
    id,
    guest: `Гость ${id}`,
    room: '101',
    from: 1,
    to: 4,
    category: 'standard',
    status: 'paid',
    paidUntil: 4,
    group: null,
    vip: false,
    bed: 'double',
    cancelAtAction: null,
    splitGroup: null,
    prepaid: false,
    ...overrides,
  };
}

function makeLevel(overrides: LevelOverrides = {}): Level {
  return {
    id: 'formula-test',
    number: 0,
    title: 'Тест формул',
    subtitle: 'Детерминированная фикстура без JSON',
    nights: 14,
    startDate: '2026-06-21',
    categories: [
      { id: 'standard', title: 'Стандарт', rate: 4500 },
      { id: 'comfort', title: 'Комфорт', rate: 6200 },
      { id: 'suite', title: 'Люкс', rate: 9400 },
    ],
    rooms: [
      { id: '101', category: 'standard', bed: 'double' },
      { id: '201', category: 'comfort', bed: 'double' },
      { id: '301', category: 'suite', bed: 'double' },
    ],
    bookings: [],
    targets: { revenue: 0, loyaltyMin: 100 },
    actions: { total: 10, prepayment: 1 },
    goals: [{ type: 'placeAll' }],
    ...overrides,
  };
}

function standardRooms(...ids: string[]): Level['rooms'] {
  return ids.map((id) => ({ id, category: 'standard', bed: 'double' }));
}

describe('выручка', () => {
  it('начисляет полный тариф за 3 ночи в номере своей категории', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('standard')],
    }));

    expect(state.revenue).toBe(3 * 4500);
  });

  it('считает апсейл standard → suite по формуле и допускает отрицательную выручку', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('upsell')],
    }));

    expect(state.move('upsell', '301')).toEqual({ ok: true });
    expect(state.revenue).toBe(3 * (4500 - Math.abs(4500 - 9400)));
    expect(state.revenue).toBe(-1200);
  });

  it('считает даунгрейд suite → standard по фактическому тарифу номера', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('downgrade', { room: '301', category: 'suite' })],
    }));

    expect(state.move('downgrade', '101')).toEqual({ ok: true });
    expect(state.revenue).toBe(3 * (9400 - Math.abs(9400 - 4500)));
    expect(state.revenue).toBe(3 * 4500);
  });

  it('суммирует брони с разным числом ночей', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [
        makeBooking('standard', { from: 1, to: 4 }),
        makeBooking('comfort', { room: '201', category: 'comfort', from: 2, to: 6 }),
        makeBooking('suite', { room: '301', category: 'suite', from: 4, to: 6 }),
      ],
    }));

    expect(state.revenue).toBe(3 * 4500 + 4 * 6200 + 2 * 9400);
  });
});

describe('лояльность', () => {
  it('равна 100 без штрафов', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('base')],
    }));

    expect(state.loyalty).toBe(100);
  });

  it('не штрафует за апсейл', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('upsell')],
    }));

    expect(state.move('upsell', '301')).toEqual({ ok: true });
    expect(state.loyalty).toBe(100);
  });

  it('снимает по 5 за каждую бронь в номере ниже её категории', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [
        makeBooking('suite', { room: '301', category: 'suite', from: 1, to: 3 }),
        makeBooking('comfort', { room: '201', category: 'comfort', from: 3, to: 5 }),
      ],
    }));

    expect(state.move('suite', '101')).toEqual({ ok: true });
    expect(state.move('comfort', '101')).toEqual({ ok: true });
    expect(state.loyalty).toBe(90);
  });

  it('снимает 10 один раз на splitGroup и запрещает повторный сплит части', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('split', { from: 1, to: 5 })],
    }));

    expect(state.split('split', 3, '201')).toEqual({ ok: true });
    expect(state.bookings).toHaveLength(2);
    expect(new Set(state.bookings.map((booking) => booking.splitGroup)).size).toBe(1);
    expect(state.loyalty).toBe(90);

    expect(state.split('split', 2, '301')).toEqual({
      ok: false,
      reason: 'Бронь уже разделена — сначала склейте части',
    });
    expect(state.split('split#2', 4, '301')).toEqual({
      ok: false,
      reason: 'Бронь уже разделена — сначала склейте части',
    });
    expect(state.loyalty).toBe(90);
  });

  it('снимает 5 за предоплату', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('prepaid', { status: 'unpaid', paidUntil: null })],
    }));

    expect(state.prepay('prepaid')).toEqual({ ok: true });
    expect(state.loyalty).toBe(95);
  });

  it('снимает 20 за отмену', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [
        makeBooking('risk', { status: 'unpaid', paidUntil: null, cancelAtAction: 1 }),
        makeBooking('move', { room: '201', from: 1, to: 2 }),
      ],
    }));

    expect(state.move('move', '301')).toEqual({ ok: true });
    expect(state.cancelled.map((booking) => booking.id)).toEqual(['risk']);
    expect(state.loyalty).toBe(80);
  });

  it('ограничивает лояльность диапазоном 0..100', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [
        makeBooking('risk-1', { status: 'unpaid', paidUntil: null, cancelAtAction: 1, from: 1, to: 2 }),
        makeBooking('risk-2', { status: 'unpaid', paidUntil: null, cancelAtAction: 1, from: 2, to: 3 }),
        makeBooking('risk-3', { status: 'unpaid', paidUntil: null, cancelAtAction: 1, from: 3, to: 4 }),
        makeBooking('risk-4', { status: 'unpaid', paidUntil: null, cancelAtAction: 1, from: 4, to: 5 }),
        makeBooking('risk-5', { status: 'unpaid', paidUntil: null, cancelAtAction: 1, from: 5, to: 6 }),
        makeBooking('risk-6', { status: 'unpaid', paidUntil: null, cancelAtAction: 1, from: 6, to: 7 }),
        makeBooking('move', { room: '201', from: 1, to: 2 }),
      ],
    }));

    expect(state.loyalty).toBe(100);
    expect(state.loyalty).toBeLessThanOrEqual(100);

    expect(state.move('move', '301')).toEqual({ ok: true });
    expect(state.cancelled).toHaveLength(6);
    expect(state.loyalty).toBe(0);
    expect(state.loyalty).toBeGreaterThanOrEqual(0);
  });
});

describe('детерминированная отмена', () => {
  it('отменяет unpaid на действии cancelAtAction и исключает её выручку', () => {
    const state = new PuzzleState(makeLevel({
      rooms: standardRooms('101', '102', '103', '104'),
      bookings: [
        makeBooking('risk', { status: 'unpaid', paidUntil: null, cancelAtAction: 2 }),
        makeBooking('first', { room: '102', from: 1, to: 2 }),
        makeBooking('second', { room: '103', from: 1, to: 2 }),
      ],
      actions: { total: 3, prepayment: 0 },
    }));
    const revenueWithRisk = state.revenue;

    expect(state.move('first', '104')).toEqual({ ok: true });
    expect(state.bookings.some((booking) => booking.id === 'risk')).toBe(true);
    expect(state.cancelled).toHaveLength(0);
    expect(state.revenue).toBe(revenueWithRisk);

    expect(state.move('second', '102')).toEqual({ ok: true });
    expect(state.bookings.some((booking) => booking.id === 'risk')).toBe(false);
    expect(state.cancelled).toEqual([
      expect.objectContaining({ id: 'risk', atAction: 2 }),
    ]);
    expect(state.revenue).toBe(revenueWithRisk - 3 * 4500);
    expect(state.revenue).toBe(2 * 4500);
    expect(state.loyalty).toBe(80);
  });

  it('предоплата до порога снимает риск и расходует одну предоплату', () => {
    const state = new PuzzleState(makeLevel({
      rooms: standardRooms('101', '102', '103'),
      bookings: [
        makeBooking('risk', { status: 'unpaid', paidUntil: null, cancelAtAction: 2 }),
        makeBooking('move', { room: '102', from: 1, to: 2 }),
      ],
      actions: { total: 3, prepayment: 2 },
    }));

    expect(state.prepaymentsLeft).toBe(2);
    expect(state.prepay('risk')).toEqual({ ok: true });
    expect(state.prepaymentsLeft).toBe(1);
    expect(state.cancelled).toHaveLength(0);

    expect(state.move('move', '103')).toEqual({ ok: true });
    expect(state.bookings.some((booking) => booking.id === 'risk')).toBe(true);
    expect(state.cancelled).toHaveLength(0);
    expect(state.prepaymentsLeft).toBe(1);
    expect(state.loyalty).toBe(95);
  });

  it('undo после отмены возвращает бронь, выручку и нулевой счётчик отмен', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [
        makeBooking('risk', { status: 'unpaid', paidUntil: null, cancelAtAction: 1 }),
        makeBooking('move', { room: '201', from: 1, to: 2 }),
      ],
    }));
    const revenueBefore = state.revenue;

    expect(state.move('move', '301')).toEqual({ ok: true });
    expect(state.cancelled).toHaveLength(1);
    expect(state.rating.cancelled).toBe(1);

    expect(state.undo()).toBe(true);
    expect(state.bookings.some((booking) => booking.id === 'risk')).toBe(true);
    expect(state.cancelled).toHaveLength(0);
    expect(state.rating.cancelled).toBe(0);
    expect(state.revenue).toBe(revenueBefore);
    expect(state.loyalty).toBe(100);
  });

  it('зависит от числа действий, а не от порядка ходов', () => {
    const level = makeLevel({
      rooms: standardRooms('101', '102', '103', '104', '105'),
      bookings: [
        makeBooking('risk', { status: 'unpaid', paidUntil: null, cancelAtAction: 2 }),
        makeBooking('first', { room: '102', from: 1, to: 2 }),
        makeBooking('second', { room: '103', from: 1, to: 2 }),
      ],
      actions: { total: 2, prepayment: 0 },
    });
    const firstOrder = new PuzzleState(level);
    const secondOrder = new PuzzleState(level);

    expect(firstOrder.move('first', '104')).toEqual({ ok: true });
    expect(firstOrder.move('second', '105')).toEqual({ ok: true });
    expect(secondOrder.move('second', '105')).toEqual({ ok: true });
    expect(secondOrder.move('first', '104')).toEqual({ ok: true });

    expect(firstOrder.cancelled).toEqual([
      expect.objectContaining({ id: 'risk', atAction: 2 }),
    ]);
    expect(secondOrder.cancelled).toEqual(firstOrder.cancelled);
    expect(secondOrder.bookings).toEqual(firstOrder.bookings);
    expect(secondOrder.revenue).toBe(firstOrder.revenue);
    expect(secondOrder.loyalty).toBe(firstOrder.loyalty);
  });
});

describe('предоплата', () => {
  it('нельзя взять у уже оплаченной брони', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('paid')],
      actions: { total: 2, prepayment: 1 },
    }));

    expect(state.prepay('paid')).toEqual({ ok: false, reason: 'Бронь уже оплачена' });
    expect(state.prepaymentsLeft).toBe(1);
    expect(state.actionsLeft).toBe(2);
  });

  it('нельзя взять дважды, а после взятия prepaymentsLeft равен 0 при пуле 1', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('unpaid', { status: 'unpaid', paidUntil: null })],
      actions: { total: 3, prepayment: 1 },
    }));

    expect(state.prepay('unpaid')).toEqual({ ok: true });
    expect(state.prepaymentsLeft).toBe(0);
    expect(state.bookings[0]?.prepaid).toBe(true);

    expect(state.prepay('unpaid')).toEqual({ ok: false, reason: 'Предоплата уже взята' });
    expect(state.prepaymentsLeft).toBe(0);
    expect(state.actionsLeft).toBe(2);
  });

  it('при actions.prepayment = 0 пул исчерпан до первого взятия', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('unpaid', { status: 'unpaid', paidUntil: null })],
      actions: { total: 2, prepayment: 0 },
    }));

    expect(state.prepaymentsLeft).toBe(0);
    expect(state.prepay('unpaid')).toEqual({ ok: false, reason: 'Пул предоплат исчерпан' });
    expect(state.bookings[0]?.prepaid).toBe(false);
    expect(state.actionsLeft).toBe(2);
  });
});

describe('звёзды и цели', () => {
  it('даёт минимум 1 звезду за пройденный уровень без бонусных звёзд', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('downgrade', { category: 'suite' })],
      targets: { revenue: 3 * 4500 + 1, loyaltyMin: 100 },
      goals: [{ type: 'placeAll' }],
    }));

    expect(state.goals().every((goal) => goal.done)).toBe(true);
    expect(state.rating).toMatchObject({
      completed: true,
      stars: 1,
      starRevenue: false,
      starLoyalty: false,
      relocations: 0,
    });
  });

  it('не даёт звезду за выручку ниже цели', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('revenue')],
      targets: { revenue: 3 * 4500 + 1, loyaltyMin: 100 },
      goals: [{ type: 'placeAll' }],
    }));

    expect(state.rating).toMatchObject({
      completed: true,
      stars: 2,
      starRevenue: false,
      starLoyalty: true,
      relocations: 0,
    });
  });

  it('не даёт звезду за лояльность ниже loyaltyMin', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('downgrade', { category: 'suite' })],
      targets: { revenue: 3 * 4500, loyaltyMin: 100 },
      goals: [{ type: 'placeAll' }],
    }));

    expect(state.loyalty).toBe(95);
    expect(state.rating).toMatchObject({
      completed: true,
      stars: 2,
      starRevenue: true,
      starLoyalty: false,
      relocations: 0,
    });
  });

  it('даёт 3 звезды, когда цели, выручка и лояльность выполнены', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('perfect')],
      targets: { revenue: 3 * 4500, loyaltyMin: 100 },
      goals: [{ type: 'placeAll' }, { type: 'revenueTarget' }],
    }));

    expect(state.goals().every((goal) => goal.done)).toBe(true);
    expect(state.rating).toMatchObject({
      completed: true,
      stars: 3,
      revenue: 3 * 4500,
      loyalty: 100,
      starRevenue: true,
      starLoyalty: true,
      relocations: 0,
    });
  });
});

describe('лимит действий', () => {
  it('возвращает ok: false с причиной при исчерпанных действиях', () => {
    const state = new PuzzleState(makeLevel({
      bookings: [makeBooking('move')],
      actions: { total: 1, prepayment: 0 },
    }));

    expect(state.actionsLeft).toBe(1);
    expect(state.move('move', '201')).toEqual({ ok: true });
    expect(state.actionsLeft).toBe(0);

    expect(state.move('move', '301')).toEqual({ ok: false, reason: 'Действия закончились' });
    expect(state.bookings[0]?.room).toBe('201');
    expect(state.actionsLeft).toBe(0);
  });
});
