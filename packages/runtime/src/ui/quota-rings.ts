import type { MainWorldQuotaGroup, MainWorldQuotaLimit } from '../bridge/main-world.ts';
import { formatPluginText } from '../locales/plugin-ui.ts';

const STYLE_ID = 'ha-quota-rings-style';
const TOOLTIP_ID = 'ha-quota-ring-tooltip';

const QUOTA_RINGS_CSS = `
.ha-qrings {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.ha-qrings[data-compact="true"] {
  gap: 5px;
}
.ha-qring {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: default;
  flex-shrink: 0;
  border-radius: 9999px;
  transition: transform 140ms ease;
}
.ha-qring:hover {
  transform: scale(1.06);
}
.ha-qring svg {
  display: block;
  overflow: visible;
}
.ha-qring .ha-qr-track {
  fill: none;
  stroke: color-mix(in srgb, currentColor 15%, transparent);
  stroke-width: 2.35;
  stroke-linecap: round;
}
.ha-qring .ha-qr-track[data-empty="true"] {
  stroke: color-mix(in srgb, currentColor 10%, transparent);
  stroke-dasharray: 2 3;
}
.ha-qring .ha-qr-track[data-depleted="true"] {
  stroke: color-mix(in srgb, #ef4444 34%, transparent);
}
.ha-qring .ha-qr-fill {
  fill: none;
  stroke-width: 2.35;
  stroke-linecap: round;
  stroke: color-mix(in srgb, currentColor 76%, transparent);
  transition: stroke-dasharray 240ms ease, stroke 180ms ease;
}
.ha-qring .ha-qr-fill[data-level="warn"] {
  stroke: #d97706;
}
html[data-ha-color-scheme="dark"] .ha-qring .ha-qr-fill[data-level="warn"] {
  stroke: #fbbf24;
}
.ha-qring .ha-qr-fill[data-level="danger"] {
  stroke: #dc2626;
}
html[data-ha-color-scheme="dark"] .ha-qring .ha-qr-fill[data-level="danger"] {
  stroke: #f87171;
}
.ha-qring .ha-qr-glyph {
  fill: currentColor;
  stroke: currentColor;
  opacity: 0.56;
  transition: opacity 140ms ease;
}
.ha-qring:hover .ha-qr-glyph {
  opacity: 0.88;
}
#${TOOLTIP_ID} {
  /* Matched 1:1 to composer-context.ts (#ha-usage-popover) native tokens */
  --ha-pop-bg: rgb(255 255 255);
  --ha-pop-fg: rgb(10 10 12);
  --ha-pop-border: rgb(10 10 12 / 6.7%);
  --ha-pop-highlight: rgb(255 255 255);
  --ha-pop-shadow: 0 14px 34px -10px rgb(10 10 12 / 6%), 0 2px 6px -1px rgb(10 10 12 / 2.4%);
  position: fixed;
  /* Above the account panel, below the theme backdrop so its tint also applies here. */
  z-index: 2147482001;
  pointer-events: none;
  min-width: 152px;
  padding: 9px 11px;
  border-radius: var(--nux-radius-md, 12px);
  border: 1px solid var(--border, var(--ha-pop-border));
  background: var(--card, var(--ha-pop-bg));
  color: var(--foreground, var(--ha-pop-fg));
  box-shadow: var(--shadow-md, var(--ha-pop-shadow));
  font-family: inherit;
  font-size: 12px;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
  opacity: 0;
  transform: translate(-50%, calc(-100% - 4px)) scale(0.97);
  transform-origin: bottom center;
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1),
              transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
  will-change: opacity, transform;
}
html[data-ha-color-scheme="dark"] #${TOOLTIP_ID} {
  --ha-pop-bg: rgb(19 19 23);
  --ha-pop-fg: rgb(255 255 255);
  --ha-pop-border: rgb(255 255 255 / 8.6%);
  --ha-pop-highlight: rgb(255 255 255 / 8.6%);
  --ha-pop-shadow: 0 20px 44px -12px rgb(0 0 0 / 37.6%), 0 3px 10px -2px rgb(0 0 0 / 27.5%);
}
body[data-agy-theme] #${TOOLTIP_ID} {
  background: var(--glass, var(--ha-pop-bg));
  border-color: var(--glass-border, var(--ha-pop-border));
  backdrop-filter: blur(20px) saturate(1.6);
  -webkit-backdrop-filter: blur(20px) saturate(1.6);
  box-shadow: inset 0 1px 0 var(--glass-highlight, var(--ha-pop-highlight)),
              var(--glass-shadow, var(--ha-pop-shadow));
}
@media (prefers-reduced-transparency: reduce) {
  body[data-agy-theme] #${TOOLTIP_ID} {
    background: var(--card, var(--ha-pop-bg));
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}
#${TOOLTIP_ID}[data-visible="true"] {
  opacity: 1;
  transform: translate(-50%, calc(-100% - 8px)) scale(1);
}
#${TOOLTIP_ID} .ha-qt-title {
  font-size: 11.5px;
  font-weight: 600;
  margin-bottom: 5px;
}
#${TOOLTIP_ID} .ha-qt-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 1.5px 0;
}
#${TOOLTIP_ID} .ha-qt-label {
  opacity: 0.58;
  white-space: nowrap;
}
#${TOOLTIP_ID} .ha-qt-val {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  white-space: nowrap;
}
#${TOOLTIP_ID} .ha-qt-pct {
  font-weight: 600;
}
#${TOOLTIP_ID} .ha-qt-pct[data-level="warn"] {
  color: #d97706;
}
html[data-ha-color-scheme="dark"] #${TOOLTIP_ID} .ha-qt-pct[data-level="warn"] {
  color: #fbbf24;
}
#${TOOLTIP_ID} .ha-qt-pct[data-level="danger"] {
  color: #dc2626;
}
html[data-ha-color-scheme="dark"] #${TOOLTIP_ID} .ha-qt-pct[data-level="danger"] {
  color: #f87171;
}
#${TOOLTIP_ID} .ha-qt-reset {
  font-size: 10px;
  opacity: 0.48;
}
`;

// Upper 100° arc (220° -> 320°, clockwise) & Lower 200° arc (190° -> 350°, counter-clockwise), ~1:2 ratio, r=10.5 around (14,14)
const TOP_ARC_D = 'M 5.96 7.25 A 10.5 10.5 0 0 1 22.04 7.25';
const BOTTOM_ARC_D = 'M 3.66 12.18 A 10.5 10.5 0 1 0 24.34 12.18';
const GEMINI_STAR_D =
  'M14 9.1 C14.55 12.05 15.95 13.45 18.9 14 C15.95 14.55 14.55 15.95 14 18.9 C13.45 15.95 12.05 14.55 9.1 14 C12.05 13.45 13.45 12.05 14 9.1 Z';

function formatCompactReset(resetAtMs: number | null | undefined): string {
  if (!resetAtMs || !Number.isFinite(resetAtMs)) return '';
  const remainingMs = resetAtMs - Date.now();
  if (remainingMs <= 0) return '';
  const totalMins = Math.max(1, Math.ceil(remainingMs / 60_000));
  const days = Math.floor(totalMins / 1440);
  const hours = Math.floor((totalMins % 1440) / 60);
  const mins = totalMins % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

function quotaLevel(pct: number): 'ok' | 'warn' | 'danger' {
  if (pct > 40) return 'ok';
  if (pct > 15) return 'warn';
  return 'danger';
}

export function ensureQuotaRingStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = QUOTA_RINGS_CSS;
  document.head.appendChild(style);
}

function showTooltip(
  anchor: HTMLElement,
  titleText: string,
  fiveHour: MainWorldQuotaLimit | null,
  weekly: MainWorldQuotaLimit | null,
  locale: string,
): void {
  if (typeof document === 'undefined' || !document.body) return;
  let tip = document.getElementById(TOOLTIP_ID);
  if (!tip) {
    tip = document.createElement('div');
    tip.id = TOOLTIP_ID;
    tip.setAttribute('role', 'tooltip');
    tip.setAttribute('data-ha-ignore', 'true');
    document.body.appendChild(tip);
  }
  tip.textContent = '';

  const title = document.createElement('div');
  title.className = 'ha-qt-title';
  title.textContent = titleText;
  tip.appendChild(title);

  const addRow = (labelKey: 'sidebar.quota.fiveHour' | 'sidebar.quota.weekly', limit: MainWorldQuotaLimit | null) => {
    const row = document.createElement('div');
    row.className = 'ha-qt-row';

    const lbl = document.createElement('span');
    lbl.className = 'ha-qt-label';
    lbl.textContent = formatPluginText(locale, labelKey);

    const val = document.createElement('span');
    val.className = 'ha-qt-val';

    const pct = document.createElement('span');
    pct.className = 'ha-qt-pct';
    if (limit) {
      pct.dataset.level = quotaLevel(limit.pctLeft);
      pct.textContent = `${limit.pctLeft}%`;
    } else {
      pct.style.opacity = '0.42';
      pct.textContent = '—';
    }
    val.appendChild(pct);

    const resetStr = formatCompactReset(limit?.resetAtMs);
    if (resetStr) {
      const reset = document.createElement('span');
      reset.className = 'ha-qt-reset';
      reset.textContent = resetStr;
      val.appendChild(reset);
    }

    row.append(lbl, val);
    tip!.appendChild(row);
  };

  addRow('sidebar.quota.fiveHour', fiveHour);
  addRow('sidebar.quota.weekly', weekly);

  const rect = anchor.getBoundingClientRect();
  const centerX = Math.max(90, Math.min(window.innerWidth - 90, rect.left + rect.width / 2));
  tip.style.left = `${centerX}px`;
  tip.style.top = `${rect.top}px`;
  tip.dataset.visible = 'true';
}

function hideTooltip(): void {
  const tip = document.getElementById(TOOLTIP_ID);
  if (tip) tip.dataset.visible = 'false';
}

function buildSingleRing(
  kind: 'gemini' | 'claude-gpt' | 'shared',
  group: MainWorldQuotaGroup | null,
  size: number,
  locale: string,
): HTMLSpanElement {
  const ns = 'http://www.w3.org/2000/svg';
  const wrap = document.createElement('span');
  wrap.className = 'ha-qring';
  // The detailed quota tooltip takes precedence over the containing card's hint.
  wrap.setAttribute('data-ha-tooltip-target', '');
  wrap.style.width = `${size}px`;
  wrap.style.height = `${size}px`;

  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 28 28');
  svg.setAttribute('aria-hidden', 'true');

  const appendArc = (d: string, limit: MainWorldQuotaLimit | null) => {
    const track = document.createElementNS(ns, 'path');
    track.setAttribute('class', 'ha-qr-track');
    track.setAttribute('d', d);
    track.setAttribute('pathLength', '100');
    if (!limit) {
      track.setAttribute('data-empty', 'true');
    } else if (limit.pctLeft <= 0) {
      track.setAttribute('data-depleted', 'true');
    }
    svg.appendChild(track);

    if (limit && limit.pctLeft > 0) {
      const fill = document.createElementNS(ns, 'path');
      fill.setAttribute('class', 'ha-qr-fill');
      fill.setAttribute('d', d);
      fill.setAttribute('pathLength', '100');
      fill.setAttribute('stroke-dasharray', `${Math.max(4, limit.pctLeft)} 100`);
      fill.setAttribute('data-level', quotaLevel(limit.pctLeft));
      svg.appendChild(fill);
    }
  };

  // Top arc = 5h quota, Bottom arc = Weekly quota
  const fiveHour = group?.fiveHour ?? null;
  const weekly = group?.weekly ?? null;
  appendArc(TOP_ARC_D, fiveHour);
  appendArc(BOTTOM_ARC_D, weekly);

  // Center brand glyph
  if (kind === 'gemini') {
    const star = document.createElementNS(ns, 'path');
    star.setAttribute('class', 'ha-qr-glyph');
    star.setAttribute('d', GEMINI_STAR_D);
    star.setAttribute('stroke', 'none');
    svg.appendChild(star);
  } else if (kind === 'claude-gpt') {
    // Claude 6-ray spark centered at (14, 14)
    const spark = document.createElementNS(ns, 'path');
    spark.setAttribute('class', 'ha-qr-glyph');
    spark.setAttribute('fill', 'none');
    spark.setAttribute('stroke-width', '1.45');
    spark.setAttribute('stroke-linecap', 'round');
    spark.setAttribute(
      'd',
      'M14 10.1 V17.9 M10.62 12.05 L17.38 15.95 M17.38 12.05 L10.62 15.95',
    );
    svg.appendChild(spark);
  } else {
    const glyph = document.createElementNS(ns, 'path');
    glyph.setAttribute('class', 'ha-qr-glyph');
    glyph.setAttribute('d', 'M10 10h3v3h-3z M15 10h3v3h-3z M10 15h3v3h-3z M15 15h3v3h-3z');
    glyph.setAttribute('stroke', 'none');
    svg.appendChild(glyph);
  }

  wrap.appendChild(svg);

  const titleText = kind === 'shared' ? group?.displayName || 'All Models' : kind === 'gemini' ? 'Gemini' : 'Claude / GPT';
  wrap.addEventListener('mouseenter', () => showTooltip(wrap, titleText, fiveHour, weekly, locale));
  wrap.addEventListener('mouseleave', hideTooltip);

  return wrap;
}

export function createSingleQuotaRing(
  kind: 'gemini' | 'claude-gpt' | 'shared',
  group: MainWorldQuotaGroup | null,
  options: { size?: number; locale: string },
): HTMLSpanElement {
  ensureQuotaRingStyles();
  return buildSingleRing(kind, group, options.size ?? 26, options.locale);
}

export function isSharedQuotaGroup(displayName?: string): boolean {
  return /^all\s+models$/i.test((displayName ?? '').trim());
}

export function createDualQuotaRings(
  groups: readonly MainWorldQuotaGroup[],
  options: { size?: number; compact?: boolean; locale: string },
): HTMLDivElement {
  ensureQuotaRingStyles();
  const container = document.createElement('div');
  container.className = 'ha-qrings';
  if (options.compact) container.dataset.compact = 'true';

  const size = options.size ?? (options.compact ? 22 : 26);
  const shared = groups.find((g) => isSharedQuotaGroup(g.displayName));
  if (shared) {
    container.append(buildSingleRing('shared', shared, size, options.locale));
    return container;
  }
  const gemini = groups.find((g) => g.id === 'gemini') ?? null;
  const claude = groups.find((g) => g.id === 'claude-gpt') ?? null;

  container.append(
    buildSingleRing('gemini', gemini, size, options.locale),
    buildSingleRing('claude-gpt', claude, size, options.locale),
  );
  return container;
}
