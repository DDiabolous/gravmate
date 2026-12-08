import {
  GEMINI_PET_BUILTIN_ACTIONS,
  GEMINI_PET_SHEET_DATA_URL,
  GEMINI_SPLASH_PORTRAIT_DATA_URL,
  GEMINI_THEME_BG_DARK_DATA_URL,
  GEMINI_THEME_BG_LIGHT_DATA_URL,
} from './gemini-assets.ts';

declare const __GRAVMATE_EXTERNAL_ASSETS__: boolean;

interface ThemeAssets {
  dark: string;
  light: string;
  portrait: string;
}

interface PetAssets {
  sheet: string;
  actions: readonly unknown[];
}

function loadAsset<T>(name: string): { value?: T; temporary?: boolean } | undefined {
  const read = (globalThis as Record<string, unknown>).__GRAVMATE_PAYLOAD_ASSET__;
  return typeof read === 'function' ? read(name) as { value?: T; temporary?: boolean } : undefined;
}

let theme: ThemeAssets | undefined;
let pet: PetAssets | undefined;

export function getGeminiThemeAssets(): ThemeAssets {
  if (typeof __GRAVMATE_EXTERNAL_ASSETS__ !== 'undefined' && __GRAVMATE_EXTERNAL_ASSETS__) {
    if (theme) return theme;
    const asset = loadAsset<ThemeAssets>('gemini-theme');
    if (asset?.value && !asset.temporary) theme = asset.value;
    return asset?.value ?? { dark: '', light: '', portrait: '' };
  } else {
    return {
      dark: GEMINI_THEME_BG_DARK_DATA_URL,
      light: GEMINI_THEME_BG_LIGHT_DATA_URL,
      portrait: GEMINI_SPLASH_PORTRAIT_DATA_URL,
    };
  }
}

export function getGeminiPetAssets(): PetAssets {
  if (typeof __GRAVMATE_EXTERNAL_ASSETS__ !== 'undefined' && __GRAVMATE_EXTERNAL_ASSETS__) {
    if (pet) return pet;
    const asset = loadAsset<PetAssets>('gemini-pet');
    if (asset?.value && !asset.temporary) pet = asset.value;
    return asset?.value ?? { sheet: '', actions: [] };
  } else {
    return { sheet: GEMINI_PET_SHEET_DATA_URL, actions: GEMINI_PET_BUILTIN_ACTIONS };
  }
}
