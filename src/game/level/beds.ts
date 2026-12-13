import type { BedRequest, BedType } from './types';

/** Подписи кроватей для колонки комнат и подсказок. */
export const BED_TITLES: Record<BedType, string> = {
  double: 'Двуспальная',
  twin: 'Две кровати',
  transformer: 'Трансформер',
};

/** Короткие метки: не хватает места в колонке комнат. */
export const BED_SHORT: Record<BedType, string> = {
  double: 'ДВ',
  twin: '2К',
  transformer: 'ТФ',
};

export const BED_REQUEST_TITLES: Record<BedRequest, string> = {
  any: 'Любая кровать',
  double: 'Нужна двуспальная',
  twin: 'Нужны две кровати',
};

/**
 * Совместимость кровати: трансформер подходит всем, двуспальная — только запросу
 * «двуспальная» или «без предпочтения», две кровати — только своему запросу.
 */
export function bedFits(roomBed: BedType, request: BedRequest): boolean {
  if (request === 'any') return true;
  if (roomBed === 'transformer') return true;
  return roomBed === request;
}

/** Короткая метка запроса гостя: пусто, если гость без предпочтения. */
export function bedRequestShort(request: BedRequest): string {
  if (request === 'any') return '';
  return BED_SHORT[request];
}
