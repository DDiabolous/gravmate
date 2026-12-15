import assert from 'node:assert/strict';
import test from 'node:test';
import { PLUGIN_UI_LOCALES } from '../src/locales/plugin-ui.ts';
import {
  DEFAULT_APPEARANCE_PREFS,
  sanitizeAppearancePrefs,
} from '../src/ui/appearance-manager.ts';

test('sanitizeAppearancePrefs validates standard theme and pet preferences', () => {
  assert.deepEqual(sanitizeAppearancePrefs(null), DEFAULT_APPEARANCE_PREFS);
  assert.deepEqual(
    sanitizeAppearancePrefs({
      themePreset: 'gemini',
      petActivity: 'invalid',
    }),
    {
      ...DEFAULT_APPEARANCE_PREFS,
      activeThemeId: 'gemini',
    },
  );
  assert.deepEqual(
    sanitizeAppearancePrefs({
      activeThemeId: 'my-anime-theme',
      activePetId: 'nezu',
      petMode: 'desktop',
      petActivity: 'lively',
      petEnabled: false,
      petBubbleEnabled: false,
      petUserTitle: '  老板\n  ',
    }),
    {
      activeThemeId: 'my-anime-theme',
      activePetId: 'nezu',
      petMode: 'desktop',
      petActivity: 'lively',
      petEnabled: false,
      petBubbleEnabled: false,
      petUserTitle: '老板',
    },
  );
  assert.equal(
    sanitizeAppearancePrefs({ petUserTitle: '12345678901234567890' }).petUserTitle,
    '1234567890123456',
  );
});

test('all 5 plugin-ui locales contain every appearance.* and pet.* key', () => {
  const enKeys = Object.keys(PLUGIN_UI_LOCALES.en!).filter(
    (k) => k.startsWith('appearance.') || k.startsWith('pet.'),
  );
  assert.ok(enKeys.length >= 50);
  for (const [locale, dict] of Object.entries(PLUGIN_UI_LOCALES)) {
    for (const key of enKeys) {
      assert.ok(
        typeof dict[key] === 'string' && dict[key]!.length > 0,
        `Missing plugin-ui key "${key}" in locale "${locale}"`,
      );
    }
  }
});
