import { describe, expect, it } from 'vitest';
import level01 from '../public/levels/level-01.json';
import level02 from '../public/levels/level-02.json';
import level03 from '../public/levels/level-03.json';
import level04 from '../public/levels/level-04.json';
import level05 from '../public/levels/level-05.json';
import level06 from '../public/levels/level-06.json';
import level07 from '../public/levels/level-07.json';
import level08 from '../public/levels/level-08.json';
import level09 from '../public/levels/level-09.json';
import level10 from '../public/levels/level-10.json';
import level11 from '../public/levels/level-11.json';
import level12 from '../public/levels/level-12.json';
import index from '../public/levels/index.json';
import { parseLevel } from '../src/game/level/parseLevel';
import type { Level } from '../src/game/level/types';
import { PuzzleState } from '../src/game/puzzle/PuzzleState';
import { referencePlans, type ReferenceStep } from '../tools/reference-plans';

const rawLevels: unknown[] = [
  level01, level02, level03, level04, level05, level06,
  level07, level08, level09, level10, level11, level12,
];

const levels: Level[] = rawLevels.map((raw) => parseLevel(raw));

function applyStep(state: PuzzleState, step: ReferenceStep) {
  if (step.kind === 'move') return state.move(step.booking, step.room);
  if (step.kind === 'split') return state.split(step.booking, step.night, step.room);
  if (step.kind === 'merge') return state.merge(step.first, step.second);
  return state.prepay(step.booking);
}

describe('манифест уровней', () => {
  it('index.json содержит 12 записей l01…l12 с номером, названием и правилом', () => {
    expect(index.levels).toHaveLength(12);
    index.levels.forEach((entry, position) => {
      expect(entry.id).toBe(`l${String(position + 1).padStart(2, '0')}`);
      expect(entry.number).toBe(position + 1);
      expect(entry.title.trim().length).toBeGreaterThan(0);
      expect(entry.subtitle.trim().length).toBeGreaterThan(0);
      expect(entry.rule.trim().length).toBeGreaterThan(0);
    });
  });

  it('id, номер и название каждого JSON совпадают с манифестом', () => {
    levels.forEach((level, position) => {
      const entry = index.levels[position];
      expect(entry).toBeDefined();
      expect(level.id).toBe(entry?.id);
      expect(level.number).toBe(entry?.number);
      expect(level.title).toBe(entry?.title);
      expect(level.subtitle).toBe(entry?.subtitle);
      expect(level.subtitle.trim().length).toBeGreaterThan(0);
      expect(level.nights).toBe(14);
      expect(level.rooms).toHaveLength(8);
      expect(level.bookings.length).toBeGreaterThanOrEqual(11);
    });
  });
});

describe('все 12 уровней загружаются и проходят валидатор', () => {
  it('parseLevel принимает каждый уровень из public/levels', () => {
    expect(levels).toHaveLength(12);
    for (const level of levels) {
      expect(level.categories.length).toBeGreaterThan(0);
      expect(level.actions.total).toBeGreaterThan(0);
      // Валидатор уже отработал в parseLevel; повторный вызов проверяет идемпотентность.
      expect(() => parseLevel(level)).not.toThrow();
    }
  });

  it('кривая обучения: 1–3 переносы, 4–6 кровати, 7–9 апсейл и сплит, 10–12 предоплаты и группы', () => {
    const byNumber = (min: number, max: number) => levels.filter((level) => level.number >= min && level.number <= max);

    for (const level of byNumber(1, 3)) {
      expect(level.bookings.some((booking) => booking.bed !== 'any'), `${level.id}: кровати ещё не введены`).toBe(false);
      expect(level.bookings.some((booking) => booking.splitGroup !== null), `${level.id}: сплит ещё не введён`).toBe(false);
      expect(level.actions.prepayment, `${level.id}: предоплаты ещё не введены`).toBe(0);
    }
    for (const level of byNumber(4, 6)) {
      expect(level.bookings.some((booking) => booking.bed !== 'any'), `${level.id}: нужна кровать под запрос`).toBe(true);
    }

    const middle = byNumber(7, 9);
    const middlePlans = middle.flatMap((level) => referencePlans[level.id] ?? []);
    expect(middle.some((level) => level.bookings.some((booking) => booking.room !== '' && booking.category !== level.rooms.find((room) => room.id === booking.room)?.category))).toBe(true);
    expect(middlePlans.some((step) => step.kind === 'split'), 'в 7–9 нужен сплит').toBe(true);

    for (const level of byNumber(10, 12)) {
      expect(level.bookings.some((booking) => booking.cancelAtAction !== null), `${level.id}: нужен риск отмены`).toBe(true);
      expect(level.actions.prepayment, `${level.id}: нужен пул предоплат`).toBeGreaterThan(0);
      expect((referencePlans[level.id] ?? []).some((step) => step.kind === 'prepay'), `${level.id}: эталон с предоплатой`).toBe(true);
    }
  });
});

describe('эталонные решения сходятся с целями и звёздами', () => {
  for (const level of levels) {
    it(`${level.id} «${level.title}» решается за ${level.actions.total} действий, 3 звезды`, () => {
      const plan = referencePlans[level.id];
      expect(plan, `нет эталонного решения для ${level.id}`).toBeDefined();
      expect(plan?.length ?? 0).toBeGreaterThan(0);

      const state = new PuzzleState(level);
      expect(state.conflicts, `${level.id}: уровень должен начинаться с конфликтов`).toBeGreaterThan(0);

      for (const step of plan ?? []) {
        const result = applyStep(state, step);
        expect(result.ok, `${level.id}: ход ${JSON.stringify(step)} — ${result.reason ?? ''}`).toBe(true);
      }

      const rating = state.rating;
      expect(state.conflicts, `${level.id}: после плана не должно остаться пересечений`).toBe(0);
      expect(rating.completed, `${level.id}: план не выполняет цели`).toBe(true);
      expect(rating.revenue, `${level.id}: выручка эталона`).toBe(level.targets.revenue);
      expect(rating.loyalty, `${level.id}: лояльность эталона`).toBe(level.targets.loyaltyMin);
      expect(rating.stars, `${level.id}: звёзды`).toBe(3);
      expect(rating.relocations).toBe(0);
      expect(state.usedActions).toBeLessThanOrEqual(level.actions.total);
    });
  }
});
