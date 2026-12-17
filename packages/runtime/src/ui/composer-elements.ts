// Keep the candidate list across animation frames, but recheck geometry and
// visibility on every frame. A long conversation can have tens of thousands of nodes.
const EDITORS = '[contenteditable="true"], textarea';
const FLOATING = '[data-testid="aux-pane-floating-composer"]';
const CANDIDATES = `${EDITORS}, ${FLOATING}`;
let editors: HTMLElement[] = [];
let floating: HTMLElement[] = [];
let observer: MutationObserver | undefined;
let dirty = true;

function invalidate(records: MutationRecord[]) {
  if (dirty) return;
  for (const record of records) {
    if (record.type === 'attributes') {
      if (record.attributeName === 'contenteditable' || record.oldValue === 'aux-pane-floating-composer'
          || (record.target as Element).matches(FLOATING)) dirty = true;
    } else {
      for (const node of record.addedNodes) {
        if (node instanceof Element && (node.matches(CANDIDATES) || node.querySelector(CANDIDATES))) dirty = true;
      }
      if (record.removedNodes.length && (editors.some(el => !el.isConnected) || floating.some(el => !el.isConnected))) dirty = true;
    }
    if (dirty) return;
  }
}

function refresh() {
  if (!observer) {
    observer = new MutationObserver(invalidate);
    observer.observe(document.documentElement, {
      subtree: true, childList: true, attributeFilter: ['contenteditable', 'data-testid'], attributeOldValue: true,
    });
  }
  invalidate(observer.takeRecords());
  if (!dirty) return;
  editors = Array.from(document.querySelectorAll<HTMLElement>(EDITORS));
  floating = Array.from(document.querySelectorAll<HTMLElement>(FLOATING));
  dirty = false;
}

export function composerEditors() {
  refresh();
  return editors;
}

export function floatingShells() {
  refresh();
  return floating;
}
