import type { FocusOptions, InteractionEvent, NormRect } from '../shared/types';

const SOURCE_MAIN = 'EGO_RECORDER_MAIN';
const SOURCE_BRIDGE = 'EGO_RECORDER_BRIDGE';

const ALLOWED_PAGE_ACTIONS = new Set([
  'getStatus',
  'configure',
  'start',
  'pause',
  'resume',
  'stop',
  'focus',
  'resetZoom',
  'caption',
  'mark',
  'getTimeline',
  'exportVideo',
  'exportGif',
  'openStudio',
]);

const SENSITIVE_ATTR_RE =
  /password|passwd|pwd|secret|token|apikey|api_key|access_key|private|cvv|cvc|ssn|credit|card-number|one-time-code/i;

let eventCounter = 0;
let lastClickAt = 0;
let lastInputAt = 0;
let lastMoveAt = 0;
let lastSelectionText = '';

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function getViewportSize(): { vw: number; vh: number } {
  return {
    vw: Math.max(1, document.documentElement.clientWidth || window.innerWidth || 1),
    vh: Math.max(1, document.documentElement.clientHeight || window.innerHeight || 1),
  };
}

function toNormRect(rect: DOMRect): NormRect {
  const { vw, vh } = getViewportSize();
  return {
    x: clamp01(rect.left / vw),
    y: clamp01(rect.top / vh),
    width: clamp01(rect.width / vw),
    height: clamp01(rect.height / vh),
  };
}

/**
 * Detects password, OTP, credit-card, API-key, or explicitly marked private elements (P0-2).
 */
function isSensitiveElement(el: Element | null): boolean {
  if (!el) return false;
  if (el.closest('[data-ego-private], [data-wosix-private]')) return true;
  if (el instanceof HTMLInputElement) {
    if (el.type === 'password') return true;
    const ac = el.getAttribute('autocomplete') || '';
    if (SENSITIVE_ATTR_RE.test(ac)) return true;
    const nameId = `${el.name || ''} ${el.id || ''} ${el.placeholder || ''} ${el.getAttribute('aria-label') || ''}`;
    if (SENSITIVE_ATTR_RE.test(nameId)) return true;
  }
  if (el instanceof HTMLTextAreaElement) {
    const nameId = `${el.name || ''} ${el.id || ''} ${el.placeholder || ''}`;
    if (SENSITIVE_ATTR_RE.test(nameId)) return true;
  }
  return false;
}

function getInputVisualRect(el: HTMLElement): DOMRect {
  const rect = el.getBoundingClientRect();
  const parent = el.parentElement;
  if (!parent || parent === document.body || parent === document.documentElement) {
    return rect;
  }
  const pRect = parent.getBoundingClientRect();
  const heightDiff = pRect.height - rect.height;
  const widthDiff = pRect.width - rect.width;
  if (heightDiff >= 0 && heightDiff <= 10 && widthDiff >= 0 && widthDiff <= 120) {
    const style = window.getComputedStyle(parent);
    const hasVisualFrame =
      parseFloat(style.borderTopWidth) > 0 ||
      parseFloat(style.borderBottomWidth) > 0 ||
      (style.backgroundColor &&
        style.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
        style.backgroundColor !== 'transparent');
    if (hasVisualFrame) {
      return pRect;
    }
  }
  return rect;
}

function describeElement(el: Element | null): string {
  if (!el) return '';
  if (isSensitiveElement(el)) return '[敏感输入]';
  const htmlEl = el as HTMLElement;
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria.slice(0, 60);
  const title = el.getAttribute('title')?.trim();
  if (title) return title.slice(0, 60);
  const placeholder = (el as HTMLInputElement).placeholder?.trim();
  if (placeholder) return placeholder.slice(0, 60);
  const text = htmlEl.innerText?.trim() || el.textContent?.trim() || '';
  if (text) return text.replace(/\s+/g, ' ').slice(0, 60);
  const id = el.id ? `#${el.id}` : '';
  return `${el.tagName.toLowerCase()}${id}`;
}

function sendInteraction(partial: Omit<InteractionEvent, 'id' | 'timestampMs'>): void {
  const { vw, vh } = getViewportSize();
  const event: InteractionEvent = {
    id: `ev_${Date.now()}_${++eventCounter}`,
    timestampMs: Date.now(),
    viewportWidth: vw,
    viewportHeight: vh,
    ...partial,
  };
  try {
    chrome.runtime.sendMessage({ type: 'INTERACTION_EVENT', event }).catch(() => {
      // background might be idle
    });
  } catch {
    // extension context invalidated
  }
}

function resolveFocusTarget(
  target: string | { x: number; y: number },
  opts?: FocusOptions
): Omit<InteractionEvent, 'id' | 'timestampMs'> | null {
  const { vw, vh } = getViewportSize();
  if (typeof target === 'string') {
    const el = document.querySelector(target) as HTMLElement | null;
    if (!el) return null;
    const isInput = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
    const rect = isInput ? getInputVisualRect(el) : el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;
    const normRect = toNormRect(rect);
    const sensitive = isSensitiveElement(el);
    return {
      type: 'ai_focus',
      normX: clamp01(normRect.x + normRect.width / 2),
      normY: clamp01(normRect.y + normRect.height / 2),
      normRect: opts?.showRing === false ? undefined : normRect,
      label: sensitive ? '[敏感输入]' : opts?.label ?? describeElement(el),
      zoom: opts?.zoom,
      durationMs: opts?.durationMs,
      selector: target,
      viewportWidth: vw,
      viewportHeight: vh,
      sensitive,
    };
  }

  if (target && typeof target.x === 'number' && typeof target.y === 'number') {
    const nx = target.x > 1 ? target.x / vw : target.x;
    const ny = target.y > 1 ? target.y / vh : target.y;
    return {
      type: 'ai_focus',
      normX: clamp01(nx),
      normY: clamp01(ny),
      label: opts?.label,
      zoom: opts?.zoom,
      durationMs: opts?.durationMs,
      viewportWidth: vw,
      viewportHeight: vh,
    };
  }
  return null;
}

// 1. Bridge MAIN <-> Background with strict action allowlist and same-origin targetOrigin (P0-1)
window.addEventListener('message', async (event: MessageEvent) => {
  if (event.source !== window || !event.data || event.data.source !== SOURCE_MAIN) {
    return;
  }

  const { requestId, action, payload } = event.data as {
    requestId: string;
    action: string;
    payload?: Record<string, unknown>;
  };

  const replyOrigin =
    window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*';

  if (typeof requestId !== 'string' || !ALLOWED_PAGE_ACTIONS.has(action)) {
    window.postMessage(
      {
        source: SOURCE_BRIDGE,
        requestId,
        response: { ok: false, state: 'idle', error: `Unsupported action: ${String(action)}` },
      },
      replyOrigin
    );
    return;
  }

  try {
    let response: unknown;
    if (action === 'focus') {
      const target = payload?.target as string | { x: number; y: number };
      const opts = payload?.opts as FocusOptions | undefined;
      const resolved = resolveFocusTarget(target, opts);
      if (!resolved) {
        response = {
          ok: false,
          state: 'idle',
          error: `Focus target not found: ${typeof target === 'string' ? target : JSON.stringify(target)}`,
        };
      } else {
        response = await chrome.runtime.sendMessage({
          type: 'AI_CONTROL',
          action: 'focus',
          payload: resolved,
        });
      }
    } else {
      response = await chrome.runtime.sendMessage({
        type: 'AI_CONTROL',
        action,
        payload,
      });
    }

    window.postMessage({ source: SOURCE_BRIDGE, requestId, response }, replyOrigin);
  } catch (err) {
    window.postMessage(
      {
        source: SOURCE_BRIDGE,
        requestId,
        error: err instanceof Error ? err.message : String(err),
      },
      replyOrigin
    );
  }
});

// 2. Throttled mouse/pointer move sampling (~25ms) for smooth cursor & trail
function handlePointerMove(e: MouseEvent | PointerEvent): void {
  const now = performance.now();
  if (now - lastMoveAt < 25) return;
  lastMoveAt = now;
  const { vw, vh } = getViewportSize();
  sendInteraction({
    type: 'move',
    normX: clamp01(e.clientX / vw),
    normY: clamp01(e.clientY / vh),
  });
}

document.addEventListener('pointermove', handlePointerMove, { capture: true, passive: true });
document.addEventListener('mousemove', handlePointerMove, { capture: true, passive: true });

// 3. Smart DOM Interaction Detectors (read-only, privacy-redacted)
function handleClickLike(e: MouseEvent | PointerEvent): void {
  const now = Date.now();
  if (now - lastClickAt < 120) return;
  lastClickAt = now;

  const { vw, vh } = getViewportSize();
  const target = e.target as Element | null;
  const sensitive = isSensitiveElement(target);
  let normX = clamp01(e.clientX / vw);
  let normY = clamp01(e.clientY / vh);
  let normRect: NormRect | undefined;

  if (target && typeof target.getBoundingClientRect === 'function') {
    const rect = target.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      normRect = toNormRect(rect);
      if (e.clientX === 0 && e.clientY === 0) {
        normX = clamp01(normRect.x + normRect.width / 2);
        normY = clamp01(normRect.y + normRect.height / 2);
      }
    }
  }

  sendInteraction({
    type: 'click',
    normX,
    normY,
    normRect,
    label: describeElement(target),
    sensitive,
  });
}

document.addEventListener('pointerdown', handleClickLike, true);
document.addEventListener('click', handleClickLike, true);

function handleInputFocus(e: Event): void {
  const target = e.target as HTMLElement | null;
  if (!target) return;
  const tag = target.tagName;
  const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
  if (!isEditable) return;

  const now = Date.now();
  if (e.type === 'input' && now - lastInputAt < 200) return;
  lastInputAt = now;

  const rect = getInputVisualRect(target);
  if (rect.width === 0 && rect.height === 0) return;
  const normRect = toNormRect(rect);
  const sensitive = isSensitiveElement(target);

  sendInteraction({
    type: 'input',
    normX: clamp01(normRect.x + normRect.width / 2),
    normY: clamp01(normRect.y + normRect.height / 2),
    normRect,
    label: describeElement(target),
    sensitive,
  });
}

document.addEventListener('focusin', handleInputFocus, true);
document.addEventListener('input', handleInputFocus, true);

document.addEventListener(
  'change',
  (e: Event) => {
    const target = e.target as HTMLSelectElement | HTMLInputElement | null;
    if (!target || target.tagName !== 'SELECT') return;
    const rect = target.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    const normRect = toNormRect(rect);
    const sensitive = isSensitiveElement(target);
    const selectedText = sensitive
      ? '[敏感选择]'
      : target instanceof HTMLSelectElement && target.selectedOptions[0]
        ? target.selectedOptions[0].textContent?.trim()
        : target.value;
    sendInteraction({
      type: 'select',
      normX: clamp01(normRect.x + normRect.width / 2),
      normY: clamp01(normRect.y + normRect.height / 2),
      normRect,
      label: selectedText ? `Select: ${selectedText.slice(0, 40)}` : describeElement(target),
      sensitive,
    });
  },
  true
);

let selectionTimer: number | null = null;
document.addEventListener('selectionchange', () => {
  if (selectionTimer !== null) window.clearTimeout(selectionTimer);
  selectionTimer = window.setTimeout(() => {
    if (isSensitiveElement(document.activeElement)) {
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      lastSelectionText = '';
      return;
    }
    const anchorEl =
      sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement ?? null;
    if (isSensitiveElement(anchorEl)) return;

    const text = sel.toString().trim();
    if (text.length < 2 || text === lastSelectionText) return;
    lastSelectionText = text;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    const normRect = toNormRect(rect);
    sendInteraction({
      type: 'select',
      normX: clamp01(normRect.x + normRect.width / 2),
      normY: clamp01(normRect.y + normRect.height / 2),
      normRect,
      label: `Highlight: ${text.slice(0, 40)}`,
    });
  }, 180);
});
