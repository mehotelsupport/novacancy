/** Общее форматирование чисел и подписей: используется и логикой, и HUD. */

const moneyFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

/** 152400 → «152 400». */
export function formatMoney(value: number): string {
  return moneyFormatter.format(Math.round(value));
}

export function nightsLabel(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return 'ночей';
  if (last === 1) return 'ночь';
  if (last >= 2 && last <= 4) return 'ночи';
  return 'ночей';
}

/** «2 ночи», «5 ночей». */
export function nightsText(count: number): string {
  return `${count} ${nightsLabel(count)}`;
}

/** 10500 → «10 500 ₽»; −4900 → «−4 900 ₽». */
export function rub(value: number): string {
  const sign = value < 0 ? '−' : '';
  return `${sign}${formatMoney(Math.abs(value))} ₽`;
}

/** «+1 200 ₽» / «−4 900 ₽» / «0 ₽». */
export function signedRub(value: number): string {
  if (value === 0) return '0 ₽';
  return value > 0 ? `+${formatMoney(value)} ₽` : rub(value);
}
