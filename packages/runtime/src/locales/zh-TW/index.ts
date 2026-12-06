import type { LocaleBundle, PatternRule } from '../../types.ts';
import chat from './chat.json' with { type: 'json' };
import common from './common.json' with { type: 'json' };
import models from './models.json' with { type: 'json' };
import patterns from './patterns.json' with { type: 'json' };
import settings from './settings.json' with { type: 'json' };
import sidebar from './sidebar.json' with { type: 'json' };

export const zhTW: LocaleBundle = {
  locale: 'zh-TW',
  exact: {
    ...common,
    ...sidebar,
    ...chat,
    ...settings,
    ...models,
  },
  scoped: {
    'model-selector': {
      New: '最新',
    },
    'onboarding-data-notice': {
      and: '與',
    },
  },
  patterns: patterns as PatternRule[],
};
