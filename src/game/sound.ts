/**
 * Звук на WebAudio: короткие клики без файлов.
 *
 * Почему без mp3: PWA должна работать офлайн и не тянуть лишние мегабайты; синтез
 * на WebAudio весит ноль байт и не требует декодера. Звук — необязательная
 * обратная связь: он никогда не блокирует ход, не ждёт загрузки и молчит, если
 * браузер не дал AudioContext (iOS до первого касания).
 *
 * Настройка «звук вкл/выкл» живёт в localStorage (`nv.sound.v1`) и не входит
 * в игровой прогресс: сброс прогресса её не трогает.
 */

export type SoundKind = 'tap' | 'select' | 'move' | 'error' | 'win' | 'star';

const STORAGE_KEY = 'nv.sound.v1';

let audio: AudioContext | null = null;
let enabled = readEnabled();

function readEnabled(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

function persist(value: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? 'on' : 'off');
  } catch {
    // Приватный режим — просто не запоминаем настройку.
  }
}

/** Включён ли звук. */
export function soundEnabled(): boolean {
  return enabled;
}

/** Включить/выключить звук; возвращает новое состояние. */
export function setSoundEnabled(value: boolean): boolean {
  enabled = value;
  persist(value);
  return enabled;
}

export function toggleSound(): boolean {
  const next = setSoundEnabled(!enabled);
  if (next) playSound('tap');
  return next;
}

/**
 * Разбудить AudioContext после первого касания: Chrome и Safari создают его
 * в состоянии `suspended` до жеста пользователя. Вызывается один раз из main.ts.
 */
export function unlockAudio(): void {
  if (!audio) {
    const Ctor = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      audio = new Ctor();
    } catch {
      return;
    }
  }
  if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
}

interface ToneOptions {
  freq: number;
  duration: number;
  gain?: number;
  type?: OscillatorType;
  /** Сдвиг частоты к концу ноты: короткий «взлёт» звучит живее щелчка. */
  slideTo?: number;
  /** Задержка от «сейчас», секунды: для арпеджио победы. */
  delay?: number;
}

function tone(options: ToneOptions): void {
  const context = audio;
  if (!context) return;
  const {
    freq, duration, gain = 0.035, type = 'sine', slideTo, delay = 0,
  } = options;
  const start = context.currentTime + delay;
  const end = start + duration;

  const oscillator = context.createOscillator();
  const volume = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(freq, start);
  if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, end);

  // Резкая атака и мягкий спад: без щелчка в динамике и без «писка» в ушах.
  volume.gain.setValueAtTime(0.0001, start);
  volume.gain.exponentialRampToValueAtTime(gain, start + 0.008);
  volume.gain.exponentialRampToValueAtTime(0.0001, end);

  oscillator.connect(volume).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(end + 0.02);
}

/** Проиграть короткий звук события. Никогда не бросает и не ждёт. */
export function playSound(kind: SoundKind): void {
  if (!enabled) return;
  // Жест пользователя уже был — контекст должен быть готов; если нет, тихо молчим.
  if (!audio || audio.state !== 'running') {
    unlockAudio();
    if (!audio || audio.state !== 'running') return;
  }
  switch (kind) {
    case 'tap':
      tone({ freq: 720, duration: 0.05, gain: 0.03, type: 'triangle' });
      break;
    case 'select':
      tone({ freq: 520, duration: 0.06, gain: 0.03, type: 'sine' });
      break;
    case 'move':
      tone({ freq: 340, slideTo: 520, duration: 0.1, gain: 0.045, type: 'triangle' });
      break;
    case 'error':
      tone({ freq: 200, slideTo: 150, duration: 0.16, gain: 0.04, type: 'square' });
      break;
    case 'star':
      tone({ freq: 1046, duration: 0.12, gain: 0.035, type: 'sine' });
      break;
    case 'win':
      tone({ freq: 523, duration: 0.18, gain: 0.04, type: 'triangle' });
      tone({ freq: 659, duration: 0.18, gain: 0.04, type: 'triangle', delay: 0.1 });
      tone({ freq: 784, duration: 0.26, gain: 0.04, type: 'triangle', delay: 0.2 });
      break;
  }
}
