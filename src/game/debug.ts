/**
 * Отладочные входы в прод-сборке закрыты флагом `?debug=1`.
 *
 * В dev (`npm run dev`) они включены всегда: `?level=l04` открывает уровень,
 * `window.__NV_GAME__` даёт доступ к сцене. Браузерные проверки (`check:play`,
 * `check:browser`, `check:pwa`) открывают прод-сборку с `?debug=1`, поэтому
 * инструменты работают, а обычный игрок отладочных лазеек не получает.
 */
const params = new URLSearchParams(window.location.search);

export const DEBUG_ENABLED = import.meta.env.DEV || params.get('debug') === '1';

/** ?level=l04 — быстрый вход в уровень. В обычной прод-сборке всегда null. */
export function requestedLevel(): string | null {
  if (!DEBUG_ENABLED) return null;
  const requested = params.get('level');
  return requested && /^l\d{2}$/.test(requested) ? requested : null;
}
