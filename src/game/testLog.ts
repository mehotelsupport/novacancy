import type { StorageLike } from './progress';
import { TEST_SEQUENCE, normalizeWho } from './testMode';
import type { TestLevelId } from './testMode';

/**
 * Локальный лог пользовательского теста Ф5.
 *
 * Хранится только в браузере (`localStorage`, ключ `nv.testlog.v1`), на сервер ничего
 * не уходит. Обычный прогресс (`nv.progress.v1`) не трогаем: тестовые победы не должны
 * открывать уровни обычному игроку.
 */
export const TEST_LOG_KEY = 'nv.testlog.v1';

export type TestAttemptStatus = 'playing' | 'won' | 'left' | 'restarted' | 'skipped' | 'interrupted';

export interface TestAttemptError {
  at: number;
  message: string;
  actionsUsed: number;
}

export interface TestAttempt {
  id: string;
  levelId: string;
  levelNumber: number | null;
  title: string;
  order: number;
  startedAt: number;
  endedAt: number | null;
  durationMs: number | null;
  lastActivityAt: number;
  status: TestAttemptStatus;
  actionsUsed: number;
  actionsTotal: number;
  stars: number | null;
  revenue: number | null;
  loyalty: number | null;
  completed: boolean | null;
  errors: TestAttemptError[];
}

export interface TestSession {
  id: string;
  who: string | null;
  startedAt: number;
  endedAt: number | null;
  userAgent: string;
  viewport: { width: number; height: number };
  attempts: TestAttempt[];
}

export interface TestLogStore {
  version: 1;
  sessions: TestSession[];
}

export interface TestLogExport {
  version: 1;
  exportedAt: number;
  sessions: TestSession[];
}

export type AttemptOutcome = Partial<
  Pick<TestAttempt, 'stars' | 'revenue' | 'loyalty' | 'completed' | 'actionsUsed' | 'actionsTotal'>
>;

export interface AttemptStart {
  id: string;
  number: number | null;
  title: string;
  actionsTotal: number;
}

function emptyStore(): TestLogStore {
  return { version: 1, sessions: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Читает лог из строки. Битый JSON или чужая версия — пустой лог, а не падение. */
export function parseTestLog(raw: string | null): TestLogStore {
  if (!raw) return emptyStore();
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.sessions)) {
      return emptyStore();
    }
    return { version: 1, sessions: value.sessions as TestSession[] };
  } catch {
    return emptyStore();
  }
}

function defaultId(prefix: string): string {
  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return `${prefix}-${cryptoApi.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function defaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Хранилище тестовых сессий. Класс не зависит от Phaser и DOM,
 * поэтому его можно проверять без браузера.
 */
export class TestLog {
  private store: TestLogStore;
  private sessionId: string | null = null;
  private activeAttemptId: string | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly storage: StorageLike | null,
    private readonly now: () => number = () => Date.now(),
    private readonly makeId: (prefix: string) => string = defaultId,
  ) {
    this.store = this.load();
  }

  /** Вызывается при входе в режим теста до запуска игры. */
  init(who: string | null): void {
    this.store = this.load();
    const changed = this.markStaleAttempts();

    const active = this.lastActiveSession();
    if (active) {
      const wanted = normalizeWho(who);
      if (wanted && active.who && active.who !== wanted) {
        // Ведущий переключился на другого участника — старая сессия закрывается,
        // а её лог остаётся в браузере и попадёт в экспорт.
        active.endedAt = this.now();
      } else {
        this.sessionId = active.id;
        if (!active.who && wanted) active.who = wanted;
      }
    }

    if (!this.sessionId) this.createSession(normalizeWho(who));

    this.activeAttemptId = null;
    if (changed) this.persist();
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSession(): TestSession | null {
    if (!this.sessionId) return null;
    return this.store.sessions.find((session) => session.id === this.sessionId) ?? null;
  }

  getSessions(): TestSession[] {
    return this.store.sessions;
  }

  getActiveAttempt(): TestAttempt | null {
    return this.activeAttempt();
  }

  /** Первый уровень для входа в тест: продолжение после незавершённой попытки или следующий. */
  bootLevelId(): TestLevelId | null {
    const session = this.getSession();
    const last = session?.attempts[session.attempts.length - 1];
    if (!last) return TEST_SEQUENCE[0];
    if (last.status === 'interrupted' || last.status === 'playing' || last.status === 'restarted') {
      return isSequenceLevel(last.levelId) ? last.levelId : TEST_SEQUENCE[0];
    }
    return this.nextAfterLevel(last.levelId);
  }

  /** Следующий уровень после последней попытки — для кнопки «Следующий уровень» в панели. */
  nextAfterLastAttempt(): TestLevelId | null {
    const session = this.getSession();
    const last = session?.attempts[session.attempts.length - 1];
    if (!last) return TEST_SEQUENCE[0];
    return this.nextAfterLevel(last.levelId);
  }

  nextAfterLevel(levelId: string): TestLevelId | null {
    const index = TEST_SEQUENCE.indexOf(levelId as TestLevelId);
    if (index < 0 || index + 1 >= TEST_SEQUENCE.length) return null;
    return TEST_SEQUENCE[index + 1] ?? null;
  }

  startAttempt(level: AttemptStart): boolean {
    const session = this.getSession();
    if (!session || session.endedAt !== null) return false;
    if (!isSequenceLevel(level.id)) return false;

    if (this.activeAttemptId) {
      this.endCurrentAttempt('interrupted');
    }

    const now = this.now();
    const attempt: TestAttempt = {
      id: this.makeId('a'),
      levelId: level.id,
      levelNumber: level.number,
      title: level.title,
      order: TEST_SEQUENCE.indexOf(level.id as TestLevelId) + 1,
      startedAt: now,
      endedAt: null,
      durationMs: null,
      lastActivityAt: now,
      status: 'playing',
      actionsUsed: 0,
      actionsTotal: level.actionsTotal,
      stars: null,
      revenue: null,
      loyalty: null,
      completed: null,
      errors: [],
    };

    session.attempts.push(attempt);
    this.activeAttemptId = attempt.id;
    this.persist();
    this.notify();
    return true;
  }

  updateActions(levelId: string, usedActions: number): void {
    const attempt = this.activeAttempt();
    if (!attempt || attempt.levelId !== levelId) return;
    if (attempt.actionsUsed === usedActions) return;

    attempt.actionsUsed = usedActions;
    attempt.lastActivityAt = this.now();
    this.persist();
    this.notify();
  }

  recordError(levelId: string, message: string, usedActions: number): void {
    const attempt = this.activeAttempt();
    if (!attempt || attempt.levelId !== levelId) return;

    const now = this.now();
    attempt.actionsUsed = usedActions;
    attempt.lastActivityAt = now;
    attempt.errors.push({ at: now, message, actionsUsed: usedActions });
    this.persist();
    this.notify();
  }

  endCurrentAttempt(
    status: TestAttemptStatus,
    outcome?: AttemptOutcome,
    levelId?: string,
  ): TestAttempt | null {
    const attempt = this.activeAttempt();
    if (!attempt) return null;
    if (levelId !== undefined && attempt.levelId !== levelId) return null;

    const now = this.now();
    attempt.status = status;
    attempt.endedAt = now;
    attempt.durationMs = Math.max(0, now - attempt.startedAt);
    attempt.lastActivityAt = now;
    if (outcome) {
      if (outcome.actionsUsed !== undefined) attempt.actionsUsed = outcome.actionsUsed;
      if (outcome.actionsTotal !== undefined) attempt.actionsTotal = outcome.actionsTotal;
      if (outcome.stars !== undefined) attempt.stars = outcome.stars;
      if (outcome.revenue !== undefined) attempt.revenue = outcome.revenue;
      if (outcome.loyalty !== undefined) attempt.loyalty = outcome.loyalty;
      if (outcome.completed !== undefined) attempt.completed = outcome.completed;
    }

    this.activeAttemptId = null;
    this.persist();
    this.notify();
    return attempt;
  }

  /** Ведущий нажал «Следующий уровень» — текущая попытка считается пропущенной. */
  skipActiveAttempt(): TestAttempt | null {
    return this.endCurrentAttempt('skipped');
  }

  finishSession(): void {
    const session = this.getSession();
    if (!session || session.endedAt !== null) return;

    if (this.activeAttemptId) this.endCurrentAttempt('left');
    session.endedAt = this.now();
    this.persist();
    this.notify();
  }

  setWho(who: string | null): void {
    const session = this.getSession();
    if (!session) return;
    const next = normalizeWho(who);
    if (session.who === next) return;
    session.who = next;
    this.persist();
    this.notify();
  }

  newSession(who: string | null): void {
    const session = this.getSession();
    if (session && session.endedAt === null) {
      if (this.activeAttemptId) this.endCurrentAttempt('left');
      session.endedAt = this.now();
    }
    this.createSession(normalizeWho(who));
    this.activeAttemptId = null;
    this.persist();
    this.notify();
  }

  getExport(): TestLogExport {
    const now = this.now();
    const sessions = this.store.sessions.map((session) => ({
      ...session,
      attempts: session.attempts.map((attempt) => ({
        ...attempt,
        errors: attempt.errors.map((error) => ({ ...error })),
        // У идущей попытки время считаем на момент выгрузки.
        durationMs: attempt.status === 'playing' ? Math.max(0, now - attempt.startedAt) : attempt.durationMs,
      })),
    }));
    return { version: 1, exportedAt: now, sessions };
  }

  exportJson(): string {
    return JSON.stringify(this.getExport(), null, 2);
  }

  private activeAttempt(): TestAttempt | null {
    if (!this.sessionId || !this.activeAttemptId) return null;
    const session = this.getSession();
    if (!session) return null;
    return session.attempts.find((attempt) => attempt.id === this.activeAttemptId) ?? null;
  }

  private lastActiveSession(): TestSession | null {
    for (let index = this.store.sessions.length - 1; index >= 0; index -= 1) {
      const session = this.store.sessions[index];
      if (session && session.endedAt === null) return session;
    }
    return null;
  }

  private createSession(who: string | null): void {
    const session: TestSession = {
      id: this.makeId('s'),
      who,
      startedAt: this.now(),
      endedAt: null,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      viewport: typeof window !== 'undefined'
        ? { width: window.innerWidth, height: window.innerHeight }
        : { width: 0, height: 0 },
      attempts: [],
    };
    this.store.sessions.push(session);
    this.sessionId = session.id;
    this.persist();
  }

  /** После перезагрузки страницы незавершённая попытка не должна навсегда остаться «играет». */
  private markStaleAttempts(): boolean {
    let changed = false;
    for (const session of this.store.sessions) {
      for (const attempt of session.attempts) {
        if (attempt.status !== 'playing') continue;
        const endedAt = attempt.lastActivityAt || attempt.startedAt;
        attempt.status = 'interrupted';
        attempt.endedAt = endedAt;
        attempt.durationMs = Math.max(0, endedAt - attempt.startedAt);
        changed = true;
      }
    }
    return changed;
  }

  private load(): TestLogStore {
    if (!this.storage) return emptyStore();
    try {
      return parseTestLog(this.storage.getItem(TEST_LOG_KEY));
    } catch {
      return emptyStore();
    }
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(TEST_LOG_KEY, JSON.stringify(this.store));
    } catch {
      // Если хранилище недоступно, лог остаётся в памяти до конца страницы.
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Ошибка в подписчике не должна ломать запись лога.
      }
    }
  }
}

function isSequenceLevel(levelId: string): levelId is TestLevelId {
  return (TEST_SEQUENCE as readonly string[]).includes(levelId);
}

/** Единственный экземпляр в браузере. В тестах можно создать свой TestLog. */
export const testLog = new TestLog(defaultStorage());
