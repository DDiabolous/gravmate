import { nativeAnchors } from '../i18n/native-catalog.ts';
import { SETTINGS_DIALOG_SELECTOR, touchesDialog } from './settings-dialog.ts';
import { formatPluginText, type PluginUiKey } from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';
import {
  accountManager,
  alertAccountMessage,
  confirmAccountAction,
  createPlanPill,
  EVENT_ACCOUNTS_CHANGED,
  SHARED_PLAN_PILL_CSS,
  type ManagedAccountMeta,
} from './account-switch.ts';
import { fetchMainWorldSnapshot, type MainWorldQuotaGroup } from '../bridge/main-world.ts';
import { createDualQuotaRings } from './quota-rings.ts';
import { bindNativeTooltip } from './native-tooltip.ts';

const SECTION_ID = 'ha-settings-accounts-section';
const STYLE_ID = 'ha-settings-accounts-style';
const MERGED_ATTR = 'data-ha-native-account-merged';
// Antigravity's small secondary button, also used for Open in General settings.
const ACTION_BUTTON_CLASSES =
  'ha-sa-btn agy-button agy-button-sm inline-flex items-center justify-center font-medium transition-colors ' +
  'select-none outline-none cursor-pointer disabled:opacity-50 bg-secondary text-secondary-foreground ' +
  'hover:text-foreground border-none h-7 text-base rounded-md gap-1.5 px-2.5';

const ACCOUNT_HEADING_LABELS = new Set([
  'Account',
  '账号',
  '帳號',
  'アカウント',
  '계정',
]);

const SIGN_OUT_LABELS = new Set([
  'Sign out',
  'Sign Out',
  '退出登录',
  '退出登錄',
  'サインアウト',
  '로그아웃',
]);

const SECTION_CSS = `
${SHARED_PLAN_PILL_CSS}
[${MERGED_ATTR}="true"] {
  display: none !important;
}
#${SECTION_ID} {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  inline-size: 100%;
  min-inline-size: 0;
  font-family: inherit;
  color: inherit;
  box-sizing: border-box;
  font-variant-numeric: tabular-nums;
  --ha-sa-border-color: var(--color-border, var(--border, color-mix(in srgb, currentColor 8%, transparent)));
}
#${SECTION_ID} .ha-sa-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 26px;
}
#${SECTION_ID} .ha-sa-title-group {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
#${SECTION_ID} .ha-sa-title {
  font-family: var(--ha-sa-heading-family, inherit);
  font-size: var(--ha-sa-heading-size, 14px);
  font-weight: var(--ha-sa-heading-weight, 600);
  line-height: var(--ha-sa-heading-line, 1.4);
  letter-spacing: var(--ha-sa-heading-spacing, normal);
  color: var(--color-foreground, var(--foreground, inherit));
  margin: 0;
}
#${SECTION_ID} .ha-sa-inline-status {
  font-size: 11.5px;
  font-weight: 400;
  opacity: 0.56;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${SECTION_ID} .ha-sa-inline-status[data-tone="error"] {
  color: #dc2626;
  opacity: 0.9;
}
#${SECTION_ID} .ha-sa-inline-status[data-tone="warn"] {
  color: #d97706;
  opacity: 0.9;
}
#${SECTION_ID} .ha-sa-icon-btn {
  appearance: none;
  border: 0;
  outline: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 9999px;
  background: transparent;
  color: inherit;
  opacity: 0.52;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 140ms ease, color 140ms ease, opacity 140ms ease;
}
#${SECTION_ID} .ha-sa-icon-btn:hover:not(:disabled) {
  opacity: 1;
  background: color-mix(in srgb, currentColor 7%, transparent);
}
#${SECTION_ID} .ha-sa-icon-btn:disabled {
  opacity: 0.35;
  cursor: wait;
}
#${SECTION_ID} .ha-sa-icon-btn.ha-sa-btn-danger:hover:not(:disabled) {
  color: #dc2626;
  background: color-mix(in srgb, #ef4444 9%, transparent);
}
#${SECTION_ID} .ha-sa-icon-btn svg {
  width: 13px;
  height: 13px;
  display: block;
}
#${SECTION_ID} .ha-sa-icon-btn[data-spinning="true"] svg {
  animation: ha-sa-spin 0.7s linear infinite;
}
@keyframes ha-sa-spin {
  to { transform: rotate(360deg); }
}
#${SECTION_ID} .ha-sa-card {
  border: var(--ha-sa-card-border-width, 1px) var(--ha-sa-card-border-style, solid) var(--ha-sa-border-color);
  border-radius: var(--ha-sa-card-radius, 16px);
  background-color: var(--ha-sa-card-bg, transparent);
  overflow: hidden;
}
#${SECTION_ID} .ha-sa-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: var(--ha-sa-row-divider-width, 1px) var(--ha-sa-row-divider-style, solid) var(--ha-sa-border-color);
  box-sizing: border-box;
  transition: background 140ms ease;
}
#${SECTION_ID} .ha-sa-row:hover {
  background: color-mix(in srgb, currentColor 2.2%, transparent);
}
#${SECTION_ID} .ha-sa-row:last-child {
  border-bottom: 0;
}
#${SECTION_ID} .ha-sa-identity {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1 1 auto;
}
#${SECTION_ID} .ha-sa-avatar {
  width: 32px;
  height: 32px;
  border-radius: 9999px;
  flex-shrink: 0;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 600;
  background: linear-gradient(
    135deg,
    color-mix(in srgb, #3b82f6 20%, color-mix(in srgb, currentColor 9%, transparent)),
    color-mix(in srgb, #8b5cf6 20%, color-mix(in srgb, currentColor 9%, transparent))
  );
  box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 12%, transparent);
}
#${SECTION_ID} .ha-sa-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
#${SECTION_ID} .ha-sa-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 2px;
}
#${SECTION_ID} .ha-sa-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
#${SECTION_ID} .ha-sa-name {
  font-size: 13.5px;
  font-weight: 500;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${SECTION_ID} .ha-sa-active-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  font-weight: 500;
  line-height: 1.2;
  padding: 2px 7px;
  border-radius: 9999px;
  background: color-mix(in srgb, #10b981 11%, transparent);
  box-shadow: inset 0 0 0 0.5px color-mix(in srgb, #10b981 26%, transparent);
  color: #059669;
  white-space: nowrap;
  flex-shrink: 0;
}
html[data-ha-color-scheme="dark"] #${SECTION_ID} .ha-sa-active-pill {
  background: color-mix(in srgb, #10b981 14%, transparent);
  box-shadow: inset 0 0 0 0.5px color-mix(in srgb, #34d399 28%, transparent);
  color: #34d399;
}
#${SECTION_ID} .ha-sa-active-pill::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 9999px;
  background: currentColor;
  box-shadow: 0 0 5px color-mix(in srgb, currentColor 55%, transparent);
  flex-shrink: 0;
}
#${SECTION_ID} .ha-sa-email {
  font-size: 11.5px;
  opacity: 0.54;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${SECTION_ID} .ha-sa-right {
  display: inline-flex;
  align-items: center;
  gap: 14px;
  flex-shrink: 0;
}
#${SECTION_ID} .ha-sa-actions {
  display: grid;
  grid-template-columns: max-content 28px;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
#${SECTION_ID} .ha-sa-btn {
  white-space: nowrap;
  flex-shrink: 0;
}
#${SECTION_ID} .ha-sa-active-check {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #10b981;
  flex-shrink: 0;
}
html[data-ha-color-scheme="dark"] #${SECTION_ID} .ha-sa-active-check {
  color: #34d399;
}
#${SECTION_ID} .ha-sa-active-check svg {
  width: 15px;
  height: 15px;
  display: block;
}
#${SECTION_ID} .ha-sa-btn:disabled {
  cursor: wait;
}
#${SECTION_ID} .ha-sa-row .ha-sa-del-trigger {
  opacity: 0.42;
}
#${SECTION_ID} .ha-sa-row:hover .ha-sa-del-trigger {
  opacity: 0.72;
}
#${SECTION_ID} .ha-sa-row .ha-sa-del-trigger:hover {
  opacity: 1;
}
#${SECTION_ID} .ha-sa-add-row {
  appearance: none;
  border: 0;
  outline: none;
  width: 100%;
  background: transparent;
  color: inherit;
  font-family: inherit;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 16px;
  cursor: pointer;
  text-align: left;
  box-sizing: border-box;
  transition: background 140ms ease;
}
#${SECTION_ID} .ha-sa-add-row:hover {
  background: color-mix(in srgb, currentColor 3.5%, transparent);
}
#${SECTION_ID} .ha-sa-add-left {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  font-weight: 500;
}
#${SECTION_ID} .ha-sa-add-circle {
  width: 32px;
  height: 32px;
  border-radius: 9999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, currentColor 5.5%, transparent);
  opacity: 0.78;
  flex-shrink: 0;
}
#${SECTION_ID} .ha-sa-add-circle svg {
  width: 14px;
  height: 14px;
}
#${SECTION_ID} .ha-sa-add-circle[data-spinning="true"] svg {
  animation: ha-sa-spin 0.8s linear infinite;
}
#${SECTION_ID} .ha-sa-add-hint {
  font-size: 11.5px;
  opacity: 0.48;
  white-space: nowrap;
}
`;

function svgIcon(pathD: string, extraPathD?: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p1 = document.createElementNS(ns, 'path');
  p1.setAttribute('d', pathD);
  svg.appendChild(p1);
  if (extraPathD) {
    const p2 = document.createElementNS(ns, 'path');
    p2.setAttribute('d', extraPathD);
    svg.appendChild(p2);
  }
  return svg;
}

export class SettingsAccountsInjector {
  private config: RuntimeConfig;
  private observer: MutationObserver | null = null;
  private rafScheduled = false;
  private activeEmail = '';
  private liveQuotaGroups: MainWorldQuotaGroup[] = [];
  private busyAction = false;
  private noticeText = '';
  private noticeTone: 'info' | 'ok' | 'warn' | 'error' = 'info';
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private mergedNativeNodes: HTMLElement[] = [];
  private nativeSignOutBtn: HTMLButtonElement | null = null;

  private readonly handleAccountsChanged = () => {
    void this.refreshActiveEmail().then(() => this.rerenderIfMounted());
  };

  constructor(initialConfig: RuntimeConfig) {
    this.config = { ...initialConfig };
  }

  public start(): void {
    this.ensureStyle();
    window.addEventListener(EVENT_ACCOUNTS_CHANGED, this.handleAccountsChanged);
    void Promise.all([accountManager.list(), this.refreshActiveEmail()]).then(() => {
      this.rerenderIfMounted();
    });
    this.syncSafely();
    this.observeBody();
  }

  public syncConfig(config: RuntimeConfig): void {
    this.config = { ...config };
    this.rerenderIfMounted();
  }

  private t(key: PluginUiKey, params?: Record<string, string | number>): string {
    return formatPluginText(this.config.locale, key, params);
  }

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = SECTION_CSS;
    document.head.appendChild(style);
  }

  private observeBody(): void {
    if (!document.body) return;
    if (!this.observer) {
      this.observer = new MutationObserver(records => {
        if (records.some(touchesDialog)) this.scheduleSync();
      });
    }
    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeOldValue: true,
      attributeFilter: ['open', 'role', 'aria-modal'],
    });
  }

  private scheduleSync(): void {
    if (this.rafScheduled) return;
    this.rafScheduled = true;
    const run = () => {
      this.rafScheduled = false;
      this.syncSafely();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      queueMicrotask(run);
    }
  }

  private syncSafely(): void {
    this.observer?.disconnect();
    try {
      this.sync();
    } catch {
      // Never disturb host Settings UI
    } finally {
      this.observeBody();
    }
  }

  private async refreshActiveEmail(includeQuota = true): Promise<void> {
    const snap = await fetchMainWorldSnapshot(false, includeQuota);
    if (snap?.user?.email) {
      const email = snap.user.email.trim().toLowerCase();
      if (email !== this.activeEmail) this.liveQuotaGroups = [];
      this.activeEmail = email;
    }
    if (snap?.quotaGroups && snap.quotaGroups.length > 0) {
      this.liveQuotaGroups = snap.quotaGroups;
    }
  }

  private findAccountSettingsAnchor(): {
    column: HTMLElement;
    insertBeforeNode: HTMLElement | null;
    anchorNode: HTMLElement;
    hideNodes: HTMLElement[];
    signOutBtn: HTMLButtonElement;
  } | null {
    const dialogs = Array.from(
      document.querySelectorAll<HTMLElement>(SETTINGS_DIALOG_SELECTOR),
    ).filter((d) => !d.closest('[data-ha-ignore]') && !d.hasAttribute('data-ha-ignore'));

    const isBorderedCard = (el: HTMLElement): boolean => {
      const cs = getComputedStyle(el);
      return Number.parseFloat(cs.borderTopWidth) > 0 && Number.parseFloat(cs.borderRadius) >= 8;
    };

    const headings = nativeAnchors(ACCOUNT_HEADING_LABELS);
    const signOutLabels = nativeAnchors(SIGN_OUT_LABELS);
    const isAccountHeading = (el: HTMLElement): boolean => {
      const txt = el.textContent?.trim() ?? '';
      return headings.has(txt) && el.querySelectorAll('button, input, [role="switch"]').length === 0;
    };

    for (const dialog of dialogs) {
      const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'));
      const signOutBtn = buttons.find((btn) => {
        if (btn.closest(`#${SECTION_ID}`) || btn.closest('[data-ha-ignore]')) return false;
        if (btn.closest('[hidden], [aria-hidden="true"]')) return false;
        return signOutLabels.has(btn.textContent?.trim() ?? '');
      });
      if (!signOutBtn) continue;

      let cardEl: HTMLElement | null = null;
      let cur: HTMLElement | null = signOutBtn.parentElement;
      for (let d = 0; cur && cur !== dialog && d < 8; d++, cur = cur.parentElement) {
        if (isBorderedCard(cur)) {
          cardEl = cur;
          break;
        }
      }
      if (!cardEl || !cardEl.parentElement) continue;

      let pageColumn: HTMLElement | null = null;
      let accountChild: HTMLElement = cardEl;
      let walker: HTMLElement = cardEl;
      for (let d = 0; walker.parentElement && walker.parentElement !== dialog && d < 10; d++) {
        const parent = walker.parentElement;
        const hasSwitchOutsideAccount = Array.from(parent.children).some(
          (ch) =>
            ch instanceof HTMLElement &&
            ch !== walker &&
            ch.id !== SECTION_ID &&
            Boolean(ch.querySelector('[role="switch"]')),
        );
        if (hasSwitchOutsideAccount) {
          pageColumn = parent;
          accountChild = walker;
          break;
        }
        walker = parent;
      }

      if (pageColumn) {
        const generalChild =
          Array.from(pageColumn.children).find(
            (ch): ch is HTMLElement =>
              ch instanceof HTMLElement &&
              ch !== accountChild &&
              ch.id !== SECTION_ID &&
              Boolean(ch.querySelector('[role="switch"]')),
          ) ?? null;

        const hideNodes: HTMLElement[] = [cardEl];
        let headingProbe: HTMLElement | null = cardEl;
        for (let h = 0; headingProbe && headingProbe !== pageColumn && h < 4; h++) {
          const prev = headingProbe.previousElementSibling;
          if (prev instanceof HTMLElement && isAccountHeading(prev)) {
            hideNodes.unshift(prev);
            break;
          }
          headingProbe = headingProbe.parentElement;
        }

        return {
          column: pageColumn,
          insertBeforeNode: generalChild,
          anchorNode: accountChild,
          hideNodes,
          signOutBtn,
        };
      }

      const hideNodes: HTMLElement[] = [cardEl];
      const prev = cardEl.previousElementSibling;
      if (prev instanceof HTMLElement && isAccountHeading(prev)) {
        hideNodes.unshift(prev);
      }
      return {
        column: cardEl.parentElement,
        insertBeforeNode: null,
        anchorNode: cardEl,
        hideNodes,
        signOutBtn,
      };
    }

    return null;
  }

  private sampleSiblingNativeStyles(generalBlock: HTMLElement | null, section: HTMLElement): void {
    if (!generalBlock) return;
    const isVisibleColor = (c: string): boolean =>
      Boolean(c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)');

    const heading = generalBlock.querySelector<HTMLElement>('h2, h3, h4, [role="heading"]');
    if (heading) {
      const hcs = getComputedStyle(heading);
      section.style.setProperty('--ha-sa-heading-family', hcs.fontFamily);
      section.style.setProperty('--ha-sa-heading-size', hcs.fontSize);
      section.style.setProperty('--ha-sa-heading-weight', hcs.fontWeight);
      section.style.setProperty('--ha-sa-heading-line', hcs.lineHeight);
      section.style.setProperty('--ha-sa-heading-spacing', hcs.letterSpacing);
    }

    const card = Array.from(generalBlock.querySelectorAll<HTMLElement>('div, section')).find((el) => {
      if (el.hasAttribute(MERGED_ATTR)) return false;
      const cs = getComputedStyle(el);
      return (
        Number.parseFloat(cs.borderTopWidth) > 0 &&
        Number.parseFloat(cs.borderRadius) >= 10 &&
        isVisibleColor(cs.borderTopColor)
      );
    });
    if (card) {
      const ccs = getComputedStyle(card);
      section.style.setProperty('--ha-sa-card-border-width', ccs.borderTopWidth);
      section.style.setProperty('--ha-sa-card-border-style', ccs.borderTopStyle);
      section.style.setProperty('--ha-sa-card-radius', ccs.borderRadius);
      if (isVisibleColor(ccs.backgroundColor)) {
        section.style.setProperty('--ha-sa-card-bg', ccs.backgroundColor);
      }
      const firstRow = card.firstElementChild;
      if (firstRow instanceof HTMLElement) {
        const rcs = getComputedStyle(firstRow);
        if (Number.parseFloat(rcs.borderBottomWidth) > 0 && isVisibleColor(rcs.borderBottomColor)) {
          section.style.setProperty('--ha-sa-row-divider-width', rcs.borderBottomWidth);
          section.style.setProperty('--ha-sa-row-divider-style', rcs.borderBottomStyle);
        }
      }
    }
  }

  private clearMergedNative(): void {
    for (const node of this.mergedNativeNodes) {
      node.removeAttribute(MERGED_ATTR);
    }
    this.mergedNativeNodes = [];
    this.nativeSignOutBtn = null;
  }

  private sync(): void {
    const found = this.findAccountSettingsAnchor();
    const existing = document.getElementById(SECTION_ID);
    if (!found) {
      this.clearMergedNative();
      if (existing) existing.remove();
      return;
    }

    const nextSet = new Set(found.hideNodes);
    for (const prev of this.mergedNativeNodes) {
      if (!nextSet.has(prev)) prev.removeAttribute(MERGED_ATTR);
    }
    this.mergedNativeNodes = found.hideNodes;
    this.nativeSignOutBtn = found.signOutBtn;
    for (const node of found.hideNodes) {
      node.setAttribute(MERGED_ATTR, 'true');
    }

    if (existing && existing.parentElement === found.column) {
      return;
    }

    const section = existing ?? document.createElement('section');
    section.id = SECTION_ID;
    section.setAttribute('data-ha-ignore', 'true');

    if (found.insertBeforeNode && found.insertBeforeNode.parentElement === found.column) {
      found.insertBeforeNode.insertAdjacentElement('beforebegin', section);
    } else {
      found.anchorNode.insertAdjacentElement('afterend', section);
    }
    this.sampleSiblingNativeStyles(found.insertBeforeNode, section);
    this.renderSection(section);

    void Promise.all([accountManager.list(), this.refreshActiveEmail()]).then(() => {
      this.rerenderIfMounted();
    });
  }

  private rerenderIfMounted(): void {
    const section = document.getElementById(SECTION_ID);
    if (!section) return;
    this.observer?.disconnect();
    try {
      this.renderSection(section);
    } finally {
      this.observeBody();
    }
  }

  private setNotice(text: string, tone: 'info' | 'ok' | 'warn' | 'error' = 'info'): void {
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
    this.noticeText = text;
    this.noticeTone = tone;
    this.rerenderIfMounted();
    if (text) {
      this.noticeTimer = setTimeout(() => {
        this.noticeTimer = null;
        this.noticeText = '';
        this.rerenderIfMounted();
      }, 3200);
    }
  }

  private async handleSwitch(account: ManagedAccountMeta): Promise<void> {
    if (accountManager.switching) return;
    const native = await accountManager.usesNativeLogin();
    const confirmed = await confirmAccountAction({
      title: this.t('accounts.confirm.switch.title'),
      message: this.t('accounts.confirm.switch.message', { email: account.email }),
      detail: this.t(native ? 'accounts.confirm.switch.native' : 'accounts.confirm.switch.detail'),
      confirmLabel: this.t('accounts.switchBtn'),
      cancelLabel: this.t('accounts.confirm.cancel'),
    });
    if (!confirmed) return;

    if (native) {
      if (!await accountManager.startNativeLogin(account)) {
        await alertAccountMessage({
          title: this.t('accounts.confirm.switchFailed.title'),
          message: this.t('sidebar.account.switch.failed'),
          okLabel: this.t('accounts.confirm.ok'),
        });
      }
      return;
    }

    const outcome = await accountManager.hotSwitch(account.id, { failureMessage: this.t('sidebar.account.switch.failed') });
    if (outcome.needsReauth) {
      if (!await accountManager.startNativeLogin(account)) {
        await alertAccountMessage({
          title: this.t('accounts.confirm.switchFailed.title'),
          message: this.t('sidebar.account.switch.failed'),
          okLabel: this.t('accounts.confirm.ok'),
        });
      }
      return;
    }
    if (outcome.busy) {
      this.setNotice(this.t('sidebar.account.switch.busy'), 'warn');
      return;
    }
    if (!outcome.ok) {
      this.setNotice(outcome.error || this.t('sidebar.account.switch.failed'), 'error');
      return;
    }
    this.activeEmail = account.email.toLowerCase();
    this.setNotice(this.t('accounts.switchSuccess', { email: account.email }), 'ok');
  }

  private async handleSignOut(account: ManagedAccountMeta): Promise<void> {
    if (!this.nativeSignOutBtn) return;
    const confirmed = await confirmAccountAction({
      title: this.t('accounts.confirm.signOut.title'),
      message: this.t('accounts.confirm.signOut.message'),
      detail: this.t('accounts.confirm.signOut.detail', { email: account.email }),
      confirmLabel: this.t('accounts.signOut'),
      cancelLabel: this.t('accounts.confirm.cancel'),
      destructive: true,
    });
    if (!confirmed) return;
    this.nativeSignOutBtn.click();
  }

  private async handleDelete(account: ManagedAccountMeta): Promise<void> {
    const confirmed = await confirmAccountAction({
      title: this.t('accounts.confirm.delete.title'),
      message: this.t('accounts.confirm.delete.message', { email: account.email }),
      detail: this.t('accounts.confirm.delete.detail'),
      confirmLabel: this.t('sidebar.account.forget'),
      cancelLabel: this.t('accounts.confirm.cancel'),
      destructive: true,
    });
    if (!confirmed) return;
    await accountManager.deleteAccount(account.id);
  }

  private async handleOAuth(): Promise<void> {
    if (accountManager.oauthPending) {
      await accountManager.cancelOAuth();
      this.rerenderIfMounted();
      return;
    }
    const res = await accountManager.startOAuth('antigravity_enterprise');
    if (res.ok && res.account) {
      this.setNotice(this.t('accounts.oauth.added', { email: res.account.email }), 'ok');
    } else if (res.error && /cancel/i.test(res.error)) {
      this.rerenderIfMounted();
    } else {
      this.setNotice(this.t('accounts.oauth.failed'), 'error');
    }
  }

  private async handleRefreshAll(): Promise<void> {
    if (this.busyAction) return;
    this.busyAction = true;
    this.setNotice('');
    try {
      const [result] = await Promise.all([accountManager.refreshQuota(), this.refreshActiveEmail(false)]);
      const refreshed = result.refreshedAccountIds.length;
      const active = accountManager.getIndex().accounts.find((account) => account.email.toLowerCase() === this.activeEmail);
      if (active && result.refreshedAccountIds.includes(active.id)) this.liveQuotaGroups = [];
      if (result.ok) {
        this.setNotice(this.t('accounts.refreshDone'), 'ok');
      } else if (refreshed > 0) {
        this.setNotice(this.t('accounts.refreshPartial', { refreshed, total: result.total }), 'warn');
      } else {
        this.setNotice(this.t('accounts.refreshFailed'), 'error');
      }
    } finally {
      this.busyAction = false;
      this.rerenderIfMounted();
    }
  }

  private renderSection(container: HTMLElement): void {
    container.textContent = '';

    // 1. Minimalist header: Title + transient status on left, single refresh icon on right
    const head = document.createElement('div');
    head.className = 'ha-sa-head';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'ha-sa-title-group';
    const title = document.createElement('h3');
    title.className = 'ha-sa-title';
    title.textContent = this.t('accounts.section.title');
    titleGroup.appendChild(title);

    if (this.noticeText) {
      const status = document.createElement('span');
      status.className = 'ha-sa-inline-status';
      status.dataset.tone = this.noticeTone;
      status.textContent = this.noticeText;
      titleGroup.appendChild(status);
    }

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'ha-sa-icon-btn';
    refreshBtn.setAttribute('aria-label', this.t('accounts.refreshAll'));
    bindNativeTooltip(refreshBtn);
    refreshBtn.disabled = this.busyAction || accountManager.getIndex().accounts.length === 0;
    if (this.busyAction) refreshBtn.setAttribute('data-spinning', 'true');
    refreshBtn.appendChild(svgIcon('M21 12a9 9 0 1 1-2.64-6.36', 'M21 3v6h-6'));
    refreshBtn.addEventListener('click', () => void this.handleRefreshAll());

    head.append(titleGroup, refreshBtn);
    container.appendChild(head);

    // 2. Unified Account Card (Accounts + built-in "+ Add Account" footer row)
    const card = document.createElement('div');
    card.className = 'ha-sa-card';

    const index = accountManager.getIndex();
    const accounts = [...index.accounts].sort((a, b) => {
      const aAct = this.activeEmail && a.email.toLowerCase() === this.activeEmail ? 0 : 1;
      const bAct = this.activeEmail && b.email.toLowerCase() === this.activeEmail ? 0 : 1;
      return aAct - bAct;
    });

    for (const acc of accounts) {
      const isActive = Boolean(this.activeEmail && acc.email.toLowerCase() === this.activeEmail);
      card.appendChild(this.buildAccountRow(acc, isActive));
    }

    // Native macOS-style "+ Add account" row at bottom of card (morphs in-place while waiting for OAuth)
    if (accountManager.oauthPending) {
      const waitingRow = document.createElement('div');
      waitingRow.className = 'ha-sa-row';

      const left = document.createElement('div');
      left.className = 'ha-sa-add-left';
      const circle = document.createElement('span');
      circle.className = 'ha-sa-add-circle';
      circle.setAttribute('data-spinning', 'true');
      circle.appendChild(svgIcon('M21 12a9 9 0 1 1-6.219-8.56'));
      const label = document.createElement('span');
      label.textContent = this.t('accounts.oauth.waiting');
      left.append(circle, label);

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = ACTION_BUTTON_CLASSES;
      cancelBtn.textContent = this.t('accounts.oauth.cancel');
      cancelBtn.addEventListener('click', () => void this.handleOAuth());

      waitingRow.append(left, cancelBtn);
      card.appendChild(waitingRow);
    } else {
      const addRow = document.createElement('button');
      addRow.type = 'button';
      addRow.className = 'ha-sa-add-row';

      const left = document.createElement('span');
      left.className = 'ha-sa-add-left';
      const circle = document.createElement('span');
      circle.className = 'ha-sa-add-circle';
      circle.appendChild(svgIcon('M12 5v14', 'M5 12h14'));
      const label = document.createElement('span');
      label.textContent = this.t('sidebar.account.add');
      left.append(circle, label);

      const hint = document.createElement('span');
      hint.className = 'ha-sa-add-hint';
      hint.textContent = this.t('accounts.oauth.hint');

      addRow.append(left, hint);
      addRow.addEventListener('click', () => void this.handleOAuth());
      card.appendChild(addRow);
    }

    container.appendChild(card);
  }

  private buildAccountRow(account: ManagedAccountMeta, isActive: boolean): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'ha-sa-row';
    if (isActive) row.dataset.active = 'true';

    const displayName = account.alias || account.name || account.email.split('@')[0] || account.email;

    // Left: Avatar + Name + Pro/Ultra pill + subtle current tag + Email
    const identity = document.createElement('div');
    identity.className = 'ha-sa-identity';

    const avatar = document.createElement('span');
    avatar.className = 'ha-sa-avatar';
    if (account.avatarUrl) {
      const img = document.createElement('img');
      img.src = account.avatarUrl;
      img.alt = displayName;
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => {
        avatar.textContent = displayName.slice(0, 1).toUpperCase();
      });
      avatar.appendChild(img);
    } else {
      avatar.textContent = displayName.slice(0, 1).toUpperCase();
    }

    const meta = document.createElement('div');
    meta.className = 'ha-sa-meta';

    const nameRow = document.createElement('div');
    nameRow.className = 'ha-sa-name-row';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'ha-sa-name';
    nameSpan.textContent = displayName;
    nameRow.appendChild(nameSpan);

    const pill = createPlanPill(account.plan);
    if (pill) nameRow.appendChild(pill);

    const emailSpan = document.createElement('span');
    emailSpan.className = 'ha-sa-email';
    emailSpan.textContent = account.email;

    meta.append(nameRow, emailSpan);
    identity.append(avatar, meta);

    // Right: Quotas and account actions
    const right = document.createElement('div');
    right.className = 'ha-sa-right';

    const groups =
      isActive && this.liveQuotaGroups.length > 0
        ? this.liveQuotaGroups
        : (account.quota?.groups ?? []);
    right.appendChild(createDualQuotaRings(groups, { size: 26, locale: this.config.locale }));

    const actions = document.createElement('div');
    actions.className = 'ha-sa-actions';

    if (isActive) {
      if (this.nativeSignOutBtn) {
        const signOutBtn = document.createElement('button');
        signOutBtn.type = 'button';
        signOutBtn.className = ACTION_BUTTON_CLASSES;
        signOutBtn.textContent = this.t('accounts.signOut');
        signOutBtn.addEventListener('click', () => void this.handleSignOut(account));
        const checkSlot = document.createElement('span');
        checkSlot.className = 'ha-sa-active-check';
        checkSlot.setAttribute('aria-label', this.t('accounts.inUse'));
        bindNativeTooltip(checkSlot);
        checkSlot.appendChild(svgIcon('M20 6L9 17l-5-5'));
        actions.append(signOutBtn, checkSlot);
      }
    } else {
      const switchBtn = document.createElement('button');
      switchBtn.type = 'button';
      switchBtn.className = ACTION_BUTTON_CLASSES;
      switchBtn.disabled = accountManager.switching;
      switchBtn.textContent =
        accountManager.switching && accountManager.switchingAccountId === account.id
          ? this.t('accounts.switchingShort')
          : this.t('accounts.switchBtn');
      switchBtn.addEventListener('click', () => void this.handleSwitch(account));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ha-sa-icon-btn ha-sa-btn-danger ha-sa-del-trigger';
      delBtn.setAttribute('aria-label', this.t('sidebar.account.forget'));
      bindNativeTooltip(delBtn);
      delBtn.appendChild(svgIcon('M3 6h18', 'M8 6V4h8v2M19 6l-1 14H6L5 6'));
      delBtn.addEventListener('click', () => void this.handleDelete(account));

      actions.append(switchBtn, delBtn);
    }

    right.appendChild(actions);
    row.append(identity, right);
    return row;
  }
}
