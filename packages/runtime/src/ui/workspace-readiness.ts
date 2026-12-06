export function isVisibleWorkspaceElement(el: Element | null): boolean {
  if (!el || el.closest('[data-ha-ignore="true"]')) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return false;
  try {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      return false;
    }
  } catch {
    // ignore
  }
  return true;
}

export function hasCenterLoadingIndicator(): boolean {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const candidates = document.querySelectorAll(
    '[role="progressbar"], .animate-spin, [data-testid*="loading" i], [aria-label*="loading" i], [aria-busy="true"]',
  );
  for (const el of candidates) {
    if (!isVisibleWorkspaceElement(el)) continue;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const nearCenter = Math.abs(cx - vw / 2) < vw * 0.28 && Math.abs(cy - vh / 2) < vh * 0.28;
    const coversScreen = rect.width >= vw * 0.45 && rect.height >= vh * 0.45;
    if (nearCenter || coversScreen) return true;
  }
  return false;
}

export function hasVisibleWorkspaceEditor(): boolean {
  return Array.from(document.querySelectorAll('[contenteditable="true"], textarea')).some((el) => {
    if (!isVisibleWorkspaceElement(el)) return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= 100 && rect.height >= 20;
  });
}
