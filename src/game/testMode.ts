/**
 * Режим теста Ф5: `?test=1` (и необязательный `?test=1&who=P1`).
 *
 * Включается только явным параметром и не влияет на обычную игру: без `?test=1`
 * тестовый лог, панель и последовательность уровней не активны. В отличие от
 * `?debug=1` (ADR-018), режим теста не даёт доступа к произвольному `?level=`;
 * он сам ведёт по трём уровням и не пишет звёзды в обычный прогресс.
 */
const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();

export const TEST_MODE = params.get('test') === '1';

export const TEST_SEQUENCE = ['l01', 'l04', 'l07'] as const;
export type TestLevelId = (typeof TEST_SEQUENCE)[number];

/** Код участника из `?who=...`: обрезаем и не храним пустую строку. */
export function normalizeWho(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().slice(0, 40);
  return trimmed.length > 0 ? trimmed : null;
}

export const TEST_WHO = normalizeWho(params.get('who'));

export function isTestLevel(levelId: string): levelId is TestLevelId {
  return (TEST_SEQUENCE as readonly string[]).includes(levelId);
}
