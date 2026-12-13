import { describe, expect, it } from 'vitest';
import { generateDailyPuzzle, isDateKey, todayKey, type DailyStep } from '../src/game/daily';
import { parseLevel } from '../src/game/level/parseLevel';
import { PuzzleState } from '../src/game/puzzle/PuzzleState';

function applyStep(state: PuzzleState, step: DailyStep) {
  return step.kind === 'move' ? state.move(step.booking, step.room) : state.prepay(step.booking);
}

function dateKeys(count: number): string[] {
  const start = Date.UTC(2026, 0, 1);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start + index * 86_400_000);
    return date.toISOString().slice(0, 10);
  });
}

describe('ежедневный пазл: детерминированная генерация от даты', () => {
  it('один и тот же день даёт одинаковый уровень и решение', () => {
    for (const key of ['2026-01-01', '2026-06-14', '2026-12-31']) {
      const first = generateDailyPuzzle(key);
      const second = generateDailyPuzzle(key);
      expect(second.level).toEqual(first.level);
      expect(second.solution).toEqual(first.solution);
      expect(second.seed).toBe(first.seed);
    }
  });

  it('разные дни дают разные уровни и seed', () => {
    const first = generateDailyPuzzle('2026-01-01');
    const second = generateDailyPuzzle('2026-01-02');
    expect(second.seed).not.toBe(first.seed);
    expect(second.level.id).not.toBe(first.level.id);
    expect(second.level.bookings).not.toEqual(first.level.bookings);
  });

  it('ключ даты: YYYY-MM-DD, todayKey возвращает календарную дату', () => {
    expect(isDateKey('2026-06-14')).toBe(true);
    expect(isDateKey('14.06.2026')).toBe(false);
    expect(todayKey(new Date(2026, 5, 14))).toBe('2026-06-14');
  });
});

describe('ежедневный пазл: валидность и решаемость', () => {
  const keys = dateKeys(366);

  it('год дней подряд: уровень проходит валидатор и начинается с конфликтов', () => {
    for (const key of keys) {
      const { level } = generateDailyPuzzle(key);
      expect(() => parseLevel(level), key).not.toThrow();
      expect(level.id).toBe(`daily-${key}`);
      expect(level.number).toBe(0);
      expect(level.title).toBe('Пазл дня');
      expect(level.bookings.length).toBeGreaterThanOrEqual(10);
      expect(level.bookings.length).toBeLessThanOrEqual(16);
      expect(new PuzzleState(level).conflicts, key).toBeGreaterThan(0);
    }
  });

  it('решение сходится с целями, 3 звезды, действия в лимите', () => {
    for (const key of keys) {
      const { level, solution } = generateDailyPuzzle(key);
      const state = new PuzzleState(level);

      expect(solution[0]?.kind, `${key}: предоплата идёт первой`).toBe('prepay');
      for (const step of solution) {
        const result = applyStep(state, step);
        expect(result.ok, `${key}: ход ${JSON.stringify(step)} — ${result.reason ?? ''}`).toBe(true);
      }

      const rating = state.rating;
      expect(state.conflicts, key).toBe(0);
      expect(rating.completed, key).toBe(true);
      expect(rating.revenue, key).toBe(level.targets.revenue);
      expect(rating.loyalty, key).toBe(level.targets.loyaltyMin);
      expect(rating.stars, key).toBe(3);
      expect(state.usedActions).toBeLessThanOrEqual(level.actions.total);
      expect(rating.relocations).toBe(0);
    }
  });

  it('риск отмены есть всегда, пул предоплат это позволяет снять', () => {
    for (const key of keys.slice(0, 12)) {
      const { level, solution } = generateDailyPuzzle(key);
      const risk = level.bookings.filter((booking) => booking.cancelAtAction !== null);
      expect(risk.length, key).toBe(1);
      expect(level.actions.prepayment, key).toBe(1);
      expect(solution.some((step) => step.kind === 'prepay'), key).toBe(true);
      expect(level.goals.some((goal) => goal.type === 'keepBooking'), key).toBe(true);
    }
  });
});
