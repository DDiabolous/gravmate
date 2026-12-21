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
  /** Whether the supplemental DOM translator is enabled. */
  enabled: boolean;
  /** Active interface locale, including host-only languages. */
  locale: string;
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
}
