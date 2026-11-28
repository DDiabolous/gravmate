import type { LocaleBundle } from '../types.ts';
import { shouldSkipText } from './skip.ts';

interface CompiledPattern {
  regex: RegExp;
  replace: string;
  translateCaptures?: number[];
  allowCjk?: boolean;
}

export class TextMatcher {
  readonly locale: string;
  private readonly exactMap: Map<string, string>;
  private readonly scopedMaps: Map<string, Map<string, string>>;
  private readonly compiledPatterns: CompiledPattern[];

  constructor(bundle: LocaleBundle) {
    this.locale = bundle.locale;
    this.exactMap = new Map<string, string>();
    for (const [key, value] of Object.entries(bundle.exact)) {
      if (value) {
        this.exactMap.set(key.trim(), value);
      }
    }

    this.scopedMaps = new Map<string, Map<string, string>>();
    if (bundle.scoped) {
      for (const [scope, entries] of Object.entries(bundle.scoped)) {
        const map = new Map<string, string>();
        for (const [key, value] of Object.entries(entries)) {
          if (value !== undefined) {
            map.set(key.trim(), value);
          }
        }
        this.scopedMaps.set(scope, map);
      }
    }

    this.compiledPatterns = bundle.patterns.map((rule) => ({
      regex: new RegExp(rule.pattern, rule.flags ?? ''),
      replace: rule.replace,
      translateCaptures: rule.translateCaptures,
      allowCjk: rule.allowCjk,
    }));
  }

  /**
   * Translates a raw UI string while preserving leading/trailing whitespace.
   * Returns null if no translation rule matches.
   */
  translate(raw: string, scope?: string): string | null {
    const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw);
    if (!match) return null;

    const leading = match[1] ?? '';
    const core = match[2] ?? '';
    const trailing = match[3] ?? '';
    if (!core) return null;

    // Normalize internal consecutive whitespace for matching
    const normalized = core.replace(/\s+/g, ' ');

    // 0. Context-scoped exact override
    if (scope) {
      const scopedHit = this.scopedMaps.get(scope)?.get(normalized);
      if (scopedHit !== undefined) {
        return `${leading}${scopedHit}${trailing}`;
      }
    }

    // 1. Exact lookup
    const exactHit = this.exactMap.get(normalized);
    if (exactHit !== undefined) {
      return `${leading}${exactHit}${trailing}`;
    }

    const skipNonCjkPatterns = shouldSkipText(raw, 400);

    // 2. Regex pattern lookup
    for (const { regex, replace, translateCaptures, allowCjk } of this.compiledPatterns) {
      if (skipNonCjkPatterns && !allowCjk) continue;
      const captures = regex.exec(normalized);
      if (captures) {
        if (translateCaptures) {
          const translated = replace.replace(/\$([1-9]\d*)/g, (token, index: string) => {
            const group = Number(index);
            const value = captures[group];
            if (value === undefined) return token;
            return translateCaptures.includes(group) ? this.exactMap.get(value) ?? value : value;
          });
          return `${leading}${translated}${trailing}`;
        }

        const replaced = normalized.replace(regex, replace);
        if (replaced !== normalized) {
          return `${leading}${replaced}${trailing}`;
        }
      }
    }

    return null;
  }
}
