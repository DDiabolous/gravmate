export interface PatternRule {
  pattern: string;
  flags?: string;
  replace: string;
  translateCaptures?: number[];
  allowCjk?: boolean;
  description?: string;
}

export interface LocaleBundle {
  locale: string;
  exact: Record<string, string>;
  scoped?: Record<string, Record<string, string>>;
  patterns: PatternRule[];
}

export interface RuntimeConfig {
  /** True when a non-English locale is active. Derived from locale. */
  enabled: boolean;
  /** Active locale id: zh-CN | zh-TW | en | ja-JP | ko-KR. */
  locale: string;
  collectUntranslated: boolean;
  debug: boolean;
}

/** Config shape accepted by plugin-UI helpers; locale stays optional for callers. */
export type PluginUiConfig = Pick<RuntimeConfig, 'enabled'> & { locale?: string };

export interface TextRecord {
  original: string;
  translated: string;
}

export interface EngineStats {
  translatedTextNodes: number;
  translatedAttributes: number;
  untranslatedCount: number;
}
