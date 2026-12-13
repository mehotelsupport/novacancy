import { describe, expect, it } from 'vitest';
import { PROGRESS_KEY, Progress } from '../src/game/progress';
import type { StorageLike } from '../src/game/progress';

class MemoryStorage implements StorageLike {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe('Progress', () => {
  it('начинает с чистого профиля и открывает только первый уровень', () => {
    const progress = new Progress(new MemoryStorage());
    const levels = ['l01', 'l02'];

    expect(progress.starsFor('l01')).toBe(0);
    expect(progress.totalStars()).toBe(0);
    expect(progress.isUnlocked('l01', levels)).toBe(true);
    expect(progress.isUnlocked('l02', levels)).toBe(false);
  });

  it('сохраняет победу и восстанавливает её в новом экземпляре', () => {
    const storage = new MemoryStorage();
    const progress = new Progress(storage);

    expect(progress.recordWin('l01', 3)).toBe(3);

    const restored = new Progress(storage);
    expect(restored.starsFor('l01')).toBe(3);
    expect(restored.totalStars()).toBe(3);
  });

  it('не понижает результат при повторной победе с меньшим числом звёзд', () => {
    const progress = new Progress(new MemoryStorage());

    progress.recordWin('l01', 3);
    expect(progress.recordWin('l01', 1)).toBe(3);
    expect(progress.starsFor('l01')).toBe(3);
  });

  it('открывает уровни по цепочке после звёзд за предыдущие', () => {
    const progress = new Progress(new MemoryStorage());
    const levels = ['l01', 'l02', 'l03'];

    progress.recordWin('l01', 1);
    expect(progress.isUnlocked('l02', levels)).toBe(true);
    expect(progress.isUnlocked('l03', levels)).toBe(false);

    progress.recordWin('l02', 1);
    expect(progress.isUnlocked('l03', levels)).toBe(true);
  });

  it('изолирует ежедневные звёзды от уровней и других дат', () => {
    const storage = new MemoryStorage();
    const progress = new Progress(storage);

    expect(progress.recordDaily('2026-05-01', 2)).toBe(2);
    expect(progress.starsFor('l01')).toBe(0);
    expect(progress.totalStars()).toBe(0);
    expect(progress.dailyStars('2026-05-02')).toBe(0);

    progress.recordWin('l01', 3);
    progress.recordDaily('2026-05-02', 1);

    expect(progress.dailyStars('2026-05-01')).toBe(2);
    expect(progress.dailyStars('2026-05-02')).toBe(1);
    expect(progress.starsFor('l01')).toBe(3);
    expect(progress.totalStars()).toBe(3);
  });

  it('reset очищает хранилище, память и разблокировки', () => {
    const storage = new MemoryStorage();
    const progress = new Progress(storage);
    const levels = ['l01', 'l02'];

    progress.recordWin('l01', 2);
    progress.recordDaily('2026-05-01', 3);
    progress.reset();

    expect(storage.getItem(PROGRESS_KEY)).toBeNull();
    expect(progress.starsFor('l01')).toBe(0);
    expect(progress.dailyStars('2026-05-01')).toBe(0);
    expect(progress.totalStars()).toBe(0);
    expect(progress.isUnlocked('l02', levels)).toBe(false);
    expect(new Progress(storage).totalStars()).toBe(0);
  });

  it('игнорирует битый JSON и начинает с пустого прогресса', () => {
    const storage = new MemoryStorage();
    storage.setItem(PROGRESS_KEY, '{oops');

    expect(() => new Progress(storage)).not.toThrow();
    const progress = new Progress(storage);
    expect(progress.totalStars()).toBe(0);
    expect(progress.dailyStars('2026-05-01')).toBe(0);
  });

  it('игнорирует снимок неверной формы', () => {
    const storage = new MemoryStorage();
    storage.setItem(PROGRESS_KEY, '{"stars":"x"}');

    expect(() => new Progress(storage)).not.toThrow();
    expect(new Progress(storage).totalStars()).toBe(0);
  });

  it('работает в памяти без хранилища', () => {
    const progress = new Progress(null);

    expect(() => progress.recordWin('l01', 2)).not.toThrow();
    expect(progress.starsFor('l01')).toBe(2);
    expect(progress.totalStars()).toBe(2);
    expect(() => progress.reset()).not.toThrow();
    expect(progress.starsFor('l01')).toBe(0);
  });

  it('не открывает неизвестный id и уровень из пустого списка', () => {
    const progress = new Progress(new MemoryStorage());

    expect(progress.isUnlocked('unknown', ['l01', 'l02'])).toBe(false);
    expect(progress.isUnlocked('l01', [])).toBe(false);
  });

  it('уровень со звёздами открыт, даже если предыдущий не пройден', () => {
    const progress = new Progress(new MemoryStorage());
    const levels = ['l01', 'l02', 'l03'];

    progress.recordWin('l03', 2);
    expect(progress.isUnlocked('l03', levels)).toBe(true);
    expect(progress.isUnlocked('l02', levels)).toBe(false);
  });
});
