import { BRAND, UI_COLORS } from './brand';
import { TEST_SEQUENCE } from './testMode';
import { testLog } from './testLog';
import type { TestAttempt } from './testLog';

export interface TestPanelHandlers {
  /** Запустить уровень (панель открывается поверх любого экрана). */
  startLevel(levelId: string): void;
}

const CSS = `
#nv-test-root, #nv-test-root * { box-sizing: border-box; }
#nv-test-root {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  pointer-events: none;
  font-family: Inter, 'Segoe UI', system-ui, -apple-system, sans-serif;
  color: ${UI_COLORS.ink};
}
#nv-test-toggle {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: auto;
  border: 1px solid ${BRAND.pink};
  border-top: 0;
  border-left: 0;
  border-radius: 0 0 10px 0;
  background: ${UI_COLORS.toast};
  color: ${BRAND.pink};
  font: 700 11px/1 Inter, 'Segoe UI', sans-serif;
  letter-spacing: 0.12em;
  padding: 7px 10px;
  cursor: pointer;
  opacity: 0.9;
}
.nv-test-overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 12px;
  background: rgb(0 0 0 / 72%);
  pointer-events: auto;
  overflow: auto;
}
.nv-test-card {
  width: min(760px, 100%);
  max-height: calc(100dvh - 24px);
  overflow: auto;
  background: ${UI_COLORS.surfaceDark};
  color: ${UI_COLORS.ink};
  border: 1px solid ${UI_COLORS.line};
  border-radius: 16px;
  padding: 16px;
  box-shadow: 0 20px 70px rgb(0 0 0 / 55%);
}
.nv-test-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.nv-test-title { font-size: 17px; font-weight: 800; letter-spacing: 0.04em; color: ${BRAND.pink}; }
.nv-test-sub { margin-top: 3px; font-size: 11px; color: ${UI_COLORS.inkMuted}; }
.nv-test-x {
  width: 36px; height: 36px; flex: 0 0 auto; border-radius: 10px;
  border: 1px solid ${UI_COLORS.line}; background: ${UI_COLORS.surfaceDarkAlt};
  color: ${UI_COLORS.ink}; font-size: 22px; line-height: 1; cursor: pointer;
}
.nv-test-session { display: grid; gap: 8px; margin-bottom: 12px; }
.nv-test-rowline { font-size: 12px; color: ${UI_COLORS.inkMuted}; overflow-wrap: anywhere; }
.nv-test-rowline code { color: ${UI_COLORS.ink}; font-size: 11px; }
.nv-test-who { display: flex; align-items: center; gap: 8px; font-size: 12px; color: ${UI_COLORS.inkMuted}; }
.nv-test-who input {
  flex: 1 1 auto; min-width: 0; height: 34px; padding: 0 10px;
  border-radius: 8px; border: 1px solid ${UI_COLORS.line};
  background: ${UI_COLORS.surfaceDarkAlt}; color: ${UI_COLORS.ink}; font: inherit; font-size: 13px;
}
.nv-test-muted { font-size: 11px; color: ${UI_COLORS.inkMuted}; }
.nv-test-progress { display: grid; gap: 6px; margin: 10px 0 12px; }
.nv-test-level {
  display: grid; gap: 2px; padding: 8px 10px; border-radius: 10px;
  background: ${UI_COLORS.surfaceDarkAlt}; border: 1px solid ${UI_COLORS.line};
}
.nv-test-level-name { font-size: 13px; font-weight: 700; }
.nv-test-level-meta { font-size: 11px; color: ${UI_COLORS.inkMuted}; }
.nv-test-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.nv-test-btn {
  min-height: 38px; padding: 8px 12px; border-radius: 9px;
  border: 1px solid ${UI_COLORS.line}; background: ${UI_COLORS.surfaceDark};
  color: ${UI_COLORS.ink}; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
}
.nv-test-btn:disabled { opacity: 0.42; cursor: default; }
.nv-test-primary { border-color: ${BRAND.cyan}; color: ${BRAND.cyan}; }
.nv-test-note { margin: 12px 0 0; font-size: 11px; line-height: 1.45; color: ${UI_COLORS.inkMuted}; }
.nv-test-json {
  width: 100%; height: 42vh; min-height: 180px; resize: vertical;
  background: ${BRAND.dark}; color: ${UI_COLORS.ink};
  border: 1px solid ${UI_COLORS.line}; border-radius: 10px; padding: 10px;
  font: 11px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace;
}
`;

function element<T extends HTMLElement>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`В тестовой панели нет элемента ${selector}`);
  return found;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function formatTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return '—';
  const total = Math.floor(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${pad(minutes)}:${pad(seconds)}`;
}

const STATUS_LABEL: Record<TestAttempt['status'], string> = {
  playing: 'идёт',
  won: 'пройден',
  left: 'брошен',
  restarted: 'перезапущен',
  skipped: 'пропущен',
  interrupted: 'прерван',
};

function attemptSummary(latest: TestAttempt | undefined, attempts: number, now: number): string {
  if (!latest) return 'не начат';
  const duration = latest.status === 'playing' ? now - latest.startedAt : latest.durationMs;
  const parts = [
    STATUS_LABEL[latest.status],
    formatTime(duration),
    `${latest.actionsUsed}/${latest.actionsTotal} действий`,
  ];
  if (latest.stars !== null) parts.push(`${latest.stars}★`);
  if (latest.errors.length > 0) parts.push(`ошибок: ${latest.errors.length}`);
  if (attempts > 1) parts.push(`попыток: ${attempts}`);
  return parts.join(' · ');
}

function downloadJson(json: string): void {
  const session = testLog.getSession();
  const name = (session?.who ?? session?.id ?? 'log').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const anchor = document.createElement('a');
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  anchor.href = url;
  anchor.download = `novacancy-test-${name || 'log'}-${stamp}.json`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Панель ведущего в режиме `?test=1`: статус участника и выгрузка JSON. */
export function mountTestPanel(handlers: TestPanelHandlers): void {
  if (typeof document === 'undefined' || document.getElementById('nv-test-root')) return;

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'nv-test-root';
  root.innerHTML = `
    <button id="nv-test-toggle" type="button" data-nv-test="toggle" aria-label="Открыть панель теста">ТЕСТ</button>
    <div id="nv-test-overlay" class="nv-test-overlay" style="display:none" role="dialog" aria-modal="true" aria-label="Панель теста">
      <div class="nv-test-card">
        <div class="nv-test-head">
          <div>
            <div class="nv-test-title">ТЕСТ Ф5</div>
            <div class="nv-test-sub">локальный лог · JSON</div>
          </div>
          <button type="button" class="nv-test-x" data-nv-test="close" aria-label="Закрыть">×</button>
        </div>
        <div class="nv-test-session">
          <div class="nv-test-rowline">Сессия: <code data-nv-test="session-id">—</code></div>
          <label class="nv-test-who">Участник:
            <input data-nv-test="who" type="text" maxlength="40" placeholder="код/имя" autocomplete="off" />
          </label>
          <div class="nv-test-muted" data-nv-test="session-status"></div>
        </div>
        <div class="nv-test-progress" data-nv-test="progress"></div>
        <div class="nv-test-actions">
          <button type="button" class="nv-test-btn nv-test-primary" data-nv-test="next">Следующий уровень</button>
          <button type="button" class="nv-test-btn" data-nv-test="finish">Завершить тест</button>
          <button type="button" class="nv-test-btn" data-nv-test="download">Скачать JSON</button>
          <button type="button" class="nv-test-btn" data-nv-test="show">Показать JSON</button>
          <button type="button" class="nv-test-btn" data-nv-test="new">Новый участник</button>
        </div>
        <p class="nv-test-note">Лог хранится только на этом устройстве. После участника нажмите «Завершить тест», затем выгрузите JSON.</p>
      </div>
    </div>
    <div id="nv-test-json-overlay" class="nv-test-overlay" style="display:none" role="dialog" aria-modal="true" aria-label="JSON лога">
      <div class="nv-test-card">
        <div class="nv-test-head">
          <div class="nv-test-title">JSON лога</div>
          <button type="button" class="nv-test-x" data-nv-test="json-close" aria-label="Закрыть">×</button>
        </div>
        <textarea class="nv-test-json" data-nv-test="json" readonly spellcheck="false"></textarea>
        <div class="nv-test-actions">
          <button type="button" class="nv-test-btn nv-test-primary" data-nv-test="copy">Копировать</button>
          <button type="button" class="nv-test-btn" data-nv-test="json-download">Скачать JSON</button>
        </div>
        <div class="nv-test-muted" data-nv-test="copy-status"></div>
      </div>
    </div>
  `;
  document.body.appendChild(root);

  const overlay = element<HTMLDivElement>(root, '#nv-test-overlay');
  const jsonOverlay = element<HTMLDivElement>(root, '#nv-test-json-overlay');
  const sessionIdEl = element<HTMLElement>(root, '[data-nv-test="session-id"]');
  const whoInput = element<HTMLInputElement>(root, '[data-nv-test="who"]');
  const sessionStatusEl = element<HTMLElement>(root, '[data-nv-test="session-status"]');
  const progressEl = element<HTMLElement>(root, '[data-nv-test="progress"]');
  const nextButton = element<HTMLButtonElement>(root, '[data-nv-test="next"]');
  const finishButton = element<HTMLButtonElement>(root, '[data-nv-test="finish"]');
  const downloadButton = element<HTMLButtonElement>(root, '[data-nv-test="download"]');
  const showButton = element<HTMLButtonElement>(root, '[data-nv-test="show"]');
  const newButton = element<HTMLButtonElement>(root, '[data-nv-test="new"]');
  const jsonTextarea = element<HTMLTextAreaElement>(root, '[data-nv-test="json"]');
  const copyButton = element<HTMLButtonElement>(root, '[data-nv-test="copy"]');
  const jsonDownloadButton = element<HTMLButtonElement>(root, '[data-nv-test="json-download"]');
  const copyStatus = element<HTMLElement>(root, '[data-nv-test="copy-status"]');

  function setVisible(target: HTMLElement, visible: boolean): void {
    target.style.display = visible ? 'grid' : 'none';
  }

  function update(): void {
    const session = testLog.getSession();
    const now = Date.now();
    sessionIdEl.textContent = session?.id ?? '—';
    if (document.activeElement !== whoInput) whoInput.value = session?.who ?? '';
    sessionStatusEl.textContent = session
      ? `Сессия ${session.endedAt === null ? 'идёт' : 'завершена'} · сессий в логе: ${testLog.getSessions().length}`
      : 'Сессия не создана';

    progressEl.replaceChildren();
    for (const levelId of TEST_SEQUENCE) {
      const attempts = session?.attempts.filter((attempt) => attempt.levelId === levelId) ?? [];
      const latest = attempts[attempts.length - 1];
      const row = document.createElement('div');
      row.className = 'nv-test-level';
      const name = document.createElement('div');
      name.className = 'nv-test-level-name';
      name.textContent = latest?.title ? `${levelId} · ${latest.title}` : levelId;
      const meta = document.createElement('div');
      meta.className = 'nv-test-level-meta';
      meta.textContent = attemptSummary(latest, attempts.length, now);
      row.append(name, meta);
      progressEl.append(row);
    }

    const ended = !session || session.endedAt !== null;
    const nextLevel = testLog.nextAfterLastAttempt();
    nextButton.disabled = ended || nextLevel === null;
    nextButton.title = nextLevel ? `Открыть ${nextLevel}` : 'Уровни теста пройдены';
    finishButton.disabled = ended;
  }

  function closeOverlays(): void {
    setVisible(overlay, false);
    setVisible(jsonOverlay, false);
  }

  root.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') closeOverlays();
  });

  element<HTMLButtonElement>(root, '[data-nv-test="toggle"]').addEventListener('click', () => {
    update();
    setVisible(overlay, true);
  });
  element<HTMLButtonElement>(root, '[data-nv-test="close"]').addEventListener('click', closeOverlays);
  element<HTMLButtonElement>(root, '[data-nv-test="json-close"]').addEventListener('click', () => setVisible(jsonOverlay, false));

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) setVisible(overlay, false);
  });
  jsonOverlay.addEventListener('click', (event) => {
    if (event.target === jsonOverlay) setVisible(jsonOverlay, false);
  });

  whoInput.addEventListener('input', () => {
    testLog.setWho(whoInput.value);
  });
  whoInput.addEventListener('blur', () => {
    update();
  });

  nextButton.addEventListener('click', () => {
    const session = testLog.getSession();
    if (!session || session.endedAt !== null) return;
    const nextLevel = testLog.nextAfterLastAttempt();
    if (!nextLevel) return;
    if (testLog.getActiveAttempt()) testLog.skipActiveAttempt();
    closeOverlays();
    handlers.startLevel(nextLevel);
  });

  finishButton.addEventListener('click', () => {
    testLog.finishSession();
    update();
  });

  downloadButton.addEventListener('click', () => {
    downloadJson(testLog.exportJson());
  });

  showButton.addEventListener('click', () => {
    jsonTextarea.value = testLog.exportJson();
    copyStatus.textContent = '';
    setVisible(overlay, false);
    setVisible(jsonOverlay, true);
  });

  jsonDownloadButton.addEventListener('click', () => {
    downloadJson(jsonTextarea.value || testLog.exportJson());
  });

  copyButton.addEventListener('click', () => {
    const text = jsonTextarea.value;
    jsonTextarea.focus();
    jsonTextarea.select();
    void (async () => {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text);
          copyStatus.textContent = 'JSON скопирован в буфер обмена.';
          return;
        }
      } catch {
        // Доступ к буферу может быть запрещён — ниже запасной вариант.
      }
      try {
        const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
        copyStatus.textContent = copied
          ? 'JSON скопирован в буфер обмена.'
          : 'Автокопирование не сработало: текст выделен, скопируйте вручную.';
      } catch {
        copyStatus.textContent = 'Автокопирование не сработало: текст выделен, скопируйте вручную.';
      }
    })();
  });

  newButton.addEventListener('click', () => {
    const session = testLog.getSession();
    const active = session !== null && session.endedAt === null;
    if (active && session.attempts.length > 0) {
      const confirmed = window.confirm(
        'Начать нового участника? Текущая сессия завершится, лог останется в браузере — выгрузите JSON.',
      );
      if (!confirmed) return;
    }
    testLog.newSession(null);
    closeOverlays();
    handlers.startLevel(TEST_SEQUENCE[0]);
  });

  testLog.subscribe(update);
  window.setInterval(() => {
    if (overlay.style.display !== 'none') update();
  }, 1000);
  update();

  // Кнопка «ТЕСТ» не должна закрывать заголовок уровня. Ставим её в левую поле-рамку
  // (на телефоне там чёрное поле), а если её нет — в свободную полосу под шапкой (12 % высоты).
  const toggle = element<HTMLButtonElement>(root, '[data-nv-test="toggle"]');
  const positionToggle = (): void => {
    const canvas = document.querySelector<HTMLCanvasElement>('#game canvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.left >= 44) {
      toggle.style.left = `${Math.max(4, rect.left - 40)}px`;
      toggle.style.top = `${Math.max(4, rect.top + rect.height * 0.48)}px`;
    } else {
      toggle.style.left = `${Math.max(0, rect.left)}px`;
      toggle.style.top = `${Math.max(0, rect.top + rect.height * 0.12)}px`;
    }
  };
  positionToggle();
  window.setTimeout(positionToggle, 250);
  // Canvas Phaser может появиться чуть позже первого кадра — подстрахуемся на старте.
  const settleTimer = window.setInterval(positionToggle, 400);
  window.setTimeout(() => window.clearInterval(settleTimer), 4000);
  window.addEventListener('resize', positionToggle);
  window.addEventListener('orientationchange', positionToggle);
}
