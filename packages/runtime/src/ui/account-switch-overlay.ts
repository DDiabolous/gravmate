import { BACKDROP_ID, THEME_BACKDROP_GRADIENTS } from './appearance-backdrop.ts';

export const OVERLAY_ID = 'ha-account-switch-overlay';
const ANTIGRAVITY_LOGO_PATH =
  'M144.248 149.062C151.748 154.688 162.998 150.938 152.685 140.625C121.748 110.625 128.31 28.125 89.8727 28.125C51.4352 28.125 57.9977 110.625 27.0602 140.625C15.8102 151.875 27.9977 154.688 35.4977 149.062C64.5602 129.375 62.6852 94.6875 89.8727 94.6875C117.06 94.6875 115.185 129.375 144.248 149.062Z';

export const SWITCH_OVERLAY_CSS = `
#${OVERLAY_ID} {
  position: fixed;
  inset: 0;
  z-index: 2147483640;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: rgba(255, 255, 255, 0.82);
  backdrop-filter: blur(22px) saturate(140%);
  -webkit-backdrop-filter: blur(22px) saturate(140%);
  color: #0a0a0c;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", system-ui, sans-serif;
  user-select: none;
  opacity: 0;
  transition: opacity 260ms cubic-bezier(0.22, 1, 0.36, 1), transform 360ms cubic-bezier(0.22, 1, 0.36, 1), filter 360ms cubic-bezier(0.22, 1, 0.36, 1);
}
html[data-ha-color-scheme="dark"] #${OVERLAY_ID} {
  background-color: rgba(9, 11, 14, 0.82);
  color: #f8fafc;
}
${Object.entries(THEME_BACKDROP_GRADIENTS).map(([theme, gradients]) => `
#${OVERLAY_ID}[data-theme="${theme}"] { background-image: ${gradients.light}; }
html[data-ha-color-scheme="dark"] #${OVERLAY_ID}[data-theme="${theme}"] { background-image: ${gradients.dark}; }
`).join('')}
#${OVERLAY_ID}[data-theme="image"] {
  background-image: linear-gradient(155deg, color-mix(in srgb, var(--ha-switch-tint) 30%, transparent), transparent);
}
#${OVERLAY_ID}[data-visible="true"] {
  opacity: 1;
}
#${OVERLAY_ID}[data-leaving="true"] {
  opacity: 0;
  transform: scale(1.04);
  filter: blur(10px);
  pointer-events: none;
}
#${OVERLAY_ID} .ha-sw-ambient {
  position: fixed;
  inset: -20%;
  pointer-events: none;
  filter: blur(52px);
  animation: ha-sw-drift 6.5s ease-in-out infinite alternate;
}
#${OVERLAY_ID}[data-theme="forest"] .ha-sw-ambient {
  background:
    radial-gradient(44% 38% at 34% 40%, rgba(16, 185, 129, 0.22), transparent 72%),
    radial-gradient(40% 36% at 66% 56%, rgba(20, 184, 166, 0.18), transparent 72%);
}
#${OVERLAY_ID}[data-theme="aurora"] .ha-sw-ambient {
  background:
    radial-gradient(44% 38% at 34% 40%, rgba(56, 189, 248, 0.24), transparent 72%),
    radial-gradient(40% 36% at 66% 56%, rgba(129, 140, 248, 0.22), transparent 72%);
}
#${OVERLAY_ID}[data-theme="sakura"] .ha-sw-ambient {
  background:
    radial-gradient(46% 40% at 32% 38%, rgba(244, 114, 182, 0.15), transparent 74%),
    radial-gradient(42% 38% at 68% 54%, rgba(253, 164, 175, 0.14), transparent 74%);
}
html[data-ha-color-scheme="dark"] #${OVERLAY_ID}[data-theme="sakura"] .ha-sw-ambient {
  background:
    radial-gradient(46% 40% at 32% 38%, rgba(244, 114, 182, 0.24), transparent 74%),
    radial-gradient(42% 38% at 68% 54%, rgba(251, 113, 133, 0.19), transparent 74%);
}
#${OVERLAY_ID}[data-theme="amber"] .ha-sw-ambient {
  background:
    radial-gradient(44% 38% at 34% 40%, rgba(245, 158, 11, 0.24), transparent 72%),
    radial-gradient(40% 36% at 66% 56%, rgba(251, 146, 60, 0.2), transparent 72%);
}
#${OVERLAY_ID}[data-theme="gemini"] .ha-sw-ambient {
  background:
    radial-gradient(44% 38% at 44% 44%, rgba(124, 140, 255, 0.24), transparent 72%),
    radial-gradient(36% 36% at 62% 58%, rgba(244, 114, 208, 0.2), transparent 70%),
    radial-gradient(32% 32% at 34% 58%, rgba(245, 185, 81, 0.16), transparent 70%);
}
#${OVERLAY_ID} .ha-sw-stage {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 18px;
}
#${OVERLAY_ID} .ha-sw-emblem {
  position: relative;
  width: 112px;
  height: 112px;
  display: flex;
  align-items: center;
  justify-content: center;
}
#${OVERLAY_ID} .ha-sw-logo {
  width: 50px;
  height: 50px;
  position: relative;
  z-index: 2;
  opacity: 0.94;
  animation: ha-sw-float 3.2s ease-in-out infinite;
}
#${OVERLAY_ID}[data-theme="forest"] .ha-sw-logo { filter: drop-shadow(0 6px 20px rgba(16, 185, 129, 0.36)); }
#${OVERLAY_ID}[data-theme="aurora"] .ha-sw-logo { filter: drop-shadow(0 6px 20px rgba(56, 189, 248, 0.36)); }
#${OVERLAY_ID}[data-theme="amber"] .ha-sw-logo { filter: drop-shadow(0 6px 20px rgba(245, 158, 11, 0.38)); }
#${OVERLAY_ID}[data-theme="gemini"] .ha-sw-logo { filter: drop-shadow(0 6px 22px rgba(168, 139, 250, 0.42)); }
#${OVERLAY_ID}[data-theme="sakura"] .ha-sw-emblem { width: 96px; height: 96px; }
#${OVERLAY_ID}[data-theme="sakura"] .ha-sw-logo {
  width: 52px;
  height: 52px;
  filter: drop-shadow(0 6px 20px rgba(244, 114, 182, 0.38));
}

/* Pulse rings */
#${OVERLAY_ID} .ha-sw-ring {
  position: absolute;
  inset: 6px;
  border-radius: 50%;
  border: 1.5px solid rgba(52, 211, 153, 0.36);
  animation: ha-sw-ring-pulse 2.4s cubic-bezier(0.16, 1, 0.3, 1) infinite;
}
#${OVERLAY_ID} .ha-sw-ring.r2 {
  animation-delay: 0.85s;
}
#${OVERLAY_ID}[data-theme="aurora"] .ha-sw-ring { border-color: rgba(125, 211, 252, 0.38); }
#${OVERLAY_ID}[data-theme="aurora"] .ha-sw-ring.r2 { border-color: rgba(165, 180, 252, 0.32); }
#${OVERLAY_ID}[data-theme="sakura"] .ha-sw-ring { border-color: rgba(249, 168, 212, 0.34); }
#${OVERLAY_ID}[data-theme="sakura"] .ha-sw-ring.r2 { border-color: rgba(253, 164, 175, 0.28); }
#${OVERLAY_ID}[data-theme="amber"] .ha-sw-ring { border-color: rgba(251, 191, 36, 0.38); }
#${OVERLAY_ID}[data-theme="amber"] .ha-sw-ring.r2 { border-color: rgba(251, 146, 60, 0.3); }

/* Orbit tracks (orbit / gemini) */
#${OVERLAY_ID} .ha-sw-track {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 1.25px solid color-mix(in srgb, currentColor 16%, transparent);
  animation: ha-sw-spin 3.4s linear infinite;
}
#${OVERLAY_ID} .ha-sw-track::after {
  content: '';
  position: absolute;
  top: -3.5px;
  left: 50%;
  width: 7px;
  height: 7px;
  margin-left: -3.5px;
  border-radius: 50%;
  background: #60a5fa;
  box-shadow: 0 0 12px #60a5fa;
}
#${OVERLAY_ID} .ha-sw-track.t2 {
  inset: 14px;
  border-style: dashed;
  border-color: rgba(192, 132, 252, 0.3);
  animation-duration: 4.8s;
  animation-direction: reverse;
}
#${OVERLAY_ID} .ha-sw-track.t2::after {
  width: 5px;
  height: 5px;
  top: -2.5px;
  margin-left: -2.5px;
  background: #c084fc;
  box-shadow: 0 0 10px #c084fc;
}
#${OVERLAY_ID}[data-theme="gemini"] .ha-sw-track {
  border-color: rgba(245, 185, 81, 0.45);
}
#${OVERLAY_ID}[data-theme="gemini"] .ha-sw-track::after {
  background: #f5b951;
  box-shadow: 0 0 14px #f5b951;
}
#${OVERLAY_ID}[data-theme="gemini"] .ha-sw-track.t2 {
  border-color: rgba(244, 114, 208, 0.45);
}
#${OVERLAY_ID}[data-theme="gemini"] .ha-sw-track.t2::after {
  background: #f472d0;
  box-shadow: 0 0 14px #f472d0;
}

/* Prism halo disc (default / prism / image) */
#${OVERLAY_ID} .ha-sw-halo {
  position: absolute;
  inset: 4px;
  border-radius: 50%;
  background: conic-gradient(from 0deg, #38bdf8, #818cf8, #c084fc, #f472b6, #38bdf8);
  filter: blur(14px);
  opacity: 0.46;
  animation: ha-sw-spin 2.6s linear infinite;
}
#${OVERLAY_ID}[data-theme="image"] .ha-sw-halo {
  --ha-sw-halo-tint: var(--ha-switch-tint, #818cf8);
  background: conic-gradient(var(--ha-sw-halo-tint), color-mix(in srgb, var(--ha-sw-halo-tint) 60%, white), var(--ha-sw-halo-tint));
}
#${OVERLAY_ID} .ha-sw-disc {
  position: relative;
  z-index: 2;
  width: 78px;
  height: 78px;
  border-radius: 24px;
  background: rgba(255, 255, 255, 0.88);
  border: 1px solid rgba(15, 23, 42, 0.08);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
}
html[data-ha-color-scheme="dark"] #${OVERLAY_ID} .ha-sw-disc {
  background: rgba(15, 17, 23, 0.86);
  border-color: rgba(255, 255, 255, 0.14);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
}
#${OVERLAY_ID} .ha-sw-profile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  max-width: min(320px, calc(100vw - 32px));
}
#${OVERLAY_ID} .ha-sw-avatar {
  position: relative;
  z-index: 2;
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: color-mix(in srgb, currentColor 10%, transparent);
  box-shadow:
    0 0 0 2px color-mix(in srgb, currentColor 14%, transparent),
    0 10px 26px rgba(0, 0, 0, 0.24);
  font-size: 25px;
  font-weight: 600;
}
#${OVERLAY_ID} .ha-sw-avatar-image {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background-position: center;
  background-size: cover;
}
#${OVERLAY_ID} .ha-sw-avatar-placeholder {
  display: none;
  width: 28px;
  height: 28px;
  opacity: 0.65;
}
#${OVERLAY_ID} .ha-sw-avatar-initial:empty + .ha-sw-avatar-placeholder { display: block; }
#${OVERLAY_ID} .ha-sw-avatar .ha-plan-pill {
  position: absolute;
  bottom: -7px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 3;
  text-transform: uppercase;
}
#${OVERLAY_ID} .ha-sw-avatar .ha-plan-pill:empty,
#${OVERLAY_ID} .ha-sw-name:empty { display: none; }
#${OVERLAY_ID} .ha-sw-name {
  font-size: 14px;
  font-weight: 500;
  letter-spacing: 0.015em;
  opacity: 0.88;
  text-align: center;
  max-width: min(320px, calc(100vw - 32px));
  overflow-wrap: anywhere;
}
#${OVERLAY_ID} .ha-sw-disc .ha-sw-logo {
  width: 42px;
  height: 42px;
}
@keyframes ha-sw-drift {
  0% { transform: translate(-2%, -1.5%) scale(1); }
  100% { transform: translate(2%, 1.5%) scale(1.06); }
}
@keyframes ha-sw-ring-pulse {
  0% { transform: scale(0.76); opacity: 0.65; }
  100% { transform: scale(1.42); opacity: 0; }
}
@keyframes ha-sw-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
}
@keyframes ha-sw-spin {
  to { transform: rotate(360deg); }
}
`;

export const SHARED_PLAN_PILL_CSS = `
.ha-plan-pill {
  position: relative;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 15px;
  box-sizing: border-box;
  font-size: 8.5px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid rgba(24, 24, 27, 0.12);
  background: linear-gradient(180deg, #2c2c30 0%, #18181b 100%);
  color: #f4f4f5;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.14),
    0 1px 2px rgba(0, 0, 0, 0.12);
  flex-shrink: 0;
}
html[data-ha-color-scheme="dark"] .ha-plan-pill {
  border-color: rgba(255, 255, 255, 0.18);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.07) 100%);
  color: #e4e4e7;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.16),
    0 1px 2px rgba(0, 0, 0, 0.25);
}
.ha-plan-pill[data-plan="ultra"] {
  border-color: rgba(232, 195, 114, 0.52);
  background: linear-gradient(145deg, #1d1a16 0%, #2d2417 55%, #141210 100%);
  color: #edd08a;
  letter-spacing: 0.10em;
  padding: 0 5.5px;
  text-shadow: 0 0.5px 1px rgba(0, 0, 0, 0.55);
  box-shadow:
    inset 0 1px 0 rgba(254, 240, 188, 0.22),
    0 1px 2.5px rgba(0, 0, 0, 0.22);
}
html[data-ha-color-scheme="dark"] .ha-plan-pill[data-plan="ultra"] {
  border-color: rgba(242, 204, 118, 0.60);
  box-shadow:
    inset 0 1px 0 rgba(254, 240, 188, 0.24),
    0 0 8px rgba(245, 158, 11, 0.18),
    0 1px 3px rgba(0, 0, 0, 0.35);
}
.ha-plan-pill[data-plan="ultra"]::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(
    112deg,
    transparent 22%,
    rgba(254, 243, 199, 0.34) 48%,
    rgba(255, 255, 255, 0.48) 52%,
    transparent 74%
  );
  transform: translateX(-140%);
  animation: ha-plan-ultra-shimmer 6s ease-in-out infinite;
}
@keyframes ha-plan-ultra-shimmer {
  0%, 72% { transform: translateX(-140%); }
  100% { transform: translateX(150%); }
}
@media (prefers-reduced-motion: reduce) {
  .ha-plan-pill[data-plan="ultra"]::after {
    animation: none;
    display: none;
  }
}
`;


export const SWITCH_ANIMATION_THEMES = ['forest', 'aurora', 'sakura', 'amber', 'orbit', 'gemini', 'prism', 'image'] as const;
export const ACCOUNT_SWITCH_EMAIL_PATTERN = /[^\s@]+@[^\s@]+/;
export const ACCOUNT_SWITCH_AVATAR_PATTERN = /^(?:https:\/\/(?:[a-z0-9-]+\.)*googleusercontent\.com\/[^"<>\s\\]*|data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+={0,2})$/i;

interface AccountSwitchProfile {
  name?: string;
  avatarUrl?: string;
  plan?: string;
  initial?: string;
}

export function sampleSwitchWallpaperTint(theme: string | null): string | undefined {
  if (theme !== 'image') return;
  const wallpaper = document.querySelector<HTMLImageElement>(`#${BACKDROP_ID} .ha-bg-wallpaper`);
  if (!wallpaper?.complete || !wallpaper.naturalWidth) return;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(wallpaper, 0, 0, 8, 8);
    const { data } = context.getImageData(0, 0, 8, 8);
    let red = 0, green = 0, blue = 0, weight = 0;
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3]!;
      red += data[i]! * alpha;
      green += data[i + 1]! * alpha;
      blue += data[i + 2]! * alpha;
      weight += alpha;
    }
    if (weight) return '#' + [red, green, blue].map((value) => Math.round(value / weight).toString(16).padStart(2, '0')).join('');
  } catch {
    // Keep the neutral fallback if an image cannot be sampled.
  }
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function accountSwitchOverlayMarkup(rawTheme: string | null, profile?: AccountSwitchProfile): string {
  const theme = SWITCH_ANIMATION_THEMES.find((item) => item === rawTheme) ?? 'prism';
  const hasRings = theme === 'forest' || theme === 'aurora' || theme === 'sakura' || theme === 'amber';
  const hasTracks = theme === 'orbit' || theme === 'gemini';
  const ambient = hasRings || theme === 'gemini' ? '<div class="ha-sw-ambient"></div>' : '';
  const center = profile
    ? accountSwitchAvatarMarkup(profile)
    : `<svg class="ha-sw-logo" viewBox="0 0 180 180" fill="none" aria-hidden="true"><path d="${ANTIGRAVITY_LOGO_PATH}" fill="currentColor"></path></svg>`;
  const emblem = hasRings
    ? `<div class="ha-sw-ring"></div><div class="ha-sw-ring r2"></div>${center}`
    : hasTracks
      ? `<div class="ha-sw-track"></div><div class="ha-sw-track t2"></div>${center}`
      : profile
        ? `<div class="ha-sw-halo"></div>${center}`
        : `<div class="ha-sw-halo"></div><div class="ha-sw-disc">${center}</div>`;
  const name = profile?.name ? `<span class="ha-sw-name">${escapeHtml(profile.name)}</span>` : '';
  return `<div id="${OVERLAY_ID}" data-theme="${theme}" data-ha-ignore="true">${ambient}<div class="ha-sw-stage"><div class="ha-sw-emblem">${emblem}</div>${name}</div></div>`;
}

function accountSwitchAvatarMarkup({ name = '', avatarUrl = '', plan = '', initial }: AccountSwitchProfile): string {
  const photo = avatarUrl.length <= 262144 && ACCOUNT_SWITCH_AVATAR_PATTERN.test(avatarUrl)
    ? `<span class="ha-sw-avatar-image" style="background-image:url(&quot;${escapeHtml(avatarUrl)}&quot;)"></span>` : '';
  const badge = plan ? `<span class="ha-plan-pill" data-plan="${escapeHtml(plan.toLowerCase())}">${escapeHtml(plan)}</span>` : '';
  return `<div class="ha-sw-avatar" aria-hidden="true">` +
    `<span class="ha-sw-avatar-initial">${escapeHtml(initial ?? (Array.from(name)[0] || '').toUpperCase())}</span>` +
    '<svg class="ha-sw-avatar-placeholder" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="8" r="3"/><path d="M5 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2"/></svg>' +
    `${photo}${badge}</div>`;
}
