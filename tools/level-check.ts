/**
 * Консольная проверка уровней Ф3: загружает 12 JSON, проигрывает эталонные решения
 * и печатает выручку, лояльность, звёзды. Те же проверки — в `tests/levels.test.ts`.
 */
import { parseLevel } from '../src/game/level/parseLevel';
import { PuzzleState } from '../src/game/puzzle/PuzzleState';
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
import { referencePlans, type ReferenceStep } from './reference-plans';

const rawLevels = [
  level01, level02, level03, level04, level05, level06,
  level07, level08, level09, level10, level11, level12,
];

let failures = 0;

function fail(message: string): void {
  failures += 1;
  console.log(`  ✗ ${message}`);
}

function applyStep(state: PuzzleState, step: ReferenceStep) {
  if (step.kind === 'move') return state.move(step.booking, step.room);
  if (step.kind === 'split') return state.split(step.booking, step.night, step.room);
  if (step.kind === 'merge') return state.merge(step.first, step.second);
  return state.prepay(step.booking);
}

for (const raw of rawLevels) {
  const level = parseLevel(raw);
  const state = new PuzzleState(level);
  console.log(`\n${level.id} «${level.title}» — комнат ${level.rooms.length}, броней ${level.bookings.length}, `
    + `стартовых пересечений ${state.conflicts}`);
  console.log(`  старт: выручка ${state.revenue}, лояльность ${state.loyalty}, действий ${state.usedActions}/${level.actions.total}`);

  const plan = referencePlans[level.id] ?? [];
  for (const step of plan) {
    const result = applyStep(state, step);
    if (!result.ok) {
      fail(`ход ${JSON.stringify(step)} не выполнен: ${result.reason ?? 'без причины'}`);
      break;
    }
  }

  const rating = state.rating;
  console.log(`  финиш: пересечений ${state.conflicts}, выручка ${rating.revenue} / ${rating.revenueTarget}, `
    + `лояльность ${rating.loyalty} / ${rating.loyaltyMin}, действий ${state.usedActions}/${level.actions.total}, `
    + `отмен ${rating.cancelled}, переселений ${rating.relocations}, звёзд ${rating.stars}`);

  if (!rating.completed) {
    const undone = state.goals().filter((goal) => !goal.done).map((goal) => `${goal.title}: ${goal.detail}`);
    fail(`уровень не пройден — ${undone.join('; ')}`);
  }
  if (rating.revenue !== rating.revenueTarget) {
    fail(`цель по выручке не совпадает с эталоном: ${rating.revenue} ≠ ${rating.revenueTarget}`);
  }
  if (rating.loyalty !== rating.loyaltyMin) {
    fail(`цель по лояльности не совпадает с эталоном: ${rating.loyalty} ≠ ${rating.loyaltyMin}`);
  }
  if (rating.stars !== 3) {
    fail(`звёзд ${rating.stars}, ожидалось 3`);
  }
  if (state.usedActions > level.actions.total) {
    fail(`действий ${state.usedActions}, лимит ${level.actions.total}`);
  }
}

console.log(failures === 0 ? '\nВсе уровни сходятся с целями.' : `\nПроблем: ${failures}`);
process.exitCode = failures === 0 ? 0 : 1;
