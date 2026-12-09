import type { EngineStats, LocaleBundle, TextRecord } from '../types.ts';
import { TextMatcher } from './matcher.ts';
import { resolveElementScope, shouldSkipElement } from './skip.ts';

const TRANSLATABLE_ATTRS = ['title', 'placeholder', 'aria-label', 'data-tooltip'] as const;
const STANDALONE_ONLY_WORDS = new Set(['No', 'Yes', 'On', 'Off', 'Use']);

export class I18nEngine {
  private matcher: TextMatcher;

  private observer: MutationObserver | null = null;
  private readonly shadowObservers = new Map<ShadowRoot, MutationObserver>();
  private rootNode: Node | null = null;
  private enabled = true;

  // Track active nodes so we can restore original English instantly on disable
  private readonly textRecords = new WeakMap<Text, TextRecord>();
  private readonly trackedTextNodes = new Set<Text>();

  private readonly attrRecords = new WeakMap<Element, Map<string, TextRecord>>();
  private readonly trackedAttrElements = new Set<Element>();

  // Batch mutation processing to avoid layout thrashing
  private readonly pendingNodes = new Set<Node>();
  private flushScheduled = false;

  constructor(matcher: TextMatcher) {
    this.matcher = matcher;
  }

  start(root: Node = document.documentElement ?? document.body): void {
    if (!root) return;
    this.stop();
    this.rootNode = root;

    this.observer = this.createObserver();
    this.observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRS],
    });

    this.rescan(root);
  }

  stop(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    for (const obs of this.shadowObservers.values()) {
      obs.disconnect();
    }
    this.shadowObservers.clear();
    this.pendingNodes.clear();
    this.flushScheduled = false;
  }

  private createObserver(): MutationObserver {
    return new MutationObserver((mutations) => {
      if (!this.enabled) return;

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
  }

  private observeShadowRoot(shadow: ShadowRoot): void {
    if (!this.observer || this.shadowObservers.has(shadow)) return;
    if (typeof MutationObserver === 'undefined') return;
    const obs = this.createObserver();
    obs.observe(shadow, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRS],
    });
    this.shadowObservers.set(shadow, obs);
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
    if (this.enabled) this.restoreAll();
    this.matcher = new TextMatcher(bundle);
    this.rescan();
  }

  /** Hot-reload an updated bundle for the active locale (or switch if locale differs). */
  updateBundle(bundle: LocaleBundle, root?: Node): void {
    if (this.matcher.locale !== bundle.locale) {
      this.setLocale(bundle);
      return;
    }
    if (this.enabled) this.restoreAll();
    this.matcher = new TextMatcher(bundle);
    this.rescan(root);
  }

  getLocale(): string {
    return this.matcher.locale;
  }

  rescan(root: Node = this.rootNode ?? document.documentElement ?? document.body): void {
    if (!root || !this.enabled) return;
    this.rootNode = root;
    this.walkAndTranslate(root);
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
    };
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;

    const flush = () => {
      this.flushScheduled = false;
      if (!this.enabled) {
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
        if (this.tryTranslateCompositeElement(element, handledComposite)) {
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

  /**
   * Handles shimmer/wave text animations where a single short word (e.g. "Working")
   * is split into per-character `<span>` children (`<span>W</span><span>o</span>...`).
   */
  private getSplitCharSpanTextNodes(el: Element, handledComposite?: Set<Element>): Text[] | null {
    if (el.closest('textarea') || shouldSkipElement(el)) return null;
    const spanChildren: Element[] = [];
    const textNodes: Text[] = [];
    for (let child = el.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === Node.TEXT_NODE) {
        if ((child.nodeValue ?? '').trim()) return null;
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const childEl = child as Element;
      if (childEl.tagName !== 'SPAN' || shouldSkipElement(childEl)) return null;
      if (childEl.childNodes.length !== 1 || childEl.firstChild?.nodeType !== Node.TEXT_NODE) return null;
      const textNode = childEl.firstChild as Text;
      const val = textNode.nodeValue ?? '';
      // Either untouched single character or previously translated/cleared node
      const rec = this.textRecords.get(textNode);
      const origLen = rec ? rec.original.length : val.length;
      if (origLen !== 1) return null;
      spanChildren.push(childEl);
      textNodes.push(textNode);
    }
    if (textNodes.length < 3 || textNodes.length > 30) return null;
    if (handledComposite) {
      for (const sp of spanChildren) handledComposite.add(sp);
    }
    return textNodes;
  }

  private tryTranslateCompositeElement(el: Element, handledComposite?: Set<Element>): boolean {
    const textNodes = this.getCompositeTextNodes(el) ?? this.getSplitCharSpanTextNodes(el, handledComposite);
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
    if (translated === null || translated === combined) return false;

    textNodes.forEach((node, idx) => {
      const nextValue = idx === 0 ? translated : '';
      this.textRecords.set(node, { original: originals[idx] ?? '', translated: nextValue });
      this.trackedTextNodes.add(node);
      node.nodeValue = nextValue;
    });
    return true;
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

    const visitShadow = (el: Element) => {
      const shadow = (el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot;
      if (!shadow) return;
      this.observeShadowRoot(shadow);
      this.visitPage(shadow, visitText, visitElement);
    };

    if (root.nodeType === Node.ELEMENT_NODE) {
      const el = root as Element;
      if (shouldSkipElement(el)) return;
      visitElement(el);
      visitShadow(el);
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
        const el = current as Element;
        visitElement(el);
        visitShadow(el);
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
    if (translated !== null && translated !== currentValue) {
      this.textRecords.set(node, { original: currentValue, translated });
      this.trackedTextNodes.add(node);
      node.nodeValue = translated;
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
      if (translated !== null && translated !== val) {
        if (!map) {
          map = new Map<string, TextRecord>();
          this.attrRecords.set(el, map);
        }
        map.set(attr, { original: val, translated });
        this.trackedAttrElements.add(el);
        el.setAttribute(attr, translated);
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
    for (const [shadow, obs] of this.shadowObservers.entries()) {
      if (!shadow.host?.isConnected) {
        obs.disconnect();
        this.shadowObservers.delete(shadow);
      }
    }
  }
}
