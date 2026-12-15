import { nativeStyleSampler } from './native-style-sampler.ts';

const TOOLTIP_ID = 'ha-native-tooltip';
const STYLE_ID = 'ha-native-tooltip-style';
const TARGET_SELECTOR = '[data-ha-tooltip-target]';

const TOOLTIP_CSS = `
#${TOOLTIP_ID} {
  position: fixed;
  z-index: 2147482600;
  padding: var(--ha-ntip-pad, 5px 11px);
  border-radius: var(--ha-ntip-radius, 9999px);
  font-size: var(--ha-ntip-size, 12px);
  font-weight: var(--ha-ntip-weight, 400);
  line-height: var(--ha-ntip-line, 16px);
  /* Centering near the right edge must not shrink the measured tooltip. */
  width: max-content;
  max-width: min(320px, calc(100vw - 16px));
  box-sizing: border-box;
  overflow-wrap: anywhere;
  pointer-events: none;
  background: var(--ha-ntip-bg, rgb(255, 255, 255));
  -webkit-backdrop-filter: var(--ha-ntip-blur, blur(16px));
  backdrop-filter: var(--ha-ntip-blur, blur(16px));
  color: var(--ha-ntip-color, rgb(10, 10, 12));
  border: var(--ha-ntip-border, 1px solid rgba(10, 10, 12, 0.08));
  box-shadow: var(--ha-ntip-shadow, rgba(10, 10, 12, 0.08) 0px 6px 18px -4px, rgba(10, 10, 12, 0.04) 0px 2px 6px -1px);
  opacity: 0;
  transform: translate(-50%, 3px);
  transition: opacity 120ms ease, transform 120ms ease;
}
#${TOOLTIP_ID}[data-visible="true"] {
  opacity: 1;
  transform: translate(-50%, 0);
}
html[data-ha-color-scheme="dark"] #${TOOLTIP_ID} {
  background: var(--ha-ntip-bg, rgb(36, 37, 42));
  color: var(--ha-ntip-color, rgb(244, 245, 250));
  border: var(--ha-ntip-border, 1px solid rgba(255, 255, 255, 0.10));
  box-shadow: var(--ha-ntip-shadow, rgba(0, 0, 0, 0.42) 0px 8px 22px -4px, rgba(0, 0, 0, 0.24) 0px 2px 6px -1px);
}
`;

let activeAnchor: HTMLElement | null = null;
let feedbackAnchor: HTMLElement | null = null;
let showTimer: ReturnType<typeof setTimeout> | null = null;
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
let removalObserver: MutationObserver | null = null;
let dismissCleanup: (() => void) | null = null;

function getTooltip(): HTMLElement {
  const existing = document.getElementById(TOOLTIP_ID);
  if (existing) return existing;

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = TOOLTIP_CSS;
  document.head.appendChild(style);

  const tip = document.createElement('div');
  tip.id = TOOLTIP_ID;
  tip.setAttribute('role', 'tooltip');
  tip.setAttribute('data-ha-ignore', 'true');
  document.body.appendChild(tip);
  return tip;
}

function attachDismissListeners(anchor: HTMLElement): void {
  dismissCleanup?.();
  const onPointerDown = (event: PointerEvent) => {
    if (event.target instanceof Node && anchor.contains(event.target)) return;
    hideTooltip(anchor, true);
  };
  const onScrollOrWheel = () => hideTooltip(anchor, true);
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('scroll', onScrollOrWheel, { capture: true, passive: true });
  window.addEventListener('wheel', onScrollOrWheel, { capture: true, passive: true });
  dismissCleanup = () => {
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('scroll', onScrollOrWheel, true);
    window.removeEventListener('wheel', onScrollOrWheel, true);
    dismissCleanup = null;
  };
}

function renderTooltip(anchor: HTMLElement, text: string): void {
  const tip = getTooltip();
  nativeStyleSampler.applyTooltipMetrics(tip);
  tip.textContent = text;

  const rect = anchor.getBoundingClientRect();
  const halfWidth = tip.offsetWidth / 2;
  const left = Math.max(8 + halfWidth, Math.min(window.innerWidth - halfWidth - 8, rect.left + rect.width / 2));
  const above = rect.top - tip.offsetHeight - 7;
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(above >= 8 ? above : rect.bottom + 7)}px`;
  tip.setAttribute('aria-hidden', 'false');
  tip.setAttribute('data-visible', 'true');

  attachDismissListeners(anchor);
  removalObserver?.disconnect();
  removalObserver = new MutationObserver(() => {
    if (!anchor.isConnected) hideTooltip(anchor, true);
  });
  removalObserver.observe(document.body, { childList: true, subtree: true });
}

function hideTooltip(anchor: HTMLElement, force = false): void {
  if (activeAnchor !== anchor) return;
  if (!force && feedbackAnchor === anchor) return;
  activeAnchor = null;
  if (feedbackAnchor === anchor) {
    feedbackAnchor = null;
    if (feedbackTimer !== null) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
  }
  dismissCleanup?.();
  removalObserver?.disconnect();
  removalObserver = null;
  if (showTimer !== null) {
    clearTimeout(showTimer);
    showTimer = null;
  }
  const tip = document.getElementById(TOOLTIP_ID);
  tip?.setAttribute('data-visible', 'false');
  tip?.setAttribute('aria-hidden', 'true');
}

function scheduleTooltip(anchor: HTMLElement, delay: number, label?: string): void {
  if (feedbackAnchor === anchor) return;
  if (activeAnchor) hideTooltip(activeAnchor, true);
  activeAnchor = anchor;
  showTimer = setTimeout(() => {
    showTimer = null;
    const text = label ?? anchor.getAttribute('aria-label');
    if (!anchor.isConnected || !text) {
      hideTooltip(anchor, true);
      return;
    }
    renderTooltip(anchor, text);
  }, delay);
}

export function showNativeTooltipFeedback(anchor: HTMLElement, text: string, durationMs = 2200): void {
  if (!anchor.isConnected || !text) return;
  if (activeAnchor) hideTooltip(activeAnchor, true);
  activeAnchor = anchor;
  feedbackAnchor = anchor;
  renderTooltip(anchor, text);
  feedbackTimer = setTimeout(() => {
    feedbackTimer = null;
    hideTooltip(anchor, true);
  }, durationMs);
}

function findTooltipTarget(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest(TARGET_SELECTOR) : null;
}

export function bindNativeTooltip(anchor: HTMLElement, label?: string): void {
  anchor.setAttribute('data-ha-tooltip-target', '');
  const hide = () => hideTooltip(anchor);
  anchor.addEventListener('pointerover', (event) => {
    if (findTooltipTarget(event.target) === anchor && findTooltipTarget(event.relatedTarget) !== anchor) {
      scheduleTooltip(anchor, 380, label);
    }
  });
  anchor.addEventListener('pointerout', (event) => {
    if (findTooltipTarget(event.relatedTarget) !== anchor) hide();
  });
  anchor.addEventListener('focus', () => scheduleTooltip(anchor, 220, label));
  anchor.addEventListener('blur', hide);
  anchor.addEventListener('click', hide);
  anchor.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideTooltip(anchor, true);
  });
}
