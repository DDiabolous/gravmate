import {
  GEMINI_SPLASH_PORTRAIT_DATA_URL,
  GEMINI_THEME_BG_DARK_DATA_URL,
  GEMINI_THEME_BG_LIGHT_DATA_URL,
} from '../assets/gemini-assets.ts';

export type StartupAnimationId =
  | 'default'
  | 'gemini'
  | 'custom-media'
  | 'aurora'
  | 'orbit'
  | 'forest'
  | 'amber'
  | 'prism'
  | 'minimal';
export type VisualThemeId =
  | 'default'
  | 'gemini'
  | 'aurora'
  | 'orbit'
  | 'forest'
  | 'amber'
  | 'image';
export type BuiltinThemeId = 'default' | 'gemini' | 'aurora' | 'orbit' | 'forest' | 'amber';
export type ComposerEffectId =
  | 'default'
  | 'starlight'
  | 'aurora'
  | 'orbit'
  | 'forest'
  | 'amber'
  | 'custom'
  | 'image';
export type PetMode = 'in-app' | 'desktop';
export type PetActivity = 'quiet' | 'normal' | 'lively';

export interface ThemeBubbleStyle {
  lightBg: string;
  lightText: string;
  lightBorder: string;
  lightShadow: string;
  darkBg: string;
  darkText: string;
  darkBorder: string;
  darkShadow: string;
  frameDataUrl?: string | null;
  frameSlice?: string;
  frameWidth?: number;
  badgeDataUrl?: string | null;
  badgeSize?: number;
}

export interface BuiltinThemeDefinition {
  id: BuiltinThemeId;
  swatch: string;
  splash: StartupAnimationId;
  background: VisualThemeId;
  ambientOrbs: boolean;
  composer: ComposerEffectId;
  bubble: ThemeBubbleStyle;
}

export const BUILTIN_THEME_IDS: readonly BuiltinThemeId[] = [
  'default',
  'gemini',
  'aurora',
  'orbit',
  'forest',
  'amber',
];

const GEMINI_STARLIGHT_BADGE_DATA_URL =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#F5B951"/><stop offset="52%" stop-color="#F472D0"/><stop offset="100%" stop-color="#7C8CFF"/>' +
      '</linearGradient></defs>' +
      '<path d="M12 1.5 L14.4 9.6 L22.5 12 L14.4 14.4 L12 22.5 L9.6 14.4 L1.5 12 L9.6 9.6 Z" fill="url(#g)" stroke="#ffffff" stroke-opacity="0.7" stroke-width="0.7"/>' +
      '<circle cx="18.8" cy="5.2" r="1.4" fill="#F5B951"/>' +
    '</svg>',
  );

export const BUILTIN_THEMES: Record<BuiltinThemeId, BuiltinThemeDefinition> = {
  default: {
    id: 'default',
    swatch: 'linear-gradient(135deg, rgba(128,128,128,0.18), rgba(128,128,128,0.06))',
    splash: 'default',
    background: 'default',
    ambientOrbs: false,
    composer: 'default',
    bubble: {
      lightBg: 'rgba(255, 255, 255, 0.94)',
      lightText: '#18181b',
      lightBorder: 'rgba(15, 23, 42, 0.14)',
      lightShadow: '0 4px 14px rgba(15, 23, 42, 0.10)',
      darkBg: 'rgba(28, 28, 32, 0.94)',
      darkText: '#f4f4f5',
      darkBorder: 'rgba(255, 255, 255, 0.16)',
      darkShadow: '0 6px 18px rgba(0, 0, 0, 0.42)',
    },
  },
  gemini: {
    id: 'gemini',
    swatch: 'linear-gradient(135deg, #14153d, #7c8cff 48%, #f472d0 80%, #f5b951)',
    splash: 'gemini',
    background: 'gemini',
    ambientOrbs: false,
    composer: 'starlight',
    bubble: {
      lightBg: 'rgba(252, 248, 255, 0.93)',
      lightText: '#1e1b4b',
      lightBorder: 'rgba(167, 139, 250, 0.48)',
      lightShadow: '0 4px 18px rgba(139, 92, 246, 0.20), 0 0 0 1px rgba(244, 114, 208, 0.10)',
      darkBg: 'rgba(22, 18, 52, 0.93)',
      darkText: '#f5f0ff',
      darkBorder: 'rgba(244, 114, 208, 0.50)',
      darkShadow: '0 6px 24px rgba(12, 8, 40, 0.56), 0 0 14px rgba(196, 125, 255, 0.16)',
      badgeDataUrl: GEMINI_STARLIGHT_BADGE_DATA_URL,
      badgeSize: 17,
    },
  },
  aurora: {
    id: 'aurora',
    swatch: 'linear-gradient(135deg, #38bdf8, #6366f1 50%, #c084fc 80%, #f472b6)',
    splash: 'aurora',
    background: 'aurora',
    ambientOrbs: true,
    composer: 'aurora',
    bubble: {
      lightBg: 'rgba(244, 249, 255, 0.93)',
      lightText: '#0f172a',
      lightBorder: 'rgba(99, 102, 241, 0.40)',
      lightShadow: '0 4px 16px rgba(56, 189, 248, 0.18)',
      darkBg: 'rgba(13, 22, 44, 0.93)',
      darkText: '#e0f2fe',
      darkBorder: 'rgba(125, 211, 252, 0.44)',
      darkShadow: '0 6px 22px rgba(8, 18, 42, 0.54)',
    },
  },
  orbit: {
    id: 'orbit',
    swatch: 'radial-gradient(circle at 2px 2px, rgba(59,130,246,0.72) 1.1px, transparent 0), linear-gradient(135deg, rgba(59,130,246,0.16), rgba(99,102,241,0.14))',
    splash: 'orbit',
    background: 'orbit',
    ambientOrbs: false,
    composer: 'orbit',
    bubble: {
      lightBg: 'rgba(249, 251, 254, 0.95)',
      lightText: '#0f172a',
      lightBorder: 'rgba(59, 130, 246, 0.28)',
      lightShadow: '0 4px 14px rgba(37, 99, 235, 0.10)',
      darkBg: 'rgba(15, 23, 42, 0.94)',
      darkText: '#e2e8f0',
      darkBorder: 'rgba(96, 165, 250, 0.32)',
      darkShadow: '0 6px 20px rgba(2, 6, 23, 0.48)',
    },
  },
  forest: {
    id: 'forest',
    swatch: 'linear-gradient(135deg, #059669, #10b981 45%, #34d399 78%, #a3e635)',
    splash: 'forest',
    background: 'forest',
    ambientOrbs: true,
    composer: 'forest',
    bubble: {
      lightBg: 'rgba(243, 252, 247, 0.94)',
      lightText: '#0b291d',
      lightBorder: 'rgba(16, 185, 129, 0.42)',
      lightShadow: '0 4px 16px rgba(16, 185, 129, 0.16)',
      darkBg: 'rgba(10, 29, 24, 0.93)',
      darkText: '#dcfce7',
      darkBorder: 'rgba(52, 211, 153, 0.44)',
      darkShadow: '0 6px 22px rgba(2, 18, 13, 0.54)',
    },
  },
  amber: {
    id: 'amber',
    swatch: 'linear-gradient(135deg, #d97706, #f59e0b 45%, #fbbf24 78%, #fb923c)',
    splash: 'amber',
    background: 'amber',
    ambientOrbs: true,
    composer: 'amber',
    bubble: {
      lightBg: 'rgba(255, 251, 242, 0.94)',
      lightText: '#291c09',
      lightBorder: 'rgba(245, 158, 11, 0.42)',
      lightShadow: '0 4px 16px rgba(245, 158, 11, 0.18)',
      darkBg: 'rgba(36, 24, 12, 0.93)',
      darkText: '#fef3c7',
      darkBorder: 'rgba(251, 191, 36, 0.44)',
      darkShadow: '0 6px 22px rgba(24, 12, 4, 0.54)',
    },
  },
};

export interface InstalledThemeMeta {
  id: string;
  displayName: string;
  description: string;
  swatch: string;
}

export interface ThemeBundle {
  id: string;
  meta: {
    id?: string;
    displayName?: string;
    description?: string;
    swatch?: string;
    splash?: {
      type?: 'builtin' | 'media';
      preset?: StartupAnimationId;
      file?: string;
      playMode?: 'full' | 'until-ready';
    };
    background?: {
      type?: 'none' | 'builtin' | 'image';
      preset?: VisualThemeId;
      file?: string;
      lightFile?: string;
      darkFile?: string;
      opacity?: number;
      blur?: number;
      ambientOrbs?: boolean;
    };
    composer?: {
      style?: ComposerEffectId;
      colors?: string[];
      sparkle?: boolean;
      frameImage?: string;
      frameSlice?: number | string;
      frameWidth?: number;
      frameOutset?: number;
      corners?: {
        tl?: string;
        tr?: string;
        bl?: string;
        br?: string;
        size?: number;
      };
    };
    bubble?: {
      lightBg?: string;
      lightText?: string;
      lightBorder?: string;
      lightShadow?: string;
      darkBg?: string;
      darkText?: string;
      darkBorder?: string;
      darkShadow?: string;
      frameImage?: string;
      frameSlice?: number | string;
      frameWidth?: number;
      badgeImage?: string;
      badgeSize?: number;
    };
  };
  assets: {
    bgLightDataUrl: string | null;
    bgDarkDataUrl: string | null;
    composerFrameDataUrl: string | null;
    composerCorners: {
      tl: string | null;
      tr: string | null;
      bl: string | null;
      br: string | null;
    };
    bubbleFrameDataUrl: string | null;
    bubbleBadgeDataUrl: string | null;
    splashMediaDataUrl: string | null;
    splashIsVideo: boolean;
  };
}

export interface InstalledPetMeta {
  id: string;
  displayName: string;
  description: string;
  kind: string;
  spritesheetFile?: string;
}

export type PetFacing = 'left' | 'right' | 'front';

export interface PetCustomActionAsset {
  id: string;
  label: string;
  icon: string;
  frames: number;
  fps: number;
  facing?: PetFacing;
  durationMs: number;
  triggers: string[];
  bubbles: string[];
  dataUrl: string;
}

export interface PetBundlePayload {
  id: string;
  dataUrl: string;
  defaultFacing?: PetFacing;
  rowFacing?: Record<string, PetFacing>;
  actions: PetCustomActionAsset[];
}

export interface AppearancePreferences {
  activeThemeId: string;
  activePetId: string;
  petMode: PetMode;
  petActivity: PetActivity;
  petEnabled: boolean;
  petBubbleEnabled: boolean;
}

const STORAGE_KEY = 'gravmate:appearance:v1';
const STYLE_ID = 'ha-appearance-theme-style';
const BACKDROP_ID = 'ha-theme-backdrop';
const COMPOSER_DECO_ID = 'ha-composer-deco';
const PREVIEW_ID = 'ha-splash-preview-overlay';

const LOGO_PATH =
  'M144.248 149.062C151.748 154.688 162.998 150.938 152.685 140.625C121.748 110.625 128.31 28.125 89.8727 28.125C51.4352 28.125 57.9977 110.625 27.0602 140.625C15.8102 151.875 27.9977 154.688 35.4977 149.062C64.5602 129.375 62.6852 94.6875 89.8727 94.6875C117.06 94.6875 115.185 129.375 144.248 149.062Z';

export const DEFAULT_APPEARANCE_PREFS: AppearancePreferences = {
  activeThemeId: 'default',
  activePetId: 'gemini',
  petMode: 'in-app',
  petActivity: 'normal',
  petEnabled: true,
  petBubbleEnabled: true,
};

type IpcInvokeFn = (channel: string, ...args: unknown[]) => Promise<unknown>;
type IpcOnFn = (channel: string, listener: (payload: unknown) => void) => () => void;

function getIpcInvoke(): IpcInvokeFn | null {
  const fn = (globalThis as Record<string, unknown>).__GRAVMATE_IPC_INVOKE__;
  return typeof fn === 'function' ? (fn as IpcInvokeFn) : null;
}

function getIpcOn(): IpcOnFn | null {
  const fn = (globalThis as Record<string, unknown>).__GRAVMATE_IPC_ON__;
  return typeof fn === 'function' ? (fn as IpcOnFn) : null;
}

function sanitizeThemeOrPetId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
}

export function isBuiltinThemeId(id: string): id is BuiltinThemeId {
  return (BUILTIN_THEME_IDS as readonly string[]).includes(id);
}

export function sanitizeAppearancePrefs(raw: unknown): AppearancePreferences {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  let activeThemeId = sanitizeThemeOrPetId(src.activeThemeId);
  if (!activeThemeId) {
    const legacy = sanitizeThemeOrPetId(src.themePreset ?? src.visualTheme);
    activeThemeId = isBuiltinThemeId(legacy) ? legacy : 'default';
  }
  const activePetId = sanitizeThemeOrPetId(src.activePetId) || 'gemini';
  const petMode: PetMode = src.petMode === 'desktop' ? 'desktop' : 'in-app';
  const petActivity: PetActivity =
    src.petActivity === 'quiet' || src.petActivity === 'lively' ? src.petActivity : 'normal';

  return {
    activeThemeId,
    activePetId,
    petMode,
    petActivity,
    petEnabled: typeof src.petEnabled === 'boolean' ? src.petEnabled : DEFAULT_APPEARANCE_PREFS.petEnabled,
    petBubbleEnabled:
      typeof src.petBubbleEnabled === 'boolean'
        ? src.petBubbleEnabled
        : DEFAULT_APPEARANCE_PREFS.petBubbleEnabled,
  };
}

function parseRgbLuminance(color: string): number | null {
  const m = color.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (!m) return null;
  const r = Number(m[1]);
  const g = Number(m[2]);
  const b = Number(m[3]);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  return r * 0.299 + g * 0.587 + b * 0.114;
}

export function detectDarkMode(): boolean {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement;
  if (root.classList.contains('dark') || root.getAttribute('data-theme') === 'dark') {
    return true;
  }
  if (root.classList.contains('light') || root.getAttribute('data-theme') === 'light') {
    return false;
  }
  try {
    const bodyBg = document.body ? getComputedStyle(document.body).backgroundColor : '';
    const lum = parseRgbLuminance(bodyBg);
    if (lum !== null && bodyBg !== 'rgba(0, 0, 0, 0)' && bodyBg !== 'transparent') {
      return lum < 128;
    }
    const rootBg = getComputedStyle(root).backgroundColor;
    const rootLum = parseRgbLuminance(rootBg);
    if (rootLum !== null && rootBg !== 'rgba(0, 0, 0, 0)' && rootBg !== 'transparent') {
      return rootLum < 128;
    }
  } catch {
    // ignore
  }
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
}

const THEME_CSS = `
#${BACKDROP_ID} {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 2147483000;
  overflow: hidden;
  display: none;
  transition: opacity 240ms ease;
}

html[data-ha-theme="gemini"] #${BACKDROP_ID},
html[data-ha-theme="aurora"] #${BACKDROP_ID},
html[data-ha-theme="orbit"] #${BACKDROP_ID},
html[data-ha-theme="forest"] #${BACKDROP_ID},
html[data-ha-theme="amber"] #${BACKDROP_ID},
html[data-ha-theme="image"] #${BACKDROP_ID} {
  display: block;
}

/* Light mode uses multiply so dark text stays razor sharp; dark mode uses screen so light text stays crisp */
html[data-ha-color-scheme="light"] #${BACKDROP_ID} {
  mix-blend-mode: multiply;
}
html[data-ha-color-scheme="dark"] #${BACKDROP_ID} {
  mix-blend-mode: screen;
}

#${BACKDROP_ID} .ha-bg-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

#${BACKDROP_ID} .ha-bg-preset {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
#${BACKDROP_ID} .ha-bg-preset::before,
#${BACKDROP_ID} .ha-bg-preset::after {
  content: '';
  position: absolute;
  inset: -18%;
  pointer-events: none;
  display: none;
  will-change: transform, opacity;
}
#${BACKDROP_ID} .ha-bg-orb {
  position: absolute;
  top: -28%;
  left: -28%;
  width: 86%;
  height: 84%;
  border-radius: 50%;
  pointer-events: none;
  display: none;
  will-change: transform, opacity;
}
#${BACKDROP_ID} .ha-bg-orb-2 {
  width: 82%;
  height: 80%;
}
#${BACKDROP_ID} .ha-bg-orb-3 {
  width: 90%;
  height: 86%;
}
#${BACKDROP_ID} .ha-bg-orb-4 {
  width: 78%;
  height: 76%;
}
html[data-ha-ambient-orbs="false"] #${BACKDROP_ID} .ha-bg-orb {
  display: none !important;
}

/* Preset 1: Soft Aurora (large, ultra-soft, slow irregular drifting color clouds) */
html[data-ha-theme="aurora"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-preset {
  background: linear-gradient(160deg, rgba(238, 247, 255, 0.34), rgba(246, 242, 255, 0.26) 55%, rgba(253, 242, 248, 0.20));
}
html[data-ha-theme="aurora"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-1 {
  display: block;
  background: radial-gradient(closest-side, rgba(56, 189, 248, 0.14) 0%, rgba(56, 189, 248, 0.05) 45%, transparent 74%);
  animation: ha-orb-wander-1 53s ease-in-out infinite alternate;
}
html[data-ha-theme="aurora"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-2 {
  display: block;
  background: radial-gradient(closest-side, rgba(99, 102, 241, 0.12) 0%, rgba(99, 102, 241, 0.04) 45%, transparent 74%);
  animation: ha-orb-wander-2 67s ease-in-out infinite alternate;
}
html[data-ha-theme="aurora"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-3 {
  display: block;
  background: radial-gradient(closest-side, rgba(168, 85, 247, 0.11) 0%, rgba(168, 85, 247, 0.035) 48%, transparent 74%);
  animation: ha-orb-wander-3 79s ease-in-out infinite alternate;
}
html[data-ha-theme="aurora"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-4 {
  display: block;
  background: radial-gradient(closest-side, rgba(244, 114, 182, 0.10) 0%, rgba(244, 114, 182, 0.03) 48%, transparent 74%);
  animation: ha-orb-wander-4 97s ease-in-out infinite alternate;
}
html[data-ha-theme="aurora"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-preset {
  background: linear-gradient(160deg, rgba(12, 22, 48, 0.24), rgba(22, 16, 48, 0.18));
}
html[data-ha-theme="aurora"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-1 {
  display: block;
  background: radial-gradient(closest-side, rgba(56, 189, 248, 0.18) 0%, rgba(56, 189, 248, 0.06) 45%, transparent 74%);
  animation: ha-orb-wander-1 53s ease-in-out infinite alternate;
}
html[data-ha-theme="aurora"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-2 {
  display: block;
  background: radial-gradient(closest-side, rgba(99, 102, 241, 0.19) 0%, rgba(99, 102, 241, 0.06) 45%, transparent 74%);
  animation: ha-orb-wander-2 67s ease-in-out infinite alternate;
}
html[data-ha-theme="aurora"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-3 {
  display: block;
  background: radial-gradient(closest-side, rgba(168, 85, 247, 0.16) 0%, rgba(168, 85, 247, 0.05) 48%, transparent 74%);
  animation: ha-orb-wander-3 79s ease-in-out infinite alternate;
}
html[data-ha-theme="aurora"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-4 {
  display: block;
  background: radial-gradient(closest-side, rgba(244, 114, 182, 0.12) 0%, rgba(244, 114, 182, 0.04) 48%, transparent 74%);
  animation: ha-orb-wander-4 97s ease-in-out infinite alternate;
}

/* Preset 2: Stellar Orbit (crisp dot matrix blueprint; ambientOrbs disabled by default) */
html[data-ha-theme="orbit"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-preset {
  background-image:
    radial-gradient(circle at 1px 1px, rgba(15, 23, 42, 0.11) 1px, transparent 0),
    radial-gradient(56% 48% at 88% 8%, rgba(59, 130, 246, 0.075), transparent 72%),
    radial-gradient(44% 40% at 12% 92%, rgba(99, 102, 241, 0.055), transparent 72%);
  background-size: 22px 22px, 100% 100%, 100% 100%;
  -webkit-mask-image: radial-gradient(ellipse 68% 62% at 50% 48%, rgba(0, 0, 0, 0.22) 0%, rgba(0, 0, 0, 0.62) 58%, rgba(0, 0, 0, 1) 100%);
  mask-image: radial-gradient(ellipse 68% 62% at 50% 48%, rgba(0, 0, 0, 0.22) 0%, rgba(0, 0, 0, 0.62) 58%, rgba(0, 0, 0, 1) 100%);
}
html[data-ha-theme="orbit"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-2 {
  display: block;
  background: radial-gradient(closest-side, rgba(59, 130, 246, 0.09) 0%, transparent 74%);
  animation: ha-orb-wander-2 67s ease-in-out infinite alternate;
}
html[data-ha-theme="orbit"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-4 {
  display: block;
  background: radial-gradient(closest-side, rgba(99, 102, 241, 0.08) 0%, transparent 74%);
  animation: ha-orb-wander-4 89s ease-in-out infinite alternate;
}
html[data-ha-theme="orbit"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-preset {
  background-image:
    radial-gradient(circle at 1px 1px, rgba(226, 232, 240, 0.12) 1px, transparent 0),
    radial-gradient(56% 48% at 88% 8%, rgba(96, 165, 250, 0.12), transparent 72%),
    radial-gradient(44% 40% at 12% 92%, rgba(129, 140, 248, 0.09), transparent 72%);
  background-size: 22px 22px, 100% 100%, 100% 100%;
  -webkit-mask-image: radial-gradient(ellipse 68% 62% at 50% 48%, rgba(0, 0, 0, 0.24) 0%, rgba(0, 0, 0, 0.66) 58%, rgba(0, 0, 0, 1) 100%);
  mask-image: radial-gradient(ellipse 68% 62% at 50% 48%, rgba(0, 0, 0, 0.24) 0%, rgba(0, 0, 0, 0.66) 58%, rgba(0, 0, 0, 1) 100%);
}
html[data-ha-theme="orbit"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-2 {
  display: block;
  background: radial-gradient(closest-side, rgba(96, 165, 250, 0.12) 0%, transparent 74%);
  animation: ha-orb-wander-2 67s ease-in-out infinite alternate;
}
html[data-ha-theme="orbit"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-4 {
  display: block;
  background: radial-gradient(closest-side, rgba(129, 140, 248, 0.10) 0%, transparent 74%);
  animation: ha-orb-wander-4 89s ease-in-out infinite alternate;
}

/* Preset 3: Sage Mist (large, ultra-soft drifting forest mist & sunbeam clouds) */
html[data-ha-theme="forest"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-preset {
  background: linear-gradient(155deg, rgba(232, 248, 240, 0.38), rgba(241, 250, 244, 0.28) 54%, rgba(246, 251, 236, 0.22));
}
html[data-ha-theme="forest"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-1 {
  display: block;
  background: radial-gradient(closest-side, rgba(16, 185, 129, 0.13) 0%, rgba(16, 185, 129, 0.045) 46%, transparent 74%);
  animation: ha-orb-wander-1 59s ease-in-out infinite alternate;
}
html[data-ha-theme="forest"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-2 {
  display: block;
  background: radial-gradient(closest-side, rgba(163, 230, 53, 0.11) 0%, rgba(163, 230, 53, 0.035) 48%, transparent 74%);
  animation: ha-orb-wander-2 71s ease-in-out infinite alternate;
}
html[data-ha-theme="forest"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-3 {
  display: block;
  background: radial-gradient(closest-side, rgba(52, 211, 153, 0.12) 0%, rgba(20, 184, 166, 0.04) 48%, transparent 74%);
  animation: ha-orb-wander-3 83s ease-in-out infinite alternate;
}
html[data-ha-theme="forest"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-4 {
  display: block;
  background: radial-gradient(closest-side, rgba(253, 230, 138, 0.11) 0%, rgba(20, 184, 166, 0.035) 50%, transparent 74%);
  animation: ha-orb-wander-4 97s ease-in-out infinite alternate;
}
html[data-ha-theme="forest"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-preset {
  background: linear-gradient(155deg, rgba(6, 28, 22, 0.28), rgba(8, 24, 24, 0.20));
}
html[data-ha-theme="forest"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-1 {
  display: block;
  background: radial-gradient(closest-side, rgba(16, 185, 129, 0.17) 0%, rgba(16, 185, 129, 0.055) 46%, transparent 74%);
  animation: ha-orb-wander-1 59s ease-in-out infinite alternate;
}
html[data-ha-theme="forest"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-2 {
  display: block;
  background: radial-gradient(closest-side, rgba(52, 211, 153, 0.14) 0%, rgba(52, 211, 153, 0.045) 48%, transparent 74%);
  animation: ha-orb-wander-2 71s ease-in-out infinite alternate;
}
html[data-ha-theme="forest"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-3 {
  display: block;
  background: radial-gradient(closest-side, rgba(20, 184, 166, 0.15) 0%, rgba(20, 184, 166, 0.05) 48%, transparent 74%);
  animation: ha-orb-wander-3 83s ease-in-out infinite alternate;
}
html[data-ha-theme="forest"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-4 {
  display: block;
  background: radial-gradient(closest-side, rgba(5, 150, 105, 0.14) 0%, transparent 74%);
  animation: ha-orb-wander-4 97s ease-in-out infinite alternate;
}

/* Irregular, non-circular slow drift trajectories spanning the full viewport */
@keyframes ha-orb-wander-1 {
  0%   { transform: translate3d(-12%, -8%, 0) scale(1.00); opacity: 0.78; }
  22%  { transform: translate3d(58%, 4%, 0) scale(1.12); opacity: 0.94; }
  47%  { transform: translate3d(26%, 64%, 0) scale(0.95); opacity: 0.74; }
  74%  { transform: translate3d(78%, 48%, 0) scale(1.08); opacity: 0.90; }
  100% { transform: translate3d(6%, 72%, 0) scale(1.02); opacity: 0.80; }
}
@keyframes ha-orb-wander-2 {
  0%   { transform: translate3d(76%, -6%, 0) scale(1.06); opacity: 0.84; }
  28%  { transform: translate3d(18%, 42%, 0) scale(0.94); opacity: 0.72; }
  53%  { transform: translate3d(68%, 74%, 0) scale(1.14); opacity: 0.92; }
  79%  { transform: translate3d(-8%, 58%, 0) scale(1.00); opacity: 0.80; }
  100% { transform: translate3d(44%, -10%, 0) scale(1.08); opacity: 0.88; }
}
@keyframes ha-orb-wander-3 {
  0%   { transform: translate3d(66%, 70%, 0) scale(0.96); opacity: 0.80; }
  24%  { transform: translate3d(-6%, 24%, 0) scale(1.10); opacity: 0.92; }
  56%  { transform: translate3d(48%, -12%, 0) scale(0.94); opacity: 0.74; }
  81%  { transform: translate3d(82%, 34%, 0) scale(1.12); opacity: 0.90; }
  100% { transform: translate3d(12%, 78%, 0) scale(1.02); opacity: 0.82; }
}
@keyframes ha-orb-wander-4 {
  0%   { transform: translate3d(4%, 74%, 0) scale(1.04); opacity: 0.76; }
  31%  { transform: translate3d(72%, 18%, 0) scale(0.96); opacity: 0.90; }
  58%  { transform: translate3d(34%, 78%, 0) scale(1.12); opacity: 0.82; }
  83%  { transform: translate3d(-10%, -4%, 0) scale(0.98); opacity: 0.94; }
  100% { transform: translate3d(64%, 64%, 0) scale(1.06); opacity: 0.78; }
}
@media (prefers-reduced-motion: reduce) {
  #${BACKDROP_ID} .ha-bg-preset::before,
  #${BACKDROP_ID} .ha-bg-preset::after,
  #${BACKDROP_ID} .ha-bg-orb {
    animation: none !important;
  }
}

/* Preset 4: Amber Glow (large, ultra-soft drifting warm-gold, honey, apricot & champagne clouds) */
html[data-ha-theme="amber"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-preset {
  background: linear-gradient(155deg, rgba(255, 249, 236, 0.38), rgba(254, 244, 224, 0.28) 54%, rgba(255, 242, 230, 0.22));
}
html[data-ha-theme="amber"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-1 {
  display: block;
  background: radial-gradient(closest-side, rgba(245, 158, 11, 0.13) 0%, rgba(245, 158, 11, 0.045) 46%, transparent 74%);
  animation: ha-orb-wander-1 53s ease-in-out infinite alternate;
}
html[data-ha-theme="amber"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-2 {
  display: block;
  background: radial-gradient(closest-side, rgba(251, 191, 36, 0.12) 0%, rgba(251, 191, 36, 0.04) 48%, transparent 74%);
  animation: ha-orb-wander-2 67s ease-in-out infinite alternate;
}
html[data-ha-theme="amber"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-3 {
  display: block;
  background: radial-gradient(closest-side, rgba(251, 146, 60, 0.10) 0%, rgba(251, 146, 60, 0.035) 48%, transparent 74%);
  animation: ha-orb-wander-3 79s ease-in-out infinite alternate;
}
html[data-ha-theme="amber"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-4 {
  display: block;
  background: radial-gradient(closest-side, rgba(253, 224, 71, 0.095) 0%, rgba(245, 158, 11, 0.03) 50%, transparent 74%);
  animation: ha-orb-wander-4 97s ease-in-out infinite alternate;
}
html[data-ha-theme="amber"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-preset {
  background: linear-gradient(155deg, rgba(34, 20, 8, 0.28), rgba(28, 16, 10, 0.20));
}
html[data-ha-theme="amber"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-1 {
  display: block;
  background: radial-gradient(closest-side, rgba(245, 158, 11, 0.17) 0%, rgba(245, 158, 11, 0.055) 46%, transparent 74%);
  animation: ha-orb-wander-1 53s ease-in-out infinite alternate;
}
html[data-ha-theme="amber"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-2 {
  display: block;
  background: radial-gradient(closest-side, rgba(251, 191, 36, 0.14) 0%, rgba(251, 191, 36, 0.045) 48%, transparent 74%);
  animation: ha-orb-wander-2 67s ease-in-out infinite alternate;
}
html[data-ha-theme="amber"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-3 {
  display: block;
  background: radial-gradient(closest-side, rgba(234, 88, 12, 0.13) 0%, rgba(217, 119, 6, 0.045) 48%, transparent 74%);
  animation: ha-orb-wander-3 79s ease-in-out infinite alternate;
}
html[data-ha-theme="amber"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-4 {
  display: block;
  background: radial-gradient(closest-side, rgba(217, 119, 6, 0.13) 0%, transparent 74%);
  animation: ha-orb-wander-4 97s ease-in-out infinite alternate;
}

/* Custom Wallpaper & Gemini Starlight Theme Image */
#${BACKDROP_ID} .ha-bg-wallpaper {
  display: none;
  object-fit: cover;
  width: 100%;
  height: 100%;
  transform: scale(1.04);
  opacity: var(--ha-wallpaper-opacity, 0.22);
  filter: blur(var(--ha-wallpaper-blur, 0px));
  transition: opacity 180ms ease, filter 180ms ease;
}
html[data-ha-theme="image"][data-ha-ambient-orbs="true"] #${BACKDROP_ID} .ha-bg-preset {
  display: block;
  z-index: 2;
}
html[data-ha-theme="image"][data-ha-ambient-orbs="true"] #${BACKDROP_ID} .ha-bg-orb-1 {
  display: block;
  background: radial-gradient(closest-side, rgba(124, 140, 255, 0.13) 0%, transparent 74%);
  animation: ha-orb-wander-1 59s ease-in-out infinite alternate;
}
html[data-ha-theme="image"][data-ha-ambient-orbs="true"] #${BACKDROP_ID} .ha-bg-orb-2 {
  display: block;
  background: radial-gradient(closest-side, rgba(196, 125, 255, 0.11) 0%, transparent 74%);
  animation: ha-orb-wander-2 73s ease-in-out infinite alternate;
}
html[data-ha-theme="image"][data-ha-ambient-orbs="true"] #${BACKDROP_ID} .ha-bg-orb-3 {
  display: block;
  background: radial-gradient(closest-side, rgba(56, 189, 248, 0.10) 0%, transparent 74%);
  animation: ha-orb-wander-3 89s ease-in-out infinite alternate;
}
html[data-ha-theme="gemini"] #${BACKDROP_ID} .ha-bg-preset {
  display: block;
  z-index: 2;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-preset {
  background: linear-gradient(155deg, rgba(243, 238, 255, 0.30), rgba(253, 244, 255, 0.16) 50%, rgba(255, 248, 238, 0.24));
}
html[data-ha-theme="gemini"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-1 {
  display: block;
  background: radial-gradient(closest-side, rgba(124, 140, 255, 0.14) 0%, rgba(124, 140, 255, 0.045) 48%, transparent 74%);
  animation: ha-orb-wander-1 53s ease-in-out infinite alternate;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-2 {
  display: block;
  background: radial-gradient(closest-side, rgba(244, 114, 208, 0.12) 0%, rgba(244, 114, 208, 0.04) 48%, transparent 74%);
  animation: ha-orb-wander-2 67s ease-in-out infinite alternate;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-3 {
  display: block;
  background: radial-gradient(closest-side, rgba(196, 125, 255, 0.11) 0%, rgba(196, 125, 255, 0.035) 48%, transparent 74%);
  animation: ha-orb-wander-3 79s ease-in-out infinite alternate;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-orb-4 {
  display: block;
  background: radial-gradient(closest-side, rgba(245, 185, 81, 0.10) 0%, rgba(245, 185, 81, 0.03) 48%, transparent 74%);
  animation: ha-orb-wander-4 97s ease-in-out infinite alternate;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-preset::after {
  display: block;
  inset: 0;
  background-image:
    radial-gradient(circle 2.2px at 12% 16%, rgba(124, 140, 255, 0.65), transparent 100%),
    radial-gradient(circle 1.8px at 88% 12%, rgba(245, 185, 81, 0.72), transparent 100%),
    radial-gradient(circle 2px at 92% 32%, rgba(244, 114, 208, 0.62), transparent 100%),
    radial-gradient(circle 1.6px at 8% 72%, rgba(196, 125, 255, 0.58), transparent 100%),
    radial-gradient(circle 2.2px at 86% 84%, rgba(124, 140, 255, 0.58), transparent 100%),
    radial-gradient(circle 1.6px at 22% 90%, rgba(245, 185, 81, 0.64), transparent 100%);
  animation: ha-bg-star-twinkle 4.8s ease-in-out infinite alternate;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-preset {
  background: linear-gradient(155deg, rgba(20, 18, 56, 0.26), rgba(32, 16, 58, 0.16) 52%, rgba(16, 20, 48, 0.22));
}
html[data-ha-theme="gemini"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-1 {
  display: block;
  background: radial-gradient(closest-side, rgba(124, 140, 255, 0.18) 0%, rgba(124, 140, 255, 0.06) 48%, transparent 74%);
  animation: ha-orb-wander-1 53s ease-in-out infinite alternate;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-2 {
  display: block;
  background: radial-gradient(closest-side, rgba(244, 114, 208, 0.16) 0%, rgba(244, 114, 208, 0.05) 48%, transparent 74%);
  animation: ha-orb-wander-2 67s ease-in-out infinite alternate;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-3 {
  display: block;
  background: radial-gradient(closest-side, rgba(196, 125, 255, 0.16) 0%, rgba(196, 125, 255, 0.05) 48%, transparent 74%);
  animation: ha-orb-wander-3 79s ease-in-out infinite alternate;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-orb-4 {
  display: block;
  background: radial-gradient(closest-side, rgba(245, 185, 81, 0.12) 0%, rgba(245, 185, 81, 0.04) 48%, transparent 74%);
  animation: ha-orb-wander-4 97s ease-in-out infinite alternate;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-preset::after {
  display: block;
  inset: 0;
  background-image:
    radial-gradient(circle 2px at 10% 14%, rgba(255, 255, 255, 0.85), transparent 100%),
    radial-gradient(circle 1.6px at 88% 12%, rgba(245, 185, 81, 0.92), transparent 100%),
    radial-gradient(circle 1.8px at 93% 28%, rgba(244, 114, 208, 0.86), transparent 100%),
    radial-gradient(circle 1.5px at 7% 68%, rgba(196, 125, 255, 0.82), transparent 100%),
    radial-gradient(circle 2px at 85% 84%, rgba(124, 140, 255, 0.88), transparent 100%),
    radial-gradient(circle 1.5px at 20% 88%, rgba(245, 185, 81, 0.85), transparent 100%),
    radial-gradient(circle 1.4px at 74% 8%, rgba(255, 255, 255, 0.72), transparent 100%);
  animation: ha-bg-star-twinkle 4.8s ease-in-out infinite alternate;
}
html[data-ha-theme="gemini"] #${BACKDROP_ID} .ha-bg-wallpaper[src] {
  display: block;
  transform: none;
  filter: none;
  z-index: 1;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-wallpaper[src] {
  opacity: 0.84;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-wallpaper[src] {
  opacity: 0.76;
}
#${BACKDROP_ID} .ha-bg-top-ribbon {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  z-index: 4;
  display: none;
  pointer-events: none;
  background: linear-gradient(90deg, transparent 3%, #7C8CFF 24%, #C47DFF 48%, #F472D0 72%, #F5B951 88%, transparent 97%);
  background-size: 200% 100%;
  animation: ha-cd-flow 9s ease-in-out infinite;
}
html[data-ha-theme="gemini"] #${BACKDROP_ID} .ha-bg-top-ribbon {
  display: block;
}
html[data-ha-theme="gemini"][data-ha-color-scheme="light"] #${BACKDROP_ID} .ha-bg-top-ribbon {
  opacity: 0.82;
  box-shadow: 0 1px 10px rgba(196, 125, 255, 0.34);
}
html[data-ha-theme="gemini"][data-ha-color-scheme="dark"] #${BACKDROP_ID} .ha-bg-top-ribbon {
  opacity: 0.94;
  box-shadow: 0 1px 14px rgba(244, 114, 208, 0.44);
}
#${BACKDROP_ID} .ha-bg-meteor {
  position: absolute;
  top: 10%;
  right: 8%;
  width: 110px;
  height: 1.5px;
  z-index: 3;
  display: none;
  pointer-events: none;
  border-radius: 9999px;
  background: linear-gradient(90deg, rgba(245, 185, 81, 0), rgba(244, 114, 208, 0.65) 60%, rgba(255, 255, 255, 0.95));
  transform: rotate(-32deg) translate3d(140px, 0, 0);
  opacity: 0;
  animation: ha-bg-meteor-pass 14s ease-out infinite;
}
html[data-ha-theme="gemini"] #${BACKDROP_ID} .ha-bg-meteor {
  display: block;
}
@keyframes ha-bg-star-twinkle {
  0% { opacity: 0.42; transform: scale(0.98); }
  50% { opacity: 0.92; transform: scale(1.01); }
  100% { opacity: 0.56; transform: scale(1); }
}
@keyframes ha-bg-meteor-pass {
  0%, 84% { opacity: 0; transform: rotate(-32deg) translate3d(120px, 0, 0); }
  88% { opacity: 0.52; }
  94% { opacity: 0; transform: rotate(-32deg) translate3d(-260px, 0, 0); }
  100% { opacity: 0; transform: rotate(-32deg) translate3d(-260px, 0, 0); }
}
@media (prefers-reduced-motion: reduce) {
  #${BACKDROP_ID} .ha-bg-top-ribbon,
  #${BACKDROP_ID} .ha-bg-meteor {
    animation: none !important;
  }
  #${BACKDROP_ID} .ha-bg-meteor {
    display: none !important;
  }
}
html[data-ha-theme="image"] #${BACKDROP_ID} .ha-bg-preset {
  display: none;
}
html[data-ha-theme="image"] #${BACKDROP_ID} .ha-bg-wallpaper[src] {
  display: block;
}

/* Composer Decorative Frame Overlay (non-destructive, z-index 15 < pet 20 < settings modal) */
#${COMPOSER_DECO_ID} {
  position: fixed;
  pointer-events: none;
  z-index: 15;
  display: none;
  box-sizing: border-box;
  border-radius: var(--ha-cd-radius, 24px);
  transition: opacity 200ms ease, filter 220ms ease;
}
#${COMPOSER_DECO_ID}.ha-cd-visible {
  display: block;
}
html[data-ha-composer-fx="default"] #${COMPOSER_DECO_ID} {
  display: none !important;
}
#${COMPOSER_DECO_ID} .ha-cd-ring {
  position: absolute;
  inset: -2.5px;
  border-radius: calc(var(--ha-cd-radius, 24px) + 2.5px);
  padding: 2px;
  -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  mask-composite: exclude;
  opacity: 0.72;
  transition: opacity 220ms ease, padding 220ms ease;
}
#${COMPOSER_DECO_ID}[data-focused="true"] .ha-cd-ring {
  opacity: 1;
}
#${COMPOSER_DECO_ID} .ha-cd-glow {
  position: absolute;
  inset: -4px;
  border-radius: calc(var(--ha-cd-radius, 24px) + 4px);
  opacity: 0.42;
  transition: opacity 240ms ease, box-shadow 240ms ease;
}
#${COMPOSER_DECO_ID}[data-focused="true"] .ha-cd-glow {
  opacity: 0.85;
}
/* 9-slice Image Frame for .gravmate-theme packages */
#${COMPOSER_DECO_ID} .ha-cd-image-frame {
  position: absolute;
  inset: calc(var(--ha-cd-frame-outset, 6px) * -1);
  display: none;
  box-sizing: border-box;
  border-style: solid;
  border-color: transparent;
  border-width: var(--ha-cd-frame-width, 14px);
  border-image-source: var(--ha-cd-frame-url, none);
  border-image-slice: var(--ha-cd-frame-slice, 28);
  border-image-repeat: round;
  pointer-events: none;
}
#${COMPOSER_DECO_ID}[data-has-frame="true"] .ha-cd-image-frame {
  display: block;
}
#${COMPOSER_DECO_ID}[data-has-frame="true"] .ha-cd-ring,
#${COMPOSER_DECO_ID}[data-has-frame="true"] .ha-cd-glow {
  display: none;
}
/* 4-Corner Transparent Stickers for .gravmate-theme packages */
#${COMPOSER_DECO_ID} .ha-cd-corner {
  position: absolute;
  display: none;
  width: var(--ha-cd-corner-size, 28px);
  height: var(--ha-cd-corner-size, 28px);
  object-fit: contain;
  pointer-events: none;
  user-select: none;
}
#${COMPOSER_DECO_ID} .ha-cd-corner[src] {
  display: block;
}
#${COMPOSER_DECO_ID} .ha-cd-corner.tl { top: -10px; left: -10px; }
#${COMPOSER_DECO_ID} .ha-cd-corner.tr { top: -10px; right: -10px; }
#${COMPOSER_DECO_ID} .ha-cd-corner.bl { bottom: -10px; left: -10px; }
#${COMPOSER_DECO_ID} .ha-cd-corner.br { bottom: -10px; right: -10px; }

#${COMPOSER_DECO_ID} .ha-cd-spark {
  position: absolute;
  display: none;
  font-size: 11px;
  line-height: 1;
  user-select: none;
  pointer-events: none;
}
#${COMPOSER_DECO_ID} .ha-cd-leaf {
  position: absolute;
  display: none;
  width: 14px;
  height: 14px;
  pointer-events: none;
  user-select: none;
}
html[data-ha-composer-fx="custom"] #${COMPOSER_DECO_ID} .ha-cd-ring {
  background: var(--ha-cd-custom-gradient, linear-gradient(120deg, #7C8CFF, #F472D0));
  background-size: 220% 220%;
  animation: ha-cd-flow 8s ease-in-out infinite;
}
html[data-ha-composer-fx="custom"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  box-shadow: 0 4px 18px rgba(124, 140, 255, 0.22);
}
html[data-ha-composer-fx="image"] #${COMPOSER_DECO_ID} .ha-cd-ring,
html[data-ha-composer-fx="image"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  display: none;
}

/* Composer Frame: Gemini Starlight (flagship prismatic 4-color flow + twin 4-point star emblems) */
html[data-ha-composer-fx="starlight"] #${COMPOSER_DECO_ID} .ha-cd-ring {
  background: linear-gradient(120deg, #7C8CFF, #C47DFF 30%, #F472D0 62%, #F5B951 86%, #7C8CFF);
  background-size: 260% 260%;
  padding: 2px;
  opacity: 0.84;
  animation: ha-cd-flow 6.5s ease-in-out infinite;
}
html[data-ha-composer-fx="starlight"] #${COMPOSER_DECO_ID}[data-focused="true"] .ha-cd-ring {
  opacity: 1;
  animation-duration: 4.2s;
}
html[data-ha-composer-fx="starlight"][data-ha-color-scheme="light"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  box-shadow: 0 0 0 1px rgba(139, 92, 246, 0.18), 0 4px 20px rgba(196, 125, 255, 0.24), 0 0 26px rgba(244, 114, 208, 0.16);
}
html[data-ha-composer-fx="starlight"][data-ha-color-scheme="dark"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  box-shadow: 0 0 0 1px rgba(196, 125, 255, 0.28), 0 0 24px rgba(196, 125, 255, 0.34), 0 0 32px rgba(244, 114, 208, 0.20);
}
html[data-ha-composer-fx="starlight"] #${COMPOSER_DECO_ID} .ha-cd-spark {
  display: block;
  animation: ha-cd-twinkle 2.6s ease-in-out infinite;
}
html[data-ha-composer-fx="starlight"] #${COMPOSER_DECO_ID} .ha-cd-spark.s1 {
  top: -8px;
  right: 16px;
  font-size: 13px;
  color: #F5B951;
  text-shadow: 0 0 10px rgba(245, 185, 81, 0.9);
}
html[data-ha-composer-fx="starlight"] #${COMPOSER_DECO_ID} .ha-cd-spark.s2 {
  bottom: -7px;
  left: 18px;
  font-size: 11px;
  color: #F472D0;
  animation-delay: 1.0s;
  text-shadow: 0 0 10px rgba(244, 114, 208, 0.9);
}

/* Composer Frame: Soft Aurora (2px flowing aurora hairline + twin 4-point stars) */
html[data-ha-composer-fx="aurora"] #${COMPOSER_DECO_ID} .ha-cd-ring {
  background: linear-gradient(125deg, #38BDF8, #6366F1 38%, #A855F7 70%, #F472B6);
  background-size: 240% 240%;
  padding: 2px;
  animation: ha-cd-flow 8.5s ease-in-out infinite;
}
html[data-ha-composer-fx="aurora"][data-ha-color-scheme="light"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  box-shadow: 0 0 0 1px rgba(99, 102, 241, 0.14), 0 4px 18px rgba(56, 189, 248, 0.18), 0 0 22px rgba(168, 85, 247, 0.12);
}
html[data-ha-composer-fx="aurora"][data-ha-color-scheme="dark"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  box-shadow: 0 0 0 1px rgba(125, 211, 252, 0.22), 0 4px 22px rgba(99, 102, 241, 0.28), 0 0 26px rgba(168, 85, 247, 0.18);
}
html[data-ha-composer-fx="aurora"] #${COMPOSER_DECO_ID} .ha-cd-spark {
  display: block;
  animation: ha-cd-twinkle 3.2s ease-in-out infinite;
}
html[data-ha-composer-fx="aurora"] #${COMPOSER_DECO_ID} .ha-cd-spark.s1 {
  top: -7px;
  right: 18px;
  color: #38BDF8;
  text-shadow: 0 0 9px rgba(56, 189, 248, 0.85);
}
html[data-ha-composer-fx="aurora"] #${COMPOSER_DECO_ID} .ha-cd-spark.s2 {
  bottom: -6px;
  left: 20px;
  font-size: 9.5px;
  color: #C084FC;
  animation-delay: 1.4s;
  text-shadow: 0 0 8px rgba(192, 132, 252, 0.85);
}

/* Composer Frame: Stellar Orbit (crisp 1.25px slate-cobalt precision hairline + minimalist star) */
html[data-ha-composer-fx="orbit"] #${COMPOSER_DECO_ID} .ha-cd-ring {
  background: linear-gradient(135deg, rgba(59, 130, 246, 0.80), rgba(99, 102, 241, 0.66) 52%, rgba(56, 189, 248, 0.76));
  padding: 1.25px;
}
html[data-ha-composer-fx="orbit"][data-ha-color-scheme="light"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  box-shadow: 0 0 0 1px rgba(59, 130, 246, 0.09), 0 4px 12px rgba(59, 130, 246, 0.10);
}
html[data-ha-composer-fx="orbit"][data-ha-color-scheme="dark"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  box-shadow: 0 0 0 1px rgba(96, 165, 250, 0.16), 0 4px 16px rgba(59, 130, 246, 0.18);
}
html[data-ha-composer-fx="orbit"] #${COMPOSER_DECO_ID} .ha-cd-spark.s1 {
  display: block;
  top: -6px;
  right: 20px;
  font-size: 9.5px;
  color: #60A5FA;
  animation: ha-cd-twinkle 3.8s ease-in-out infinite;
  text-shadow: 0 0 8px rgba(59, 130, 246, 0.75);
}

/* Composer Frame: Sage Mist (2px lush jade-mint hairline + emerald star & botanical sprout charm) */
html[data-ha-composer-fx="forest"] #${COMPOSER_DECO_ID} .ha-cd-ring {
  background: linear-gradient(128deg, #059669, #10B981 36%, #34D399 68%, #A3E635);
  background-size: 230% 230%;
  padding: 2px;
  animation: ha-cd-flow 10s ease-in-out infinite;
}
html[data-ha-composer-fx="forest"][data-ha-color-scheme="light"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  box-shadow: 0 0 0 1px rgba(16, 185, 129, 0.14), 0 4px 18px rgba(16, 185, 129, 0.16), 0 0 22px rgba(52, 211, 153, 0.12);
}
html[data-ha-composer-fx="forest"][data-ha-color-scheme="dark"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  box-shadow: 0 0 0 1px rgba(52, 211, 153, 0.22), 0 4px 22px rgba(16, 185, 129, 0.26), 0 0 26px rgba(20, 184, 166, 0.16);
}
html[data-ha-composer-fx="forest"] #${COMPOSER_DECO_ID} .ha-cd-spark.s1 {
  display: block;
  top: -7px;
  right: 18px;
  color: #10B981;
  animation: ha-cd-twinkle 3.6s ease-in-out infinite;
  text-shadow: 0 0 9px rgba(52, 211, 153, 0.82);
}
html[data-ha-composer-fx="forest"] #${COMPOSER_DECO_ID} .ha-cd-leaf {
  display: block;
  bottom: -7px;
  left: 18px;
  color: #10B981;
  filter: drop-shadow(0 0 6px rgba(16, 185, 129, 0.52));
  transform-origin: 50% 85%;
  animation: ha-cd-leaf-sway 4.6s ease-in-out infinite;
}
html[data-ha-composer-fx="forest"][data-ha-color-scheme="dark"] #${COMPOSER_DECO_ID} .ha-cd-leaf {
  color: #34D399;
  filter: drop-shadow(0 0 7px rgba(52, 211, 153, 0.65));
}

/* Composer Frame: Amber Glow (2px warm golden-amber hairline + sunlit sparkle) */
html[data-ha-composer-fx="amber"] #${COMPOSER_DECO_ID} .ha-cd-ring {
  background: linear-gradient(128deg, #D97706, #F59E0B 36%, #FBBF24 68%, #FB923C);
  background-size: 230% 230%;
  padding: 2px;
  animation: ha-cd-flow 10s ease-in-out infinite;
}
html[data-ha-composer-fx="amber"][data-ha-color-scheme="light"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  box-shadow: 0 0 0 1px rgba(245, 158, 11, 0.16), 0 4px 18px rgba(245, 158, 11, 0.18), 0 0 22px rgba(251, 191, 36, 0.14);
}
html[data-ha-composer-fx="amber"][data-ha-color-scheme="dark"] #${COMPOSER_DECO_ID} .ha-cd-glow {
  box-shadow: 0 0 0 1px rgba(251, 191, 36, 0.24), 0 4px 22px rgba(245, 158, 11, 0.28), 0 0 26px rgba(251, 146, 60, 0.18);
}
html[data-ha-composer-fx="amber"] #${COMPOSER_DECO_ID} .ha-cd-spark.s1 {
  display: block;
  top: -7px;
  right: 18px;
  color: #F59E0B;
  animation: ha-cd-twinkle 3.4s ease-in-out infinite;
  text-shadow: 0 0 9px rgba(251, 191, 36, 0.85);
}
html[data-ha-composer-fx="amber"] #${COMPOSER_DECO_ID} .ha-cd-spark.s2 {
  display: block;
  bottom: -7px;
  left: 18px;
  color: #FB923C;
  animation: ha-cd-twinkle 4.2s ease-in-out 1.1s infinite;
  text-shadow: 0 0 8px rgba(245, 158, 11, 0.72);
}

@keyframes ha-cd-flow {
  0%, 100% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
}
@keyframes ha-cd-twinkle {
  0%, 100% { opacity: 0.45; transform: scale(0.86); }
  50% { opacity: 1; transform: scale(1.16); }
}
@keyframes ha-cd-leaf-sway {
  0%, 100% { transform: rotate(-6deg) scale(0.95); opacity: 0.82; }
  50% { transform: rotate(7deg) scale(1.06); opacity: 1; }
}

/* Startup Animation Preview Overlay */
#${PREVIEW_ID} {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  cursor: pointer;
  animation: ha-preview-in 180ms ease forwards;
  transition: opacity 680ms cubic-bezier(0.22, 1, 0.36, 1), transform 680ms cubic-bezier(0.22, 1, 0.36, 1), filter 680ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: opacity, transform, filter;
}
#${PREVIEW_ID}::after {
  content: '';
  position: fixed;
  inset: -10%;
  pointer-events: none;
  z-index: 9;
  background: radial-gradient(52% 48% at 50% 50%, rgba(255, 255, 255, 0.42), rgba(167, 139, 250, 0.18) 45%, transparent 72%);
  opacity: 0;
  transform: scale(0.84);
}
#${PREVIEW_ID}.ha-preview-leaving {
  opacity: 0;
  transform: scale(1.055);
  filter: blur(14px) brightness(1.08);
}
#${PREVIEW_ID}.ha-preview-leaving::after {
  animation: ha-pv-reveal-bloom 680ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
#${PREVIEW_ID}.ha-preview-static-media {
  transition: opacity 240ms ease-out;
}
#${PREVIEW_ID}.ha-preview-static-media::after {
  display: none;
}
#${PREVIEW_ID}.ha-preview-static-media.ha-preview-leaving {
  opacity: 0;
  transform: none;
  filter: none;
}
@keyframes ha-pv-reveal-bloom {
  0% { opacity: 0; transform: scale(0.84); }
  30% { opacity: 0.72; transform: scale(1.06); }
  100% { opacity: 0; transform: scale(1.36); }
}
@keyframes ha-preview-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
#${PREVIEW_ID} .ha-pv-stage {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 22px;
  z-index: 2;
}
#${PREVIEW_ID} .ha-pv-wordmark {
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  opacity: 0;
  animation: ha-pv-fade-up 580ms cubic-bezier(0.16, 1, 0.3, 1) 180ms forwards;
}
#${PREVIEW_ID} .ha-pv-hint {
  position: fixed;
  bottom: 28px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 12px;
  opacity: 0.45;
  z-index: 3;
  pointer-events: none;
}
@keyframes ha-pv-fade-up {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 0.56; transform: translateY(0); }
}
@keyframes ha-pv-aurora-drift {
  0% { transform: translate(-2%, -2%) scale(1); }
  100% { transform: translate(2.5%, 2%) scale(1.06); }
}
@keyframes ha-pv-ring-pulse {
  0% { transform: scale(0.76); opacity: 0.65; }
  100% { transform: scale(1.42); opacity: 0; }
}
@keyframes ha-pv-logo-in {
  from { opacity: 0; transform: scale(0.82) translateY(6px); }
  to { opacity: 0.94; transform: scale(1) translateY(0); }
}
@keyframes ha-pv-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
}
@keyframes ha-pv-spin {
  to { transform: rotate(360deg); }
}
@keyframes ha-pv-disc-in {
  from { opacity: 0; transform: scale(0.84) rotate(-6deg); }
  to { opacity: 1; transform: scale(1) rotate(0deg); }
}
@keyframes ha-pv-slide {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(240%); }
}
@keyframes ha-pv-default-pulse {
  0%, 100% { opacity: 0.25; }
  50% { opacity: 0.5; }
}
@keyframes ha-pv-g-orbit-a {
  from { transform: rotateX(68deg) rotateZ(-18deg) rotate(0deg); }
  to { transform: rotateX(68deg) rotateZ(-18deg) rotate(360deg); }
}
@keyframes ha-pv-g-orbit-b {
  from { transform: rotateX(66deg) rotateZ(22deg) rotate(0deg); }
  to { transform: rotateX(66deg) rotateZ(22deg) rotate(360deg); }
}
@keyframes ha-pv-g-portrait-in {
  from { opacity: 0; transform: translateY(18px) scale(0.92); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes ha-pv-g-twinkle {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.18); }
}

[data-ha-hide-seasonal-pill="1"] {
  display: none !important;
}
`;

const SEASONAL_HIDE_LABELS = new Set([
  'hide snow',
  '隐藏飘雪',
  '隱藏飄雪',
  '雪を非表示',
  '눈 숨기기',
]);

const SEASONAL_HIDE_ARIA = new Set([
  'hide seasonal touches',
  '隐藏节日氛围点缀',
  '隱藏節日氛圍點綴',
  '季節の演出を非表示',
  '시즌 효과 숨기기',
]);

export class AppearanceManager {
  private prefs: AppearancePreferences;
  private installedThemes: InstalledThemeMeta[] = [];
  private themeBundleCache = new Map<string, ThemeBundle>();
  private activeThemeBundle: ThemeBundle | null = null;
  private activeComposerFx: ComposerEffectId = 'default';
  private installedPets: InstalledPetMeta[] = [];
  private petBundleCache = new Map<string, PetBundlePayload>();
  private listeners = new Set<(prefs: AppearancePreferences) => void>();
  private schemeObserver: MutationObserver | null = null;
  private composerObserver: MutationObserver | null = null;
  private composerResizeObserver: ResizeObserver | null = null;
  private observedComposerEl: HTMLElement | null = null;
  private composerRafId: number | null = null;
  private seasonalPillRafId: number | null = null;
  private composerBurstUntil = 0;
  private lastComposerDecoKey = '';
  private composerDecoEl: HTMLDivElement | null = null;
  private mediaQuery: MediaQueryList | null = null;
  private previewTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.prefs = this.loadLocalPrefs();
  }

  start(): void {
    this.ensureStyle();
    this.ensureBackdrop();
    this.ensureComposerDeco();
    this.applyToDom();
    this.watchColorScheme();
    this.watchComposerDeco();
    this.watchMainProcessPrefs();
    void this.hydrateFromMainProcess();
    this.notifyWhenAppReady();
  }

  getPreferences(): AppearancePreferences {
    return { ...this.prefs };
  }

  getInstalledThemes(): InstalledThemeMeta[] {
    return [...this.installedThemes];
  }

  getInstalledPets(): InstalledPetMeta[] {
    return [...this.installedPets];
  }

  getActiveBubbleStyle(): ThemeBubbleStyle {
    const base = isBuiltinThemeId(this.prefs.activeThemeId)
      ? BUILTIN_THEMES[this.prefs.activeThemeId].bubble
      : BUILTIN_THEMES.default.bubble;
    const bundle = this.activeThemeBundle;
    if (!bundle || bundle.id !== this.prefs.activeThemeId) {
      return { ...base };
    }
    const b = bundle.meta.bubble ?? {};
    return {
      lightBg: b.lightBg || base.lightBg,
      lightText: b.lightText || base.lightText,
      lightBorder: b.lightBorder || base.lightBorder,
      lightShadow: b.lightShadow || base.lightShadow,
      darkBg: b.darkBg || base.darkBg,
      darkText: b.darkText || base.darkText,
      darkBorder: b.darkBorder || base.darkBorder,
      darkShadow: b.darkShadow || base.darkShadow,
      frameDataUrl: bundle.assets.bubbleFrameDataUrl,
      frameSlice: b.frameSlice !== undefined ? String(b.frameSlice) : '24',
      frameWidth: typeof b.frameWidth === 'number' ? b.frameWidth : 12,
      badgeDataUrl: bundle.assets.bubbleBadgeDataUrl,
      badgeSize: typeof b.badgeSize === 'number' ? b.badgeSize : 20,
    };
  }

  async selectTheme(themeId: string): Promise<AppearancePreferences> {
    const next = await this.updatePreferences({ activeThemeId: themeId });
    await this.ensureActiveThemeBundleLoaded();
    return next;
  }

  async importThemePackage(): Promise<{ ok: boolean; canceled?: boolean; error?: string }> {
    const invoke = getIpcInvoke();
    if (!invoke) return { ok: false, error: 'no-ipc' };
    try {
      const res = (await invoke('gravmate:import-ha-theme')) as
        | { canceled?: boolean; error?: string; themes?: InstalledThemeMeta[]; prefs?: unknown }
        | null;
      if (!res || res.canceled) return { ok: false, canceled: true };
      if (res.error) return { ok: false, error: res.error };
      if (Array.isArray(res.themes)) {
        this.installedThemes = res.themes;
      }
      if (res.prefs) {
        this.prefs = sanitizeAppearancePrefs(res.prefs);
        this.saveLocalPrefs(this.prefs);
      }
      this.themeBundleCache.delete(this.prefs.activeThemeId);
      await this.ensureActiveThemeBundleLoaded();
      this.applyToDom();
      this.notify();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }

  async deleteTheme(themeId: string): Promise<void> {
    const invoke = getIpcInvoke();
    if (!invoke) return;
    try {
      const res = (await invoke('gravmate:delete-theme', themeId)) as
        | { ok?: boolean; themes?: InstalledThemeMeta[]; prefs?: unknown }
        | null;
      this.themeBundleCache.delete(themeId);
      if (this.activeThemeBundle?.id === themeId) {
        this.activeThemeBundle = null;
      }
      if (res && Array.isArray(res.themes)) {
        this.installedThemes = res.themes;
      }
      if (res?.prefs) {
        this.prefs = sanitizeAppearancePrefs(res.prefs);
        this.saveLocalPrefs(this.prefs);
      }
      await this.ensureActiveThemeBundleLoaded();
      this.applyToDom();
      this.notify();
    } catch {
      // ignore
    }
  }

  private async ensureActiveThemeBundleLoaded(): Promise<ThemeBundle | null> {
    const id = this.prefs.activeThemeId;
    if (isBuiltinThemeId(id)) {
      this.activeThemeBundle = null;
      return null;
    }
    const cached = this.themeBundleCache.get(id);
    if (cached) {
      this.activeThemeBundle = cached;
      this.applyToDom();
      return cached;
    }
    const invoke = getIpcInvoke();
    if (!invoke) return null;
    try {
      const bundle = (await invoke('gravmate:get-theme-bundle', id)) as ThemeBundle | null;
      if (bundle && bundle.id === id) {
        this.themeBundleCache.set(id, bundle);
        if (this.prefs.activeThemeId === id) {
          this.activeThemeBundle = bundle;
          this.applyToDom();
          this.notify();
        }
        return bundle;
      }
    } catch {
      // ignore
    }
    return null;
  }

  async getPetBundle(petId: string): Promise<PetBundlePayload | null> {
    if (!petId || petId === 'gemini') return null;
    const cached = this.petBundleCache.get(petId);
    if (cached) return cached;
    const invoke = getIpcInvoke();
    if (!invoke) return null;
    try {
      const res = (await invoke('gravmate:get-pet-sheet', petId)) as
        | {
            id?: string;
            dataUrl?: string;
            defaultFacing?: PetFacing;
            rowFacing?: Record<string, PetFacing>;
            actions?: PetCustomActionAsset[];
          }
        | null;
      if (res?.dataUrl) {
        const bundle: PetBundlePayload = {
          id: res.id || petId,
          dataUrl: res.dataUrl,
          defaultFacing: res.defaultFacing,
          rowFacing: res.rowFacing,
          actions: Array.isArray(res.actions) ? res.actions : [],
        };
        this.petBundleCache.set(petId, bundle);
        return bundle;
      }
    } catch {
      // ignore
    }
    return null;
  }

  async getPetSpritesheet(petId: string): Promise<string | null> {
    const bundle = await this.getPetBundle(petId);
    return bundle?.dataUrl ?? null;
  }

  async importCodexPet(): Promise<{ ok: boolean; canceled?: boolean; error?: string }> {
    const invoke = getIpcInvoke();
    if (!invoke) return { ok: false, error: 'no-ipc' };
    try {
      const res = (await invoke('gravmate:import-codex-pet')) as
        | { canceled?: boolean; error?: string; pets?: InstalledPetMeta[]; prefs?: unknown }
        | null;
      if (!res || res.canceled) return { ok: false, canceled: true };
      if (res.error) return { ok: false, error: res.error };
      if (Array.isArray(res.pets)) {
        this.installedPets = res.pets;
      }
      if (res.prefs) {
        this.prefs = sanitizeAppearancePrefs(res.prefs);
        this.saveLocalPrefs(this.prefs);
      }
      this.notify();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }

  async syncCodexPets(): Promise<{
    ok: boolean;
    imported: { id: string; displayName: string }[];
    skipped: { id: string; displayName: string }[];
    totalFound: number;
    error?: string;
  }> {
    const invoke = getIpcInvoke();
    if (!invoke) return { ok: false, imported: [], skipped: [], totalFound: 0, error: 'no-ipc' };
    try {
      const res = (await invoke('gravmate:sync-codex-pets')) as
        | {
            ok?: boolean;
            imported?: { id: string; displayName: string }[];
            skipped?: { id: string; displayName: string }[];
            totalFound?: number;
            pets?: InstalledPetMeta[];
            prefs?: unknown;
            error?: string;
          }
        | null;
      if (!res || !res.ok) {
        return { ok: false, imported: [], skipped: [], totalFound: 0, error: res?.error ?? 'sync-failed' };
      }
      if (Array.isArray(res.pets)) {
        this.installedPets = res.pets;
      }
      if (res.prefs) {
        this.prefs = sanitizeAppearancePrefs(res.prefs);
        this.saveLocalPrefs(this.prefs);
      }
      this.notify();
      return {
        ok: true,
        imported: Array.isArray(res.imported) ? res.imported : [],
        skipped: Array.isArray(res.skipped) ? res.skipped : [],
        totalFound: typeof res.totalFound === 'number' ? res.totalFound : 0,
      };
    } catch (err) {
      return { ok: false, imported: [], skipped: [], totalFound: 0, error: String(err) };
    }
  }

  syncDesktopPetState(payload: {
    state: string;
    bubbleText: string;
    bubbleEnabled: boolean;
    isDark: boolean;
    bubbleStyle?: ThemeBubbleStyle;
    customActionId?: string;
    customActionUntil?: number;
  }): void {
    const invoke = getIpcInvoke();
    if (!invoke) return;
    void invoke('gravmate:pet-sync-state', {
      ...payload,
      bubbleStyle: payload.bubbleStyle ?? this.getActiveBubbleStyle(),
    }).catch(() => {});
  }

  onRemotePetAction(
    listener: (payload: { actionId?: string; until?: number; bubbleText?: string; bubbleUntil?: number }) => void,
  ): () => void {
    const on = getIpcOn();
    if (!on) return () => {};
    return on('gravmate:pet-remote-action', (raw) => {
      if (raw && typeof raw === 'object') {
        listener(raw as { actionId?: string; until?: number; bubbleText?: string; bubbleUntil?: number });
      }
    });
  }

  async deletePet(petId: string): Promise<void> {
    const invoke = getIpcInvoke();
    if (!invoke) return;
    try {
      const res = (await invoke('gravmate:delete-pet', petId)) as
        | { ok?: boolean; pets?: InstalledPetMeta[]; prefs?: unknown }
        | null;
      this.petBundleCache.delete(petId);
      if (res && Array.isArray(res.pets)) {
        this.installedPets = res.pets;
      }
      if (res?.prefs) {
        this.prefs = sanitizeAppearancePrefs(res.prefs);
        this.saveLocalPrefs(this.prefs);
      }
      this.notify();
    } catch {
      // ignore
    }
  }

  subscribe(listener: (prefs: AppearancePreferences) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async updatePreferences(partial: Partial<AppearancePreferences>): Promise<AppearancePreferences> {
    this.prefs = sanitizeAppearancePrefs({ ...this.prefs, ...partial });
    this.saveLocalPrefs(this.prefs);
    this.applyToDom();
    this.notify();

    const invoke = getIpcInvoke();
    if (invoke) {
      try {
        await invoke('gravmate:save-appearance-prefs', this.prefs);
      } catch {
        // Keep localStorage preference even if IPC is unavailable (e.g. before restart)
      }
    }
    return this.getPreferences();
  }

  async previewActiveThemeSplash(hintText?: string): Promise<void> {
    const id = this.prefs.activeThemeId;
    if (isBuiltinThemeId(id)) {
      this.previewStartupAnimation(BUILTIN_THEMES[id].splash, hintText);
      return;
    }
    const bundle = await this.ensureActiveThemeBundleLoaded();
    if (bundle?.meta.splash?.type === 'media' && bundle.assets.splashMediaDataUrl) {
      const barColors = Array.isArray(bundle.meta.composer?.colors)
        ? bundle.meta.composer.colors.filter((c) => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c.trim())).slice(0, 4)
        : undefined;
      this.previewMediaSplash(bundle.assets.splashMediaDataUrl, bundle.assets.splashIsVideo, hintText, barColors);
      return;
    }
    const preset = bundle?.meta.splash?.preset;
    this.previewStartupAnimation(preset && preset !== 'custom-media' ? preset : 'default', hintText);
  }

  previewStartupAnimation(mode: StartupAnimationId, hintText?: string): void {
    this.dismissPreview(true);
    if (!document.body) return;

    if (mode === 'custom-media') {
      void this.previewActiveThemeSplash(hintText);
      return;
    }

    const isDark = detectDarkMode();
    const bg = isDark ? '#070708' : '#FFFFFF';
    const fg = isDark ? '#FFFFFF' : '#0A0A0C';

    const overlay = document.createElement('div');
    overlay.id = PREVIEW_ID;
    overlay.setAttribute('data-ha-ignore', 'true');
    overlay.style.background = bg;
    overlay.style.color = fg;

    const logoSvg = `<svg viewBox="0 0 180 180" fill="none" style="width:100%;height:100%"><path d="${LOGO_PATH}" fill="currentColor"/></svg>`;

    if (mode === 'default') {
      overlay.innerHTML = `
        <div class="ha-pv-stage">
          <div style="width:64px;height:64px;animation:ha-pv-default-pulse 2.2s infinite ease-in-out">${logoSvg}</div>
        </div>
      `;
    } else if (mode === 'gemini') {
      overlay.style.background = '#0c0d24';
      overlay.style.color = '#f8f7ff';
      overlay.innerHTML = `
        <div style="position:fixed;inset:-4%;background:url('${GEMINI_THEME_BG_DARK_DATA_URL}') center/cover no-repeat;opacity:0.92;animation:ha-pv-aurora-drift 8s ease-in-out infinite alternate;"></div>
        <div style="position:fixed;inset:0;background:
          radial-gradient(46% 42% at 50% 48%, rgba(124,140,255,0.22), transparent 72%),
          radial-gradient(34% 34% at 38% 58%, rgba(244,114,208,0.18), transparent 70%),
          radial-gradient(34% 34% at 62% 40%, rgba(245,185,81,0.14), transparent 70%);"></div>
        <div class="ha-pv-stage" style="gap:14px">
          <div style="position:relative;width:320px;height:320px;display:flex;align-items:center;justify-content:center">
            <div style="position:absolute;inset:12px;border-radius:50%;border:1.5px solid rgba(245,185,81,0.42);animation:ha-pv-g-orbit-a 4.8s linear infinite">
              <div style="position:absolute;top:-4px;left:50%;width:8px;height:8px;margin-left:-4px;border-radius:50%;background:#F5B951;box-shadow:0 0 14px #F5B951,0 0 26px rgba(245,185,81,0.8)"></div>
            </div>
            <div style="position:absolute;inset:24px;border-radius:50%;border:1.5px solid rgba(244,114,208,0.45);animation:ha-pv-g-orbit-b 6.2s linear infinite reverse">
              <div style="position:absolute;top:-4px;left:50%;width:8px;height:8px;margin-left:-4px;border-radius:50%;background:#F472D0;box-shadow:0 0 14px #F472D0,0 0 26px rgba(244,114,208,0.85)"></div>
            </div>
            <span style="position:absolute;top:26px;left:32px;z-index:4;color:#F5B951;font-size:16px;text-shadow:0 0 12px rgba(245,185,81,0.85);animation:ha-pv-g-twinkle 2.2s ease-in-out infinite">✦</span>
            <span style="position:absolute;top:56px;right:24px;z-index:4;color:#F472D0;font-size:20px;text-shadow:0 0 14px rgba(244,114,208,0.9);animation:ha-pv-g-twinkle 2.2s ease-in-out 0.6s infinite">✦</span>
            <span style="position:absolute;bottom:48px;left:22px;z-index:4;color:#7C8CFF;font-size:13px;animation:ha-pv-g-twinkle 2.2s ease-in-out 1.1s infinite">✦</span>
            <img src="${GEMINI_SPLASH_PORTRAIT_DATA_URL}" alt="Gemini" style="position:relative;z-index:3;height:292px;width:auto;filter:drop-shadow(0 12px 32px rgba(94,74,227,0.52)) drop-shadow(0 0 18px rgba(244,114,208,0.28));opacity:0;animation:ha-pv-g-portrait-in 760ms cubic-bezier(0.16,1,0.3,1) 120ms forwards, ha-pv-float 3.6s ease-in-out 880ms infinite" />
          </div>
          <div style="font-size:20px;font-weight:700;letter-spacing:0.34em;background:linear-gradient(90deg,#93C5FD,#C47DFF,#F472D0,#F5B951);-webkit-background-clip:text;-webkit-text-fill-color:transparent;opacity:0;animation:ha-pv-fade-up 560ms cubic-bezier(0.16,1,0.3,1) 260ms forwards">GEMINI</div>
          <div style="font-size:10.5px;letter-spacing:0.24em;text-transform:uppercase;color:rgba(236,233,254,0.62);opacity:0;animation:ha-pv-fade-up 560ms cubic-bezier(0.16,1,0.3,1) 360ms forwards">A SMALL STAR IN A BIG WORLD</div>
          <div style="width:148px;height:2px;border-radius:999px;overflow:hidden;background:rgba(255,255,255,0.14);margin-top:4px">
            <div style="width:48%;height:100%;border-radius:999px;background:linear-gradient(90deg,#7C8CFF,#F472D0,#F5B951);animation:ha-pv-slide 1.2s cubic-bezier(0.4,0,0.2,1) infinite"></div>
          </div>
        </div>
      `;
    } else if (mode === 'aurora') {
      overlay.innerHTML = `
        <div style="position:fixed;inset:-25%;background:
          radial-gradient(44% 40% at 30% 36%, ${isDark ? 'rgba(56,189,248,0.24)' : 'rgba(56,189,248,0.14)'}, transparent 74%),
          radial-gradient(40% 38% at 70% 42%, ${isDark ? 'rgba(99,102,241,0.24)' : 'rgba(99,102,241,0.13)'}, transparent 74%),
          radial-gradient(38% 36% at 52% 68%, ${isDark ? 'rgba(167,139,250,0.18)' : 'rgba(167,139,250,0.10)'}, transparent 74%);
          filter:blur(44px);animation:ha-pv-aurora-drift 6.5s ease-in-out infinite alternate;"></div>
        <div class="ha-pv-stage">
          <div style="position:relative;width:92px;height:92px;display:flex;align-items:center;justify-content:center">
            <div style="position:absolute;inset:0;border-radius:50%;border:1.25px solid ${isDark ? 'rgba(125,211,252,0.34)' : 'rgba(56,189,248,0.28)'};animation:ha-pv-ring-pulse 2.4s cubic-bezier(0.16,1,0.3,1) infinite"></div>
            <div style="position:absolute;inset:0;border-radius:50%;border:1.25px solid ${isDark ? 'rgba(165,180,252,0.30)' : 'rgba(99,102,241,0.20)'};animation:ha-pv-ring-pulse 2.4s cubic-bezier(0.16,1,0.3,1) 0.8s infinite"></div>
            <div style="width:52px;height:52px;position:relative;z-index:2;filter:drop-shadow(0 6px 20px ${isDark ? 'rgba(56,189,248,0.36)' : 'rgba(99,102,241,0.20)'});animation:ha-pv-logo-in 680ms cubic-bezier(0.16,1,0.3,1) forwards, ha-pv-float 3.4s ease-in-out 680ms infinite">${logoSvg}</div>
          </div>
          <div class="ha-pv-wordmark">Antigravity</div>
        </div>
      `;
    } else if (mode === 'forest') {
      overlay.innerHTML = `
        <div style="position:fixed;inset:-25%;background:
          radial-gradient(46% 40% at 32% 38%, ${isDark ? 'rgba(16,185,129,0.22)' : 'rgba(16,185,129,0.13)'}, transparent 74%),
          radial-gradient(42% 38% at 68% 54%, ${isDark ? 'rgba(20,184,166,0.18)' : 'rgba(52,211,153,0.11)'}, transparent 74%);
          filter:blur(46px);animation:ha-pv-aurora-drift 7.5s ease-in-out infinite alternate;"></div>
        <div class="ha-pv-stage">
          <div style="position:relative;width:96px;height:96px;display:flex;align-items:center;justify-content:center">
            <div style="position:absolute;inset:0;border-radius:50%;border:1.25px solid ${isDark ? 'rgba(52,211,153,0.32)' : 'rgba(16,185,129,0.26)'};animation:ha-pv-ring-pulse 2.8s cubic-bezier(0.16,1,0.3,1) infinite"></div>
            <div style="position:absolute;inset:0;border-radius:50%;border:1.25px solid ${isDark ? 'rgba(45,212,191,0.26)' : 'rgba(20,184,166,0.20)'};animation:ha-pv-ring-pulse 2.8s cubic-bezier(0.16,1,0.3,1) 0.95s infinite"></div>
            <div style="width:52px;height:52px;position:relative;z-index:2;filter:drop-shadow(0 6px 20px ${isDark ? 'rgba(16,185,129,0.34)' : 'rgba(16,185,129,0.20)'});animation:ha-pv-logo-in 700ms cubic-bezier(0.16,1,0.3,1) forwards, ha-pv-float 3.8s ease-in-out 700ms infinite">${logoSvg}</div>
          </div>
          <div class="ha-pv-wordmark">Antigravity</div>
        </div>
      `;
    } else if (mode === 'amber') {
      overlay.innerHTML = `
        <div style="position:fixed;inset:-25%;background:
          radial-gradient(46% 40% at 32% 38%, ${isDark ? 'rgba(245,158,11,0.24)' : 'rgba(245,158,11,0.15)'}, transparent 74%),
          radial-gradient(42% 38% at 68% 54%, ${isDark ? 'rgba(251,146,60,0.20)' : 'rgba(251,191,36,0.14)'}, transparent 74%);
          filter:blur(46px);animation:ha-pv-aurora-drift 7.5s ease-in-out infinite alternate;"></div>
        <div class="ha-pv-stage">
          <div style="position:relative;width:96px;height:96px;display:flex;align-items:center;justify-content:center">
            <div style="position:absolute;inset:0;border-radius:50%;border:1.25px solid ${isDark ? 'rgba(251,191,36,0.34)' : 'rgba(245,158,11,0.28)'};animation:ha-pv-ring-pulse 2.8s cubic-bezier(0.16,1,0.3,1) infinite"></div>
            <div style="position:absolute;inset:0;border-radius:50%;border:1.25px solid ${isDark ? 'rgba(251,146,60,0.28)' : 'rgba(217,119,6,0.22)'};animation:ha-pv-ring-pulse 2.8s cubic-bezier(0.16,1,0.3,1) 0.95s infinite"></div>
            <div style="width:52px;height:52px;position:relative;z-index:2;filter:drop-shadow(0 6px 20px ${isDark ? 'rgba(245,158,11,0.38)' : 'rgba(245,158,11,0.24)'});animation:ha-pv-logo-in 700ms cubic-bezier(0.16,1,0.3,1) forwards, ha-pv-float 3.8s ease-in-out 700ms infinite">${logoSvg}</div>
          </div>
          <div class="ha-pv-wordmark">Antigravity</div>
        </div>
      `;
    } else if (mode === 'orbit') {
      overlay.innerHTML = `
        <div class="ha-pv-stage">
          <div style="position:relative;width:128px;height:128px;display:flex;align-items:center;justify-content:center">
            <div style="position:absolute;inset:0;border-radius:50%;border:1px solid ${isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)'};animation:ha-pv-spin 3.8s linear infinite">
              <div style="position:absolute;top:-3.5px;left:50%;width:7px;height:7px;margin-left:-3.5px;border-radius:50%;background:${isDark ? '#60A5FA' : '#2563EB'};box-shadow:0 0 12px ${isDark ? '#60A5FA' : 'rgba(37,99,235,0.6)'}"></div>
            </div>
            <div style="position:absolute;inset:14px;border-radius:50%;border:1px dashed ${isDark ? 'rgba(192,132,252,0.24)' : 'rgba(124,58,237,0.2)'};animation:ha-pv-spin 5.4s linear reverse infinite">
              <div style="position:absolute;top:-2.5px;left:50%;width:5px;height:5px;margin-left:-2.5px;border-radius:50%;background:${isDark ? '#C084FC' : '#7C3AED'};box-shadow:0 0 10px ${isDark ? '#C084FC' : 'rgba(124,58,237,0.5)'}"></div>
            </div>
            <div style="width:48px;height:48px;animation:ha-pv-logo-in 640ms cubic-bezier(0.16,1,0.3,1) forwards">${logoSvg}</div>
          </div>
          <div class="ha-pv-wordmark">Antigravity</div>
        </div>
      `;
    } else if (mode === 'prism') {
      overlay.innerHTML = `
        <div class="ha-pv-stage">
          <div style="position:relative;width:108px;height:108px;display:flex;align-items:center;justify-content:center">
            <div style="position:absolute;inset:0;border-radius:50%;background:conic-gradient(from 0deg,#38bdf8,#818cf8,#c084fc,#f472b6,#38bdf8);filter:blur(14px);opacity:${isDark ? '0.62' : '0.42'};animation:ha-pv-spin 2.8s linear infinite"></div>
            <div style="position:relative;z-index:2;width:82px;height:82px;border-radius:26px;background:${isDark ? 'rgba(15,17,23,0.86)' : 'rgba(255,255,255,0.88)'};border:1px solid ${isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.08)'};box-shadow:0 12px 32px ${isDark ? 'rgba(0,0,0,0.45)' : 'rgba(15,23,42,0.08)'};display:flex;align-items:center;justify-content:center;animation:ha-pv-disc-in 620ms cubic-bezier(0.16,1,0.3,1) forwards">
              <div style="width:44px;height:44px;opacity:0.92">${logoSvg}</div>
            </div>
          </div>
          <div class="ha-pv-wordmark">Antigravity</div>
        </div>
      `;
    } else {
      overlay.innerHTML = `
        <div class="ha-pv-stage">
          <div style="width:52px;height:52px;animation:ha-pv-logo-in 520ms cubic-bezier(0.16,1,0.3,1) forwards">${logoSvg}</div>
          <div style="width:112px;height:2px;border-radius:999px;overflow:hidden;background:${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.1)'}">
            <div style="width:46%;height:100%;border-radius:999px;background:currentColor;opacity:0.72;animation:ha-pv-slide 1.15s cubic-bezier(0.4,0,0.2,1) infinite"></div>
          </div>
        </div>
      `;
    }

    if (hintText) {
      const hint = document.createElement('div');
      hint.className = 'ha-pv-hint';
      hint.textContent = hintText;
      overlay.appendChild(hint);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.dismissPreview(false);
      }
    };
    overlay.addEventListener('click', () => this.dismissPreview(false));
    window.addEventListener('keydown', onKeyDown, { once: true });
    (overlay as HTMLDivElement & { __haCleanup?: () => void }).__haCleanup = () => {
      window.removeEventListener('keydown', onKeyDown);
    };

    document.body.appendChild(overlay);
    this.previewTimer = setTimeout(() => this.dismissPreview(false), 1800);
  }

  private previewMediaSplash(dataUrl: string, isVideo: boolean, hintText?: string, barColors?: string[]): void {
    this.dismissPreview(true);
    if (!document.body) return;

    const overlay = document.createElement('div');
    overlay.id = PREVIEW_ID;
    overlay.setAttribute('data-ha-ignore', 'true');
    overlay.style.background = '#0c0d24';
    overlay.style.color = '#ffffff';
    if (isVideo) {
      overlay.style.transition =
        'opacity 680ms cubic-bezier(0.22,1,0.36,1), transform 680ms cubic-bezier(0.22,1,0.36,1), filter 680ms cubic-bezier(0.22,1,0.36,1)';
    } else {
      overlay.classList.add('ha-preview-static-media');
    }

    if (isVideo) {
      const video = document.createElement('video');
      video.src = dataUrl;
      video.autoplay = true;
      video.muted = true;
      video.playsInline = true;
      video.style.width = '100%';
      video.style.height = '100%';
      video.style.objectFit = 'cover';
      let fading = false;
      const triggerBlend = () => {
        if (fading) return;
        fading = true;
        this.dismissPreview(false);
      };
      video.addEventListener('timeupdate', () => {
        if (!fading && Number.isFinite(video.duration) && video.duration > 0.8 && video.duration - video.currentTime <= 0.45) {
          triggerBlend();
        }
      });
      video.addEventListener('ended', triggerBlend, { once: true });
      overlay.appendChild(video);
    } else {
      const img = document.createElement('img');
      img.src = dataUrl;
      img.alt = '';
      img.style.width = '100%';
      img.style.height = '100%';
      img.style.objectFit = 'cover';
      overlay.appendChild(img);

      const colors = barColors && barColors.length >= 2 ? barColors : ['#7C8CFF', '#F472D0', '#F5B951'];
      const bar = document.createElement('div');
      bar.style.position = 'fixed';
      bar.style.left = '50%';
      bar.style.bottom = '54px';
      bar.style.transform = 'translateX(-50%)';
      bar.style.zIndex = '2';
      bar.style.width = '180px';
      bar.style.height = '3px';
      bar.style.borderRadius = '999px';
      bar.style.overflow = 'hidden';
      bar.style.background = 'rgba(255, 255, 255, 0.22)';
      bar.style.boxShadow = '0 2px 10px rgba(0, 0, 0, 0.28)';
      bar.style.pointerEvents = 'none';

      const fill = document.createElement('div');
      fill.style.width = '44%';
      fill.style.height = '100%';
      fill.style.borderRadius = '999px';
      fill.style.background = `linear-gradient(90deg, ${colors.join(', ')})`;
      fill.style.animation = 'ha-pv-slide 1.2s cubic-bezier(0.4, 0, 0.2, 1) infinite';
      bar.appendChild(fill);
      overlay.appendChild(bar);
    }

    if (hintText) {
      const hint = document.createElement('div');
      hint.className = 'ha-pv-hint';
      hint.textContent = hintText;
      overlay.appendChild(hint);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.dismissPreview(false);
      }
    };
    overlay.addEventListener('click', () => this.dismissPreview(false));
    window.addEventListener('keydown', onKeyDown, { once: true });
    (overlay as HTMLDivElement & { __haCleanup?: () => void }).__haCleanup = () => {
      window.removeEventListener('keydown', onKeyDown);
    };

    document.body.appendChild(overlay);
    this.previewTimer = setTimeout(() => this.dismissPreview(false), isVideo ? 8000 : 3200);
  }

  private dismissPreview(immediate: boolean): void {
    if (this.previewTimer) {
      clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    const el = document.getElementById(PREVIEW_ID) as (HTMLDivElement & { __haCleanup?: () => void }) | null;
    if (!el) return;
    el.__haCleanup?.();
    if (immediate) {
      el.remove();
      return;
    }
    el.classList.add('ha-preview-leaving');
    setTimeout(() => el.remove(), 700);
  }

  private notifyWhenAppReady(): void {
    const invoke = getIpcInvoke();
    if (!invoke || typeof document === 'undefined' || !document.body) return;

    let notified = false;
    let observer: MutationObserver | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      observer?.disconnect();
      observer = null;
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (settleTimer) {
        clearTimeout(settleTimer);
        settleTimer = null;
      }
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const sendReady = () => {
      if (notified) return;
      notified = true;
      cleanup();
      const fire = () => {
        void invoke('gravmate:splash-ready').catch(() => {});
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => requestAnimationFrame(fire));
      } else {
        setTimeout(fire, 32);
      }
    };

    const isVisible = (el: Element | null): boolean => {
      if (!el || el.closest('[data-ha-ignore="true"]')) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return false;
      try {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
          return false;
        }
      } catch {
        // ignore
      }
      return true;
    };

    const hasCenterLoadingIndicator = (): boolean => {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      const candidates = document.querySelectorAll(
        '[role="progressbar"], .animate-spin, [data-testid*="loading" i], [aria-label*="loading" i], [aria-busy="true"]',
      );
      for (const el of candidates) {
        if (!isVisible(el)) continue;
        const rect = el.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const nearCenter = Math.abs(cx - vw / 2) < vw * 0.28 && Math.abs(cy - vh / 2) < vh * 0.28;
        const coversScreen = rect.width >= vw * 0.45 && rect.height >= vh * 0.45;
        if (nearCenter || coversScreen) return true;
      }
      return false;
    };

    const isAppShellReady = (): boolean => {
      // Never dismiss the startup overlay while a centered/full-screen React loading animation is active
      if (hasCenterLoadingIndicator()) return false;

      // Workspace is ready once the main composer / editor is visibly mounted
      for (const el of document.querySelectorAll('[contenteditable="true"], textarea')) {
        if (!isVisible(el)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width >= 100 && rect.height >= 20) {
          return true;
        }
      }

      // Also release on explicit sign-in / onboarding screens (never match generic toolbar or loading buttons)
      const authBtnRe = /^(sign\s*in|log\s*in|continue|get\s*started|登录|开始使用|继续)/i;
      for (const btn of document.querySelectorAll('button')) {
        if (!isVisible(btn)) continue;
        const rect = btn.getBoundingClientRect();
        if (rect.width < 60 || rect.height < 24) continue;
        const text = btn.textContent?.trim() ?? '';
        if (authBtnRe.test(text)) return true;
      }

      return false;
    };

    const evaluateReadiness = () => {
      if (notified) return;
      if (isAppShellReady()) {
        if (!settleTimer) {
          // Confirm the workspace stays mounted (and does not flip back to a spinner) for 260ms
          settleTimer = setTimeout(() => {
            settleTimer = null;
            if (!notified && isAppShellReady()) {
              sendReady();
            }
          }, 260);
        }
      } else if (settleTimer) {
        clearTimeout(settleTimer);
        settleTimer = null;
      }
    };

    evaluateReadiness();
    observer = new MutationObserver(evaluateReadiness);
    observer.observe(document.body, { childList: true, subtree: true });
    pollTimer = setInterval(evaluateReadiness, 140);
    fallbackTimer = setTimeout(sendReady, 12000);
  }

  private applyRemotePrefs(remote: unknown): void {
    if (!remote || typeof remote !== 'object') return;
    const sanitized = sanitizeAppearancePrefs(remote);
    if (JSON.stringify(sanitized) === JSON.stringify(this.prefs)) return;
    this.prefs = sanitized;
    this.saveLocalPrefs(this.prefs);
    this.applyToDom();
    this.notify();
  }

  private watchMainProcessPrefs(): void {
    const on = getIpcOn();
    if (on) {
      try {
        on('gravmate:appearance-prefs-changed', (remote) => {
          this.applyRemotePrefs(remote);
        });
      } catch {
        // ignore
      }
    }
    window.addEventListener('focus', () => {
      const invoke = getIpcInvoke();
      if (!invoke) return;
      void invoke('gravmate:get-appearance-prefs')
        .then((remote) => this.applyRemotePrefs(remote))
        .catch(() => {});
    });
  }

  private async hydrateFromMainProcess(): Promise<void> {
    const invoke = getIpcInvoke();
    if (!invoke) return;

    try {
      const remote = await invoke('gravmate:get-appearance-prefs');
      this.applyRemotePrefs(remote);
    } catch {
      // ignore if IPC not yet installed in older patched asar
    }

    try {
      const themes = (await invoke('gravmate:list-themes')) as InstalledThemeMeta[] | null;
      if (Array.isArray(themes)) {
        this.installedThemes = themes;
        this.notify();
      }
    } catch {
      // ignore
    }

    await this.ensureActiveThemeBundleLoaded();

    try {
      const pets = (await invoke('gravmate:list-pets')) as InstalledPetMeta[] | null;
      if (Array.isArray(pets)) {
        this.installedPets = pets;
        this.notify();
      }
    } catch {
      // ignore
    }
  }

  private watchColorScheme(): void {
    const syncScheme = () => {
      const dark = detectDarkMode();
      const next = dark ? 'dark' : 'light';
      if (document.documentElement.getAttribute('data-ha-color-scheme') !== next) {
        document.documentElement.setAttribute('data-ha-color-scheme', next);
        this.applyToDom();
      }
    };

    syncScheme();

    this.schemeObserver?.disconnect();
    this.schemeObserver = new MutationObserver(syncScheme);
    this.schemeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme'],
    });
    if (document.body) {
      this.schemeObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['class', 'style'],
      });
    }

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      this.mediaQuery.addEventListener?.('change', syncScheme);
    }
  }

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID) || !document.head) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.setAttribute('data-ha-ignore', 'true');
    style.textContent = THEME_CSS;
    document.head.appendChild(style);
  }

  private ensureBackdrop(): HTMLDivElement | null {
    if (!document.body) return null;
    let backdrop = document.getElementById(BACKDROP_ID) as HTMLDivElement | null;
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = BACKDROP_ID;
      backdrop.setAttribute('data-ha-ignore', 'true');
      backdrop.setAttribute('aria-hidden', 'true');

      const preset = document.createElement('div');
      preset.className = 'ha-bg-layer ha-bg-preset';
      for (let i = 1; i <= 4; i++) {
        const orb = document.createElement('span');
        orb.className = `ha-bg-orb ha-bg-orb-${i}`;
        preset.appendChild(orb);
      }

      const img = document.createElement('img');
      img.className = 'ha-bg-layer ha-bg-wallpaper';
      img.alt = '';
      img.decoding = 'async';

      const topRibbon = document.createElement('div');
      topRibbon.className = 'ha-bg-top-ribbon';

      const meteor = document.createElement('div');
      meteor.className = 'ha-bg-meteor';

      backdrop.append(img, preset, meteor, topRibbon);
      document.body.appendChild(backdrop);
    }
    return backdrop;
  }

  private ensureComposerDeco(): HTMLDivElement | null {
    if (!document.body) return null;
    let deco = document.getElementById(COMPOSER_DECO_ID) as HTMLDivElement | null;
    if (!deco) {
      deco = document.createElement('div');
      deco.id = COMPOSER_DECO_ID;
      deco.setAttribute('data-ha-ignore', 'true');
      deco.setAttribute('aria-hidden', 'true');

      const glow = document.createElement('div');
      glow.className = 'ha-cd-glow';
      const ring = document.createElement('div');
      ring.className = 'ha-cd-ring';
      const imageFrame = document.createElement('div');
      imageFrame.className = 'ha-cd-image-frame';
      const s1 = document.createElement('span');
      s1.className = 'ha-cd-spark s1';
      s1.textContent = '✦';
      const s2 = document.createElement('span');
      s2.className = 'ha-cd-spark s2';
      s2.textContent = '✦';
      const leaf = document.createElement('span');
      leaf.className = 'ha-cd-leaf';
      leaf.innerHTML =
        '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" xmlns="http://www.w3.org/2000/svg">' +
        '<path d="M8 14V8.4M8 8.8C7.6 5.3 4.8 3.2 2 3.2C2 6.5 4.2 8.8 7.8 8.8Z" fill="currentColor" fill-opacity="0.9"/>' +
        '<path d="M8.2 9.4C8.6 5.6 11.4 3.4 14.2 3.4C14.2 6.8 11.9 9.4 8.2 9.4Z" fill="currentColor" fill-opacity="0.72"/>' +
        '<path d="M8 14.2V8.2" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>' +
        '</svg>';

      const corners = (['tl', 'tr', 'bl', 'br'] as const).map((pos) => {
        const img = document.createElement('img');
        img.className = `ha-cd-corner ${pos}`;
        img.alt = '';
        img.decoding = 'async';
        return img;
      });

      deco.append(glow, ring, imageFrame, s1, s2, leaf, ...corners);
      document.body.appendChild(deco);
    }
    this.composerDecoEl = deco;
    return deco;
  }

  private findComposerContainer(): HTMLElement | null {
    const editors = document.querySelectorAll<HTMLElement>('[contenteditable="true"], textarea');
    let bestEditor: HTMLElement | null = null;
    let bestScore = -1;
    for (const el of editors) {
      if (el.closest('[data-ha-ignore="true"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 120 || rect.height < 16 || rect.bottom < 0 || rect.top > window.innerHeight) {
        continue;
      }
      const score = rect.top + rect.width * 0.25;
      if (score > bestScore) {
        bestScore = score;
        bestEditor = el;
      }
    }
    if (!bestEditor) return null;

    let node: HTMLElement | null = bestEditor;
    let bestCard: HTMLElement | null = bestEditor;
    for (let i = 0; i < 6 && node && node.parentElement && node.parentElement !== document.body; i++) {
      const rect = node.getBoundingClientRect();
      const cs = getComputedStyle(node);
      const radius = Number.parseFloat(cs.borderTopLeftRadius) || 0;
      const hasBorderOrBg =
        radius >= 10 &&
        rect.width >= 260 &&
        rect.width <= window.innerWidth * 0.92 &&
        rect.height >= 48 &&
        rect.height <= 360;
      if (hasBorderOrBg) {
        bestCard = node;
      }
      node = node.parentElement;
    }
    return bestCard;
  }

  private observeComposerAncestors(composer: HTMLElement): void {
    if (this.observedComposerEl === composer || typeof ResizeObserver !== 'function') return;
    this.observedComposerEl = composer;
    this.composerResizeObserver?.disconnect();
    this.composerResizeObserver = new ResizeObserver(() => {
      this.startComposerDecoBurst(420);
    });
    let cur: HTMLElement | null = composer;
    for (let i = 0; i < 5 && cur && cur !== document.body; i++) {
      this.composerResizeObserver.observe(cur);
      cur = cur.parentElement;
    }
  }

  private syncComposerDeco(): void {
    const deco = this.composerDecoEl ?? this.ensureComposerDeco();
    if (!deco) return;
    if (this.activeComposerFx === 'default') {
      deco.classList.remove('ha-cd-visible');
      this.lastComposerDecoKey = '';
      return;
    }

    const composer = this.findComposerContainer();
    if (!composer) {
      deco.classList.remove('ha-cd-visible');
      this.lastComposerDecoKey = '';
      return;
    }

    this.observeComposerAncestors(composer);

    const rect = composer.getBoundingClientRect();
    const visible =
      rect.width >= 180 &&
      rect.height >= 36 &&
      rect.top >= 40 &&
      rect.bottom <= window.innerHeight + 20;
    if (!visible) {
      deco.classList.remove('ha-cd-visible');
      this.lastComposerDecoKey = '';
      return;
    }

    const cs = getComputedStyle(composer);
    const left = Math.round(rect.left);
    const top = Math.round(rect.top);
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    const radius = Math.max(12, Math.round(Number.parseFloat(cs.borderTopLeftRadius) || 24));
    const focused = Boolean(document.activeElement && composer.contains(document.activeElement));
    const key = `${left}|${top}|${width}|${height}|${radius}|${focused}`;
    if (key !== this.lastComposerDecoKey) {
      this.lastComposerDecoKey = key;
      deco.style.left = `${left}px`;
      deco.style.top = `${top}px`;
      deco.style.width = `${width}px`;
      deco.style.height = `${height}px`;
      deco.style.setProperty('--ha-cd-radius', `${radius}px`);
      deco.setAttribute('data-focused', String(focused));
    }
    deco.classList.add('ha-cd-visible');
  }

  private startComposerDecoBurst(durationMs: number): void {
    if (this.activeComposerFx === 'default') return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.composerBurstUntil = Math.max(this.composerBurstUntil, now + durationMs);
    this.scheduleComposerDecoSync();
  }

  private scheduleComposerDecoSync(): void {
    if (this.composerRafId !== null) return;
    const run = (ts?: number) => {
      this.composerRafId = null;
      this.syncComposerDeco();
      const now = typeof ts === 'number' ? ts : (typeof performance !== 'undefined' ? performance.now() : Date.now());
      if (this.activeComposerFx !== 'default' && now < this.composerBurstUntil && typeof requestAnimationFrame === 'function') {
        this.composerRafId = requestAnimationFrame(run);
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      this.composerRafId = requestAnimationFrame(run);
    } else {
      run();
    }
  }

  private scheduleSeasonalPillHide(): void {
    if (this.seasonalPillRafId !== null) return;
    const run = () => {
      this.seasonalPillRafId = null;
      this.hideSeasonalSnowToggle();
    };
    if (typeof requestAnimationFrame === 'function') {
      this.seasonalPillRafId = requestAnimationFrame(run);
    } else {
      run();
    }
  }

  private hideSeasonalSnowToggle(): void {
    if (typeof document === 'undefined' || !document.body) return;
    const candidates = document.querySelectorAll<HTMLElement>('button, [role="button"]');
    for (const el of candidates) {
      if (el.getAttribute('data-ha-hide-seasonal-pill') === '1') continue;
      const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
      const title = (el.getAttribute('title') || '').trim().toLowerCase();
      const text = (el.textContent || '')
        .replace(/[×✕✖]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      if (
        SEASONAL_HIDE_LABELS.has(text) ||
        SEASONAL_HIDE_ARIA.has(aria) ||
        SEASONAL_HIDE_ARIA.has(title)
      ) {
        el.setAttribute('data-ha-hide-seasonal-pill', '1');
      }
    }
  }

  private watchComposerDeco(): void {
    if (typeof document === 'undefined' || !document.body) return;
    const onBurst = () => {
      this.startComposerDecoBurst(480);
      this.scheduleSeasonalPillHide();
    };
    const onImmediate = () => this.scheduleComposerDecoSync();
    this.composerObserver?.disconnect();
    this.composerObserver = new MutationObserver(onBurst);
    this.composerObserver.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', onBurst, { passive: true });
    window.addEventListener('focusin', onImmediate, { passive: true });
    window.addEventListener('focusout', onImmediate, { passive: true });
    document.addEventListener('input', onImmediate, { passive: true });
    document.addEventListener('click', onBurst, { passive: true, capture: true });
    document.addEventListener('transitionrun', onBurst, { passive: true, capture: true });
    document.addEventListener('transitionend', onImmediate, { passive: true, capture: true });
    window.addEventListener(
      'pointermove',
      (ev) => {
        if (ev.buttons > 0) this.startComposerDecoBurst(220);
      },
      { passive: true },
    );
    this.scheduleComposerDecoSync();
    this.scheduleSeasonalPillHide();
  }

  private applyToDom(): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const isDark = detectDarkMode();
    root.setAttribute('data-ha-color-scheme', isDark ? 'dark' : 'light');

    const id = this.prefs.activeThemeId;
    const builtin = isBuiltinThemeId(id) ? BUILTIN_THEMES[id] : null;
    const bundle = !builtin && this.activeThemeBundle?.id === id ? this.activeThemeBundle : null;

    // 1. Background
    let bgMode: VisualThemeId = builtin ? builtin.background : 'default';
    let ambientOrbs = builtin ? builtin.ambientOrbs : false;
    let bgSrc: string | null = null;
    let bgOpacity = 0.24;
    let bgBlur = 0;

    if (builtin?.background === 'gemini') {
      bgSrc = isDark ? GEMINI_THEME_BG_DARK_DATA_URL : GEMINI_THEME_BG_LIGHT_DATA_URL;
    } else if (bundle?.meta.background) {
      const b = bundle.meta.background;
      if (b.type === 'image') {
        bgSrc = isDark
          ? bundle.assets.bgDarkDataUrl || bundle.assets.bgLightDataUrl
          : bundle.assets.bgLightDataUrl || bundle.assets.bgDarkDataUrl;
        bgMode = bgSrc ? 'image' : 'default';
        bgOpacity = typeof b.opacity === 'number' ? Math.min(0.85, Math.max(0.05, b.opacity)) : 0.26;
        bgBlur = typeof b.blur === 'number' ? Math.min(24, Math.max(0, Math.round(b.blur))) : 0;
        ambientOrbs = b.ambientOrbs === true;
      } else if (b.type === 'builtin' && b.preset) {
        bgMode = b.preset;
        if (b.preset === 'gemini') {
          bgSrc = isDark ? GEMINI_THEME_BG_DARK_DATA_URL : GEMINI_THEME_BG_LIGHT_DATA_URL;
        }
        if (typeof b.ambientOrbs === 'boolean') {
          ambientOrbs = b.ambientOrbs;
        } else if (isBuiltinThemeId(b.preset)) {
          ambientOrbs = BUILTIN_THEMES[b.preset].ambientOrbs;
        }
      }
    }

    root.setAttribute('data-ha-theme', bgMode);
    root.setAttribute('data-ha-ambient-orbs', String(ambientOrbs));
    root.style.setProperty('--ha-wallpaper-opacity', String(bgOpacity));
    root.style.setProperty('--ha-wallpaper-blur', `${bgBlur}px`);

    const backdrop = this.ensureBackdrop();
    const img = backdrop?.querySelector<HTMLImageElement>('.ha-bg-wallpaper');
    if (img) {
      if (bgSrc) {
        if (img.src !== bgSrc) img.src = bgSrc;
      } else if (img.hasAttribute('src')) {
        img.removeAttribute('src');
      }
    }

    // 2. Composer Decoration (CSS ring / 9-slice frame image / 4-corner stickers)
    let composerFx: ComposerEffectId = builtin ? builtin.composer : 'default';
    const deco = this.ensureComposerDeco();
    if (deco) {
      let hasFrameImg = false;
      let hasAnyCorner = false;
      const comp = bundle?.meta.composer;
      const frameUrl = bundle?.assets.composerFrameDataUrl || null;
      const corners = bundle?.assets.composerCorners;

      if (frameUrl) {
        hasFrameImg = true;
        deco.style.setProperty('--ha-cd-frame-url', `url("${frameUrl}")`);
        deco.style.setProperty('--ha-cd-frame-slice', String(comp?.frameSlice ?? 28));
        deco.style.setProperty('--ha-cd-frame-width', `${comp?.frameWidth ?? 14}px`);
        deco.style.setProperty('--ha-cd-frame-outset', `${comp?.frameOutset ?? 6}px`);
      } else {
        deco.style.removeProperty('--ha-cd-frame-url');
      }
      deco.setAttribute('data-has-frame', String(hasFrameImg));

      const cornerSize = comp?.corners?.size ?? 28;
      deco.style.setProperty('--ha-cd-corner-size', `${cornerSize}px`);
      for (const pos of ['tl', 'tr', 'bl', 'br'] as const) {
        const el = deco.querySelector<HTMLImageElement>(`.ha-cd-corner.${pos}`);
        const url = corners?.[pos] || null;
        if (el) {
          if (url) {
            hasAnyCorner = true;
            if (el.src !== url) el.src = url;
          } else if (el.hasAttribute('src')) {
            el.removeAttribute('src');
          }
        }
      }

      if (bundle) {
        if (comp?.colors && comp.colors.length >= 2) {
          composerFx = 'custom';
          deco.style.setProperty('--ha-cd-custom-gradient', `linear-gradient(120deg, ${comp.colors.join(', ')})`);
        } else if (comp?.style && comp.style !== 'default') {
          composerFx = comp.style;
        } else if (hasFrameImg || hasAnyCorner) {
          composerFx = 'image';
        }
      }
    }
    this.activeComposerFx = composerFx;
    root.setAttribute('data-ha-composer-fx', composerFx);

    // 3. Bubble Style CSS Custom Properties (used by in-app pet & synced to desktop pet)
    const bubble = this.getActiveBubbleStyle();
    root.style.setProperty('--ha-bubble-bg', isDark ? bubble.darkBg : bubble.lightBg);
    root.style.setProperty('--ha-bubble-text', isDark ? bubble.darkText : bubble.lightText);
    root.style.setProperty('--ha-bubble-border', isDark ? bubble.darkBorder : bubble.lightBorder);
    root.style.setProperty('--ha-bubble-shadow', isDark ? bubble.darkShadow : bubble.lightShadow);
    if (bubble.frameDataUrl) {
      root.setAttribute('data-ha-bubble-frame', 'true');
      root.style.setProperty('--ha-bubble-frame-url', `url("${bubble.frameDataUrl}")`);
      root.style.setProperty('--ha-bubble-frame-slice', bubble.frameSlice || '24');
      root.style.setProperty('--ha-bubble-frame-width', `${bubble.frameWidth ?? 12}px`);
    } else {
      root.removeAttribute('data-ha-bubble-frame');
      root.style.removeProperty('--ha-bubble-frame-url');
    }
    if (bubble.badgeDataUrl) {
      root.setAttribute('data-ha-bubble-badge', 'true');
      root.style.setProperty('--ha-bubble-badge-url', `url("${bubble.badgeDataUrl}")`);
      root.style.setProperty('--ha-bubble-badge-size', `${bubble.badgeSize ?? 20}px`);
    } else {
      root.removeAttribute('data-ha-bubble-badge');
      root.style.removeProperty('--ha-bubble-badge-url');
    }

    this.scheduleComposerDecoSync();
  }

  private notify(): void {
    const snapshot = this.getPreferences();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // ignore listener error
      }
    }
  }

  private loadLocalPrefs(): AppearancePreferences {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_APPEARANCE_PREFS };
      return sanitizeAppearancePrefs(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_APPEARANCE_PREFS };
    }
  }

  private saveLocalPrefs(prefs: AppearancePreferences): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }
}
