export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const PROGRESS_KEY = 'nv.progress.v1';

interface ProgressSnapshot {
  version: 1;
  stars: Record<string, number>;
  daily: Record<string, number>;
}

function emptySnapshot(): ProgressSnapshot {
  return { version: 1, stars: {}, daily: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseStars(value: unknown): Record<string, number> | null {
  if (!isRecord(value)) return null;

  const result: Record<string, number> = Object.create(null) as Record<string, number>;
  for (const [key, stars] of Object.entries(value)) {
    if (typeof stars !== 'number' || !Number.isInteger(stars) || stars < 0 || stars > 3) {
      return null;
    }
    result[key] = stars;
  }
  return result;
}

function parseSnapshot(raw: string): ProgressSnapshot | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value.version !== 1) return null;

    const stars = parseStars(value.stars);
    const daily = parseStars(value.daily);
    if (stars === null || daily === null) return null;

    return { version: 1, stars, daily };
  } catch {
    return null;
  }
}

function clampStars(stars: number): number {
  if (!Number.isFinite(stars)) return 0;
  return Math.max(0, Math.min(3, Math.round(stars)));
}

export class Progress {
  private snapshot: ProgressSnapshot = emptySnapshot();

  constructor(private readonly storage: StorageLike | null) {
    if (storage === null) return;

    try {
      const raw = storage.getItem(PROGRESS_KEY);
      if (raw !== null) {
        this.snapshot = parseSnapshot(raw) ?? emptySnapshot();
      }
    } catch {
      // Недоступное хранилище не мешает игре.
      this.snapshot = emptySnapshot();
    }
  }

  static load(): Progress {
    if (typeof window === 'undefined') return new Progress(null);

    try {
      return new Progress(window.localStorage);
    } catch {
      return new Progress(null);
    }
  }

  starsFor(levelId: string): number {
    return this.snapshot.stars[levelId] ?? 0;
  }

  dailyStars(dateKey: string): number {
    return this.snapshot.daily[dateKey] ?? 0;
  }

  recordWin(levelId: string, stars: number): number {
    const next = clampStars(stars);
    const current = this.starsFor(levelId);
    if (next <= current) return current;

    this.snapshot.stars[levelId] = next;
    this.persist();
    return next;
  }

  recordDaily(dateKey: string, stars: number): number {
    const next = clampStars(stars);
    const current = this.dailyStars(dateKey);
    if (next <= current) return current;

    this.snapshot.daily[dateKey] = next;
    this.persist();
    return next;
  }

  isUnlocked(levelId: string, orderedIds: readonly string[]): boolean {
    const index = orderedIds.indexOf(levelId);
    if (index < 0) return false;
    if (index === 0) return true;
    // Уровень со звёздами всегда открыт: его уже проходили (в том числе через отладочный вход).
    if (this.starsFor(levelId) > 0) return true;

    const previousId = orderedIds[index - 1];
    return previousId !== undefined && this.starsFor(previousId) >= 1;
  }

  totalStars(): number {
    return Object.values(this.snapshot.stars).reduce((total, stars) => total + stars, 0);
  }

  reset(): void {
    this.snapshot = emptySnapshot();
    try {
      this.storage?.removeItem(PROGRESS_KEY);
    } catch {
      // Память уже очищена, даже если хранилище недоступно.
    }
  }

  private persist(): void {
    if (this.storage === null) return;

    try {
      this.storage.setItem(PROGRESS_KEY, JSON.stringify(this.snapshot));
    } catch {
      // При ошибке записи прогресс остаётся доступен в памяти.
    }
  }
}
