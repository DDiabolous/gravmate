export const SETTINGS_DIALOG_SELECTOR = 'dialog[open], [role="dialog"], [aria-modal="true"]';

// Menu portals, tooltips and streaming replies all mutate body. Only schedule
// a settings search if a dialog changed, appeared or disappeared.
export function touchesDialog(record: MutationRecord): boolean {
  const target = record.target instanceof Element ? record.target : record.target.parentElement;
  if (target?.closest(SETTINGS_DIALOG_SELECTOR)) return true;
  if (record.type === 'attributes') {
    if (record.attributeName === 'open' || record.attributeName === 'role' || record.attributeName === 'aria-modal') {
      return target?.matches('dialog') || record.oldValue === 'dialog' || record.oldValue === 'true';
    }
    return !!target?.querySelector(SETTINGS_DIALOG_SELECTOR);
  }
  const includesDialog = (node: Node) => node instanceof Element &&
    (node.matches(SETTINGS_DIALOG_SELECTOR) || !!node.querySelector(SETTINGS_DIALOG_SELECTOR));
  for (const node of record.addedNodes) if (includesDialog(node)) return true;
  for (const node of record.removedNodes) if (includesDialog(node)) return true;
  return false;
}
