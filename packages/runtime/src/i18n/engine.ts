import type { EngineStats, LocaleBundle, TextRecord } from '../types.ts';
import { UntranslatedCollector } from './collector.ts';
import { TextMatcher } from './matcher.ts';
import {
  isCollectableCandidate,
  resolveElementScope,
  shouldSkipCollectedAttribute,
  shouldSkipCollectedText,
  shouldSkipElement,
} from './skip.ts';

const TRANSLATABLE_ATTRS = ['title', 'placeholder', 'aria-label', 'data-tooltip'] as const;
const STANDALONE_ONLY_WORDS = new Set(['No', 'Yes', 'On', 'Off', 'Use']);

export type ScanMode = 'all' | 'untranslated';

export class I18nEngine {
  private matcher: TextMatcher;
  readonly collector: UntranslatedCollector;

  private observer: MutationObserver | null = null;
  private enabled = true;
  private collectUntranslated = false;

  // Track active nodes so we can restore original English instantly on disable
  private readonly textRecords = new WeakMap<Text, TextRecord>();
  private readonly trackedTextNodes = new Set<Text>();

  private readonly attrRecords = new WeakMap<Element, Map<string, TextRecord>>();
  private readonly trackedAttrElements = new Set<Element>();

  // Batch mutation processing to avoid layout thrashing
  private readonly pendingNodes = new Set<Node>();
  private flushScheduled = false;

  constructor(matcher: TextMatcher, collector = new UntranslatedCollector()) {
    this.matcher = matcher;
    this.collector = collector;
  }

  start(root: Node = document.body): void {
    if (!root) return;
    this.stop();

    this.rescan(root);

    this.observer = new MutationObserver((mutations) => {
      if (!this.enabled && !this.collectUntranslated) return;

      for (const m of mutations) {
        if (m.type === 'characterData') {
          const parent = m.target.parentElement;
          this.pendingNodes.add(parent && this.getCompositeTextNodes(parent) ? parent : m.target);
        } else if (m.type === 'attributes') {
          this.pendingNodes.add(m.target);
        } else if (m.type === 'childList') {
          for (const node of m.addedNodes) {
            this.pendingNodes.add(node);
          }
        }
      }

      this.scheduleFlush();
    });

    this.observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRS],
    });
  }

  stop(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    this.pendingNodes.clear();
    this.flushScheduled = false;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;

    if (enabled) {
      this.rescan();
    } else {
      this.restoreAll();
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** Swap the active locale bundle, restoring English before rescanning with the new one. */
  setLocale(bundle: LocaleBundle): void {
    if (this.matcher.locale === bundle.locale) return;
    const wasTranslating = this.enabled || this.collectUntranslated;
    if (wasTranslating) this.restoreAll();
    this.matcher = new TextMatcher(bundle);
    if (wasTranslating) this.rescan();
  }

  getLocale(): string {
    return this.matcher.locale;
  }

  setCollectUntranslated(enabled: boolean): void {
    this.collectUntranslated = enabled;
    if (enabled) {
      this.rescan();
    }
  }

  rescan(root: Node = document.body): void {
    if (!root || (!this.enabled && !this.collectUntranslated)) return;
    this.walkAndTranslate(root);
  }

  scanPage(mode: ScanMode, root: Node = document.body): Record<string, string> {
    const entries = new Map<string, string>();
    const record = (original: string, scope?: string) => {
      const key = original.trim().replace(/\s+/g, ' ');
      if (!key || entries.has(key)) return;

      const translation = this.matcher.translate(original, scope);
      if (translation !== null) {
        if (mode === 'all') entries.set(key, translation.trim());
      } else if (isCollectableCandidate(key, Infinity)) {
        entries.set(key, '');
      }
    };

    if (root) {
      const handledComposite = new Set<Element>();
      this.visitPage(root, (text) => {
        if (text.parentElement && handledComposite.has(text.parentElement)) return;
        const previous = this.textRecords.get(text);
        const original = previous && text.data === previous.translated ? previous.original : text.data;
        if (!shouldSkipCollectedText(text.parentElement, original)) {
          record(original, resolveElementScope(text.parentElement));
        }
      }, (element) => {
        const composite = this.getCompositeTextNodes(element);
        if (composite) {
          handledComposite.add(element);
          const original = composite.map((n) => {
            const prev = this.textRecords.get(n);
            const cur = n.nodeValue ?? '';
            return prev && cur === prev.translated ? prev.original : cur;
          }).join('');
          if (!shouldSkipCollectedText(element, original)) {
            record(original, resolveElementScope(element));
          }
        }
        const previous = this.attrRecords.get(element);
        const scope = resolveElementScope(element);
        for (const attr of TRANSLATABLE_ATTRS) {
          const value = element.getAttribute(attr);
          if (!value) continue;
          const existing = previous?.get(attr);
          const original = existing && value === existing.translated ? existing.original : value;
          if (!shouldSkipCollectedAttribute(element, attr, original, value)) record(original, scope);
        }
      });
    }

    return Object.fromEntries([...entries].sort(([a], [b]) => a.localeCompare(b)));
  }

  getStats(): EngineStats {
    this.pruneDisconnected();
    let attrCount = 0;
    for (const el of this.trackedAttrElements) {
      attrCount += this.attrRecords.get(el)?.size ?? 0;
    }
    return {
      translatedTextNodes: this.trackedTextNodes.size,
      translatedAttributes: attrCount,
      untranslatedCount: this.collector.size(),
    };
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;

    const flush = () => {
      this.flushScheduled = false;
      if (!this.enabled && !this.collectUntranslated) {
        this.pendingNodes.clear();
        return;
      }

      const nodes = Array.from(this.pendingNodes);
      this.pendingNodes.clear();

      for (const node of nodes) {
        if (!node.isConnected) continue;
        this.walkAndTranslate(node);
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(flush);
    } else {
      queueMicrotask(flush);
    }
  }

  private walkAndTranslate(root: Node): void {
    const handledComposite = new Set<Element>();
    this.visitPage(
      root,
      (node) => {
        if (node.parentElement && handledComposite.has(node.parentElement)) return;
        this.processTextNode(node);
      },
      (element) => {
        this.processAttributes(element);
        if (this.tryTranslateCompositeElement(element)) {
          handledComposite.add(element);
        }
      },
    );
  }

  private getCompositeTextNodes(el: Element): Text[] | null {
    if (el.closest('textarea') || shouldSkipElement(el)) return null;
    const textNodes: Text[] = [];
    for (let child = el.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === Node.ELEMENT_NODE) return null;
      if (child.nodeType === Node.TEXT_NODE) {
        textNodes.push(child as Text);
      }
    }
    return textNodes.length >= 2 ? textNodes : null;
  }

  private tryTranslateCompositeElement(el: Element): boolean {
    const textNodes = this.getCompositeTextNodes(el);
    if (!textNodes) return false;

    const allUnchanged = textNodes.every((node) => {
      const rec = this.textRecords.get(node);
      return rec !== undefined && (node.nodeValue ?? '') === rec.translated;
    });
    if (allUnchanged) return true;

    const originals = textNodes.map((node) => {
      const rec = this.textRecords.get(node);
      const cur = node.nodeValue ?? '';
      return rec && cur === rec.translated ? rec.original : cur;
    });
    const combined = originals.join('');

    const translated = this.matcher.translate(combined, resolveElementScope(el));
    if (translated !== null && translated !== combined) {
      if (this.enabled) {
        textNodes.forEach((node, idx) => {
          const nextValue = idx === 0 ? translated : '';
          this.textRecords.set(node, { original: originals[idx] ?? '', translated: nextValue });
          this.trackedTextNodes.add(node);
          node.nodeValue = nextValue;
        });
      }
      return true;
    }

    if (this.collectUntranslated && !shouldSkipCollectedText(el, combined)) {
      this.collector.record(combined);
    }
    return false;
  }

  private visitPage(root: Node, visitText: (node: Text) => void, visitElement: (element: Element) => void): void {
    const readText = (node: Text) => {
      const parent = node.parentElement;
      if (!parent?.closest('textarea') && !shouldSkipElement(parent)) visitText(node);
    };

    if (root.nodeType === Node.TEXT_NODE) {
      readText(root as Text);
      return;
    }

    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) {
      return;
    }

    if (root.nodeType === Node.ELEMENT_NODE) {
      const el = root as Element;
      if (shouldSkipElement(el)) return;
      visitElement(el);
    }

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (shouldSkipElement(node as Element)) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    let current: Node | null = walker.nextNode();
    while (current) {
      if (current.nodeType === Node.TEXT_NODE) {
        readText(current as Text);
      } else if (current.nodeType === Node.ELEMENT_NODE) {
        visitElement(current as Element);
      }
      current = walker.nextNode();
    }
  }

  private processTextNode(node: Text): void {
    const currentValue = node.nodeValue ?? '';
    const existing = this.textRecords.get(node);

    // Already translated and unchanged -> skip to prevent observer loop
    if (existing && currentValue === existing.translated) {
      return;
    }

    const parentText = node.parentElement?.textContent?.trim().replace(/\s+/g, ' ') ?? '';
    const trimmed = currentValue.trim();

    // Prevent ambiguous standalone button words (e.g. "No", "Yes", "Use") from being
    // mistranslated when they appear as fragments inside a larger sentence.
    if (STANDALONE_ONLY_WORDS.has(trimmed) && parentText && parentText !== trimmed) {
      return;
    }

    const translated = this.matcher.translate(currentValue, resolveElementScope(node.parentElement));
    if (translated !== null && translated !== currentValue && this.enabled) {
      this.textRecords.set(node, { original: currentValue, translated });
      this.trackedTextNodes.add(node);
      node.nodeValue = translated;
    } else if (translated === null && this.collectUntranslated && !shouldSkipCollectedText(node.parentElement, currentValue)) {
      this.collector.record(currentValue);
    }
  }

  private processAttributes(el: Element): void {
    let map = this.attrRecords.get(el);

    for (const attr of TRANSLATABLE_ATTRS) {
      const val = el.getAttribute(attr);
      if (!val) continue;

      const existing = map?.get(attr);
      if (existing && val === existing.translated) {
        continue;
      }

      const translated = this.matcher.translate(val, resolveElementScope(el));
      if (translated !== null && translated !== val && this.enabled) {
        if (!map) {
          map = new Map<string, TextRecord>();
          this.attrRecords.set(el, map);
        }
        map.set(attr, { original: val, translated });
        this.trackedAttrElements.add(el);
        el.setAttribute(attr, translated);
      } else if (translated === null && this.collectUntranslated && !shouldSkipCollectedAttribute(el, attr, val)) {
        this.collector.record(val);
      }
    }
  }

  private restoreAll(): void {
    for (const node of this.trackedTextNodes) {
      if (!node.isConnected) continue;
      const rec = this.textRecords.get(node);
      if (rec && node.nodeValue === rec.translated) {
        node.nodeValue = rec.original;
      }
    }
    this.trackedTextNodes.clear();

    for (const el of this.trackedAttrElements) {
      if (!el.isConnected) continue;
      const map = this.attrRecords.get(el);
      if (!map) continue;
      for (const [attr, rec] of map.entries()) {
        if (el.getAttribute(attr) === rec.translated) {
          el.setAttribute(attr, rec.original);
        }
      }
      map.clear();
    }
    this.trackedAttrElements.clear();
  }

  private pruneDisconnected(): void {
    for (const node of this.trackedTextNodes) {
      if (!node.isConnected) {
        this.trackedTextNodes.delete(node);
      }
    }
    for (const el of this.trackedAttrElements) {
      if (!el.isConnected) {
        this.trackedAttrElements.delete(el);
      }
    }
  }
}
