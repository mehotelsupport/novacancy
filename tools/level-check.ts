/**
 * Проверка уровней Ф2 без браузера: загружает JSON, проигрывает эталонное решение
 * и печатает выручку, лояльность, звёзды. Запуск — tools/check-levels.mjs.
 */
import { parseLevel } from '../src/game/level/parseLevel';
import { PuzzleState } from '../src/game/puzzle/PuzzleState';
import level01 from '../public/levels/level-01.json';
import level02 from '../public/levels/level-02.json';
import level03 from '../public/levels/level-03.json';
import level04 from '../public/levels/level-04.json';
import level05 from '../public/levels/level-05.json';

type Step =
  | { kind: 'move'; booking: string; room: string }
  | { kind: 'split'; booking: string; night: number; room: string }
  | { kind: 'merge'; first: string; second: string }
  | { kind: 'prepay'; booking: string };

const rawLevels = [level01, level02, level03, level04, level05];

const plans: Record<string, Step[]> = {
  l01: [
    { kind: 'move', booking: 'b17', room: '301' },
    { kind: 'move', booking: 'b08', room: '103' },
    { kind: 'move', booking: 'b13', room: '202' },
    { kind: 'move', booking: 'b10', room: '201' },
  ],
  l02: [
    { kind: 'move', booking: 'b01', room: '101' },
    { kind: 'move', booking: 'b03', room: '102' },
    { kind: 'move', booking: 'b05', room: '103' },
    { kind: 'move', booking: 'b13', room: '302' },
  ],
  l03: [
    { kind: 'move', booking: 'b03', room: '103' },
    { kind: 'move', booking: 'b12', room: '301' },
    { kind: 'move', booking: 'b01', room: '101' },
    { kind: 'move', booking: 'b10', room: '203' },
    { kind: 'move', booking: 'b07', room: '201' },
  ],
  l04: [
    { kind: 'split', booking: 'b04', night: 7, room: '202' },
    { kind: 'move', booking: 'b06', room: '201' },
    { kind: 'move', booking: 'b10', room: '302' },
    { kind: 'move', booking: 'b03', room: '102' },
    { kind: 'merge', first: 'b01', second: 'b02' },
  ],
  l05: [
    { kind: 'prepay', booking: 'b11' },
    { kind: 'move', booking: 'b01', room: '101' },
    { kind: 'move', booking: 'b05', room: '103' },
    { kind: 'move', booking: 'b12', room: '301' },
    { kind: 'move', booking: 'b07', room: '201' },
  ],
};

let failures = 0;

function fail(message: string): void {
  failures += 1;
  console.log(`  ✗ ${message}`);
}

for (const raw of rawLevels) {
  const level = parseLevel(raw);
  const state = new PuzzleState(level);
  console.log(`\n${level.id} «${level.title}» — комнат ${level.rooms.length}, броней ${level.bookings.length}, `
    + `стартовых пересечений ${state.conflicts}`);
  console.log(`  старт: выручка ${state.revenue}, лояльность ${state.loyalty}, действий ${state.usedActions}/${level.actions.total}`);

  const plan = plans[level.id] ?? [];
  for (const step of plan) {
    const result = step.kind === 'move'
      ? state.move(step.booking, step.room)
      : step.kind === 'split'
        ? state.split(step.booking, step.night, step.room)
        : step.kind === 'merge'
          ? state.merge(step.first, step.second)
          : state.prepay(step.booking);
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
