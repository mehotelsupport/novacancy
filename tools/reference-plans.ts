/**
 * Эталонные решения 12 уровней Ф3. Один источник для консольной проверки
 * (`tools/level-check.ts`) и юнит-тестов (`tests/levels.test.ts`).
 */
export type ReferenceStep =
  | { kind: 'move'; booking: string; room: string }
  | { kind: 'split'; booking: string; night: number; room: string }
  | { kind: 'merge'; first: string; second: string }
  | { kind: 'prepay'; booking: string };

export const referencePlans: Record<string, ReferenceStep[]> = {
  l01: [
    { kind: 'move', booking: 'b17', room: '301' },
    { kind: 'move', booking: 'b08', room: '103' },
    { kind: 'move', booking: 'b13', room: '202' },
    { kind: 'move', booking: 'b10', room: '201' },
  ],
  l02: [
    { kind: 'move', booking: 'b08', room: '103' },
    { kind: 'move', booking: 'b03', room: '101' },
    { kind: 'move', booking: 'b12', room: '202' },
  ],
  l03: [
    { kind: 'move', booking: 'b15', room: '203' },
    { kind: 'move', booking: 'b06', room: '102' },
    { kind: 'move', booking: 'b08', room: '103' },
    { kind: 'move', booking: 'b03', room: '101' },
    { kind: 'move', booking: 'b11', room: '201' },
  ],
  l04: [
    { kind: 'move', booking: 'b01', room: '101' },
    { kind: 'move', booking: 'b03', room: '102' },
    { kind: 'move', booking: 'b05', room: '103' },
    { kind: 'move', booking: 'b13', room: '302' },
  ],
  l05: [
    { kind: 'move', booking: 'b06', room: '103' },
    { kind: 'move', booking: 'b01', room: '101' },
    { kind: 'move', booking: 'b03', room: '102' },
    { kind: 'move', booking: 'b13', room: '302' },
  ],
  l06: [
    { kind: 'move', booking: 'b05', room: '102' },
    { kind: 'move', booking: 'b12', room: '202' },
    { kind: 'move', booking: 'b13', room: '203' },
    { kind: 'move', booking: 'b09', room: '201' },
    { kind: 'move', booking: 'b16', room: '301' },
  ],
  l07: [
    { kind: 'move', booking: 'b03', room: '103' },
    { kind: 'move', booking: 'b12', room: '301' },
    { kind: 'move', booking: 'b01', room: '101' },
    { kind: 'move', booking: 'b10', room: '203' },
    { kind: 'move', booking: 'b07', room: '201' },
  ],
  l08: [
    { kind: 'split', booking: 'b04', night: 7, room: '202' },
    { kind: 'move', booking: 'b06', room: '201' },
    { kind: 'move', booking: 'b10', room: '302' },
    { kind: 'move', booking: 'b03', room: '102' },
    { kind: 'merge', first: 'b01', second: 'b02' },
  ],
  l09: [
    { kind: 'split', booking: 'b09', night: 7, room: '302' },
    { kind: 'move', booking: 'b03', room: '102' },
    { kind: 'move', booking: 'b13', room: '301' },
  ],
  l10: [
    { kind: 'prepay', booking: 'b11' },
    { kind: 'move', booking: 'b01', room: '101' },
    { kind: 'move', booking: 'b05', room: '103' },
    { kind: 'move', booking: 'b12', room: '301' },
    { kind: 'move', booking: 'b07', room: '201' },
  ],
  l11: [
    { kind: 'prepay', booking: 'b05' },
    { kind: 'move', booking: 'b02', room: '201' },
    { kind: 'move', booking: 'b04', room: '101' },
    { kind: 'move', booking: 'b12', room: '203' },
  ],
  l12: [
    { kind: 'prepay', booking: 'b05' },
    { kind: 'split', booking: 'b09', night: 6, room: '302' },
    { kind: 'move', booking: 'b08', room: '201' },
    { kind: 'move', booking: 'b13', room: '301' },
    { kind: 'move', booking: 'b04', room: '102' },
  ],
};
