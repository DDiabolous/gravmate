import type { PluginUiKey } from '../locales/plugin-ui.ts';
import {
  accountManager,
  alertAccountMessage,
  confirmAccountAction,
  EVENT_ACCOUNTS_CHANGED,
  shortenAccountPlan,
  type ManagedAccountMeta,
} from './account-switch.ts';
import type { MainWorldQuotaGroup } from '../bridge/main-world.ts';
import { nativeStyleSampler } from './native-style-sampler.ts';

type Translate = (key: PluginUiKey, params?: Record<string, string | number>) => string;

export interface ActiveAccountSnapshot {
  email: string;
  name: string;
  plan: string;
  avatarUrl?: string;
  quotaGroups?: MainWorldQuotaGroup[];
  locale?: string;
}

const PANEL_ID = 'ha-account-panel';
const TITLE_ID = 'ha-account-panel-title';
const STYLE_ID = 'ha-account-panel-style';

const PANEL_CSS = `
#${PANEL_ID} {
  /* Matched to Antigravity native popover tokens (same chain as composer-context.ts) */
  --ha-pop-bg: rgb(255 255 255);
  --ha-pop-fg: rgb(10 10 12);
  --ha-pop-border: rgb(10 10 12 / 6.7%);
  --ha-pop-highlight: rgb(255 255 255);
  --ha-pop-shadow: 0 14px 34px -10px rgb(10 10 12 / 6%), 0 2px 6px -1px rgb(10 10 12 / 2.4%);
  --ha-pop-divider: rgb(15 23 42 / 8%);
  position: fixed;
  z-index: 2147482000;
  inset: auto;
  margin: 0;
  width: var(--ha-account-width, 252px);
  min-width: 210px;
  max-width: min(420px, calc(100vw - 16px));
  max-height: min(420px, var(--ha-account-space, 76vh));
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: var(--ha-nm-padding);
  border-radius: var(--nux-radius-md, 12px);
  border: 1px solid var(--border, var(--ha-pop-border));
  background: var(--card, var(--ha-pop-bg));
  color: var(--foreground, var(--ha-pop-fg));
  box-shadow: var(--shadow-md, var(--ha-pop-shadow));
  font-family: inherit;
  font-size: 12px;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
  user-select: none;
  opacity: 0;
  transform: translateY(4px) scale(0.97);
  transform-origin: bottom left;
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1),
              transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
  will-change: opacity, transform;
  pointer-events: none;
}
#${PANEL_ID}[data-state="open"] {
  opacity: 1;
  transform: translateY(0) scale(1);
  pointer-events: auto;
}
html[data-ha-color-scheme="dark"] #${PANEL_ID} {
  --ha-pop-bg: rgb(19 19 23);
  --ha-pop-fg: rgb(255 255 255);
  --ha-pop-border: rgb(255 255 255 / 8.6%);
  --ha-pop-highlight: rgb(255 255 255 / 8.6%);
  --ha-pop-shadow: 0 20px 44px -12px rgb(0 0 0 / 37.6%), 0 3px 10px -2px rgb(0 0 0 / 27.5%);
  --ha-pop-divider: rgb(255 255 255 / 10%);
}
body[data-agy-theme] #${PANEL_ID} {
  background: var(--glass, var(--ha-pop-bg));
  border-color: var(--glass-border, var(--ha-pop-border));
  backdrop-filter: blur(20px) saturate(1.6);
  -webkit-backdrop-filter: blur(20px) saturate(1.6);
  box-shadow: inset 0 1px 0 var(--glass-highlight, var(--ha-pop-highlight)),
              var(--glass-shadow, var(--ha-pop-shadow));
}
@media (prefers-reduced-transparency: reduce) {
  body[data-agy-theme] #${PANEL_ID} {
    background: var(--card, var(--ha-pop-bg));
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}
#${PANEL_ID} .ha-acc-title {
  flex-shrink: 0;
  margin: 0;
  padding: var(--ha-nm-title-pad);
  font-size: 11px;
  font-weight: 600;
  opacity: 0.56;
  letter-spacing: 0.01em;
}
#${PANEL_ID} .ha-acc-icon-btn {
  appearance: none;
  border: 0;
  outline: none;
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  opacity: 0.54;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.14s ease, opacity 0.14s ease;
}
#${PANEL_ID} .ha-acc-icon-btn svg {
  width: 13px;
  height: 13px;
  display: block;
  flex-shrink: 0;
}
#${PANEL_ID} .ha-acc-icon-btn:hover {
  opacity: 1;
  background: color-mix(in srgb, currentColor 8%, transparent);
}
#${PANEL_ID} .ha-acc-icon-btn:focus,
#${PANEL_ID} .ha-acc-item:focus,
#${PANEL_ID} .ha-acc-action:focus {
  outline: none;
}
#${PANEL_ID} .ha-acc-icon-btn:focus-visible,
#${PANEL_ID} .ha-acc-item:focus-visible,
#${PANEL_ID} .ha-acc-action:focus-visible {
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, currentColor 26%, transparent);
}
#${PANEL_ID} .ha-acc-icon-btn[data-spinning="true"] svg {
  animation: ha-acc-spin 0.7s linear infinite;
}
@keyframes ha-acc-spin {
  to { transform: rotate(360deg); }
}
#${PANEL_ID} .ha-acc-list {
  display: flex;
  flex-direction: column;
  gap: var(--ha-nm-gap);
  overflow-y: auto;
  padding: 0;
  max-height: 260px;
}
#${PANEL_ID} .ha-acc-item {
  appearance: none;
  border: 0;
  outline: none;
  width: 100%;
  background: transparent;
  color: inherit;
  font-family: inherit;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: var(--ha-nm-item-pad);
  border-radius: 8px;
  text-align: left;
  cursor: pointer;
  box-sizing: border-box;
  transition: background 0.14s ease, opacity 0.14s ease;
}
#${PANEL_ID} .ha-acc-item:hover:not(:disabled) {
  background: color-mix(in srgb, currentColor 5.5%, transparent);
}
#${PANEL_ID} .ha-acc-item[data-active="true"] {
  cursor: default;
}
#${PANEL_ID} .ha-acc-item:disabled {
  opacity: 0.65;
  cursor: wait;
}
#${PANEL_ID} .ha-acc-avatar {
  width: 22px;
  height: 22px;
  border-radius: 9999px;
  flex-shrink: 0;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 600;
  background: linear-gradient(
    135deg,
    color-mix(in srgb, #3b82f6 20%, color-mix(in srgb, currentColor 9%, transparent)),
    color-mix(in srgb, #8b5cf6 20%, color-mix(in srgb, currentColor 9%, transparent))
  );
  box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 12%, transparent);
}
#${PANEL_ID} .ha-acc-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
#${PANEL_ID} .ha-acc-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
  gap: 1px;
}
#${PANEL_ID} .ha-acc-name-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
#${PANEL_ID} .ha-acc-name {
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${PANEL_ID} .ha-acc-plan-tag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 9999px;
  letter-spacing: 0.01em;
  flex-shrink: 0;
  color: color-mix(in srgb, currentColor 64%, transparent);
  background: color-mix(in srgb, currentColor 7%, transparent);
}
#${PANEL_ID} .ha-acc-plan-tag[data-tier="ultra"] {
  color: #b45309;
  background: color-mix(in srgb, #f59e0b 14%, transparent);
}
html[data-ha-color-scheme="dark"] #${PANEL_ID} .ha-acc-plan-tag[data-tier="ultra"] {
  color: #fbbf24;
  background: color-mix(in srgb, #f59e0b 18%, transparent);
}
#${PANEL_ID} .ha-acc-email {
  font-size: 10.5px;
  line-height: 1.2;
  opacity: 0.52;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${PANEL_ID} .ha-acc-right {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}
#${PANEL_ID} .ha-acc-quota-chip {
  font-size: 10.5px;
  font-weight: 500;
  opacity: 0.54;
}
#${PANEL_ID} .ha-acc-quota-chip[data-level="warn"] {
  color: #d97706;
  opacity: 0.9;
}
#${PANEL_ID} .ha-acc-quota-chip[data-level="danger"] {
  color: #dc2626;
  opacity: 0.95;
}
#${PANEL_ID} .ha-acc-check {
  width: 13px;
  height: 13px;
  opacity: 0.65;
  flex-shrink: 0;
}
#${PANEL_ID} .ha-acc-status {
  margin: 2px 6px 2px;
  padding: 4px 2px;
  font-size: 11px;
  line-height: 1.35;
  opacity: 0.62;
}
#${PANEL_ID} .ha-acc-status[data-tone="error"] {
  color: #dc2626;
  opacity: 0.9;
}
#${PANEL_ID} .ha-acc-status[data-tone="warn"] {
  color: #d97706;
  opacity: 0.9;
}
#${PANEL_ID} .ha-acc-divider {
  height: 1px;
  margin: 4px 0;
  background: var(--ha-pop-divider);
}
#${PANEL_ID} .ha-acc-footer {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}
#${PANEL_ID} .ha-acc-action {
  appearance: none;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 12px;
  font-weight: 400;
  min-height: 28px;
  padding: 4px 8px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  box-sizing: border-box;
  transition: background 0.14s ease, opacity 0.14s ease;
}
#${PANEL_ID} .ha-acc-action.ha-acc-action-secondary {
  opacity: 0.72;
}
#${PANEL_ID} .ha-acc-action.ha-acc-action-secondary:hover:not(:disabled) {
  opacity: 1;
}
#${PANEL_ID} .ha-acc-action:hover:not(:disabled) {
  background: color-mix(in srgb, currentColor 5.5%, transparent);
}
#${PANEL_ID} .ha-acc-action:disabled {
  opacity: 0.5;
  cursor: wait;
}
#${PANEL_ID} .ha-acc-action svg {
  width: 13px;
  height: 13px;
  opacity: 0.68;
  flex-shrink: 0;
}
`;

function svgIcon(
  pathD: string,
  extraPathD?: string,
  circle?: { cx: number; cy: number; r: number },
): SVGSVGElement {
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
  if (circle) {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', String(circle.cx));
    c.setAttribute('cy', String(circle.cy));
    c.setAttribute('r', String(circle.r));
    svg.appendChild(c);
  }
  return svg;
}

export class AccountPanel {
  private panel: HTMLDivElement | null = null;
  private anchor: HTMLButtonElement | null = null;
  private current: ActiveAccountSnapshot | null = null;
  private statusText = '';
  private statusTone: 'info' | 'warn' | 'error' = 'info';
  private readonly t: Translate;
  private readonly openManagePage: () => void;
  private readonly onSwitched: () => void;

  private isOpen(): boolean {
    return this.panel?.dataset.state === 'open';
  }

  private openPanel(): void {
    const panel = this.panel ?? this.create();
    nativeStyleSampler.start();
    nativeStyleSampler.applyMenuSpacing(panel);
    this.position();
    panel.dataset.state = 'open';
    this.anchor?.setAttribute('aria-expanded', 'true');
  }

  private closePanel(): void {
    if (!this.panel) return;
    this.panel.dataset.state = 'closed';
    this.anchor?.setAttribute('aria-expanded', 'false');
  }

  private readonly handleAccountsChanged = () => {
    if (this.isOpen()) {
      this.render();
    }
  };

  private readonly handleOutsidePointer = (event: PointerEvent) => {
    if (!this.isOpen()) return;
    const target = event.target as Node | null;
    if (!target) return;
    if (this.panel?.contains(target) || this.anchor?.contains(target)) return;
    this.closePanel();
  };

  private readonly handleGlobalKeydown = (event: KeyboardEvent) => {
    if (!this.isOpen() || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.closePanel();
    this.anchor?.focus();
  };

  constructor(t: Translate, openManagePage: () => void, onSwitched: () => void) {
    this.t = t;
    this.openManagePage = openManagePage;
    this.onSwitched = onSwitched;
    window.addEventListener(EVENT_ACCOUNTS_CHANGED, this.handleAccountsChanged);
    document.addEventListener('pointerdown', this.handleOutsidePointer, true);
    document.addEventListener('keydown', this.handleGlobalKeydown, true);
  }

  public sync(anchor: HTMLButtonElement): void {
    this.anchor = anchor;
    anchor.setAttribute('aria-controls', PANEL_ID);
    anchor.setAttribute('aria-haspopup', 'dialog');
    anchor.setAttribute('aria-expanded', String(this.isOpen()));
    this.position();
  }

  public toggle(anchor: HTMLButtonElement, current: ActiveAccountSnapshot | null): void {
    this.sync(anchor);
    if (this.isOpen()) {
      this.closePanel();
      return;
    }

    this.current = current?.email ? current : null;
    this.statusText = '';
    this.statusTone = 'info';
    this.openPanel();
    this.render();
    void accountManager.list().then(() => {
      if (this.isOpen()) this.render();
    });
  }

  private position(): void {
    if (!this.anchor?.isConnected || !this.panel) return;
    const footer = this.anchor.closest<HTMLElement>('#ha-sidebar-footer');
    const quotaCard = footer?.querySelector<HTMLElement>('.ha-sb-quota-card');
    const quotaRect = quotaCard?.getBoundingClientRect();

    let targetWidth: number;
    let left: number;
    if (quotaRect && quotaRect.width >= 160) {
      targetWidth = Math.max(210, Math.min(420, Math.round(quotaRect.width)));
      left = Math.max(4, Math.min(Math.round(quotaRect.left), window.innerWidth - targetWidth - 8));
    } else {
      const barRect = (footer ?? this.anchor).getBoundingClientRect();
      const rawInset = footer ? Number.parseFloat(footer.style.getPropertyValue('--ha-sb-inset-x')) : NaN;
      const insetX = Number.isFinite(rawInset) ? rawInset : 2;
      targetWidth = Math.max(210, Math.min(420, Math.round(barRect.width - insetX * 2)));
      left = Math.max(4, Math.min(Math.round(barRect.left + insetX), window.innerWidth - targetWidth - 8));
    }

    this.panel.style.setProperty('--ha-account-width', `${targetWidth}px`);

    const anchorRect = this.anchor.getBoundingClientRect();
    this.panel.style.left = `${left}px`;
    this.panel.style.bottom = `${Math.max(10, window.innerHeight - anchorRect.top + 8)}px`;
    this.panel.style.setProperty('--ha-account-space', `${Math.max(160, anchorRect.top - 20)}px`);
  }

  private create(): HTMLDivElement {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = PANEL_CSS;
      document.head.appendChild(style);
    }

    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.dataset.state = 'closed';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-labelledby', TITLE_ID);
    panel.setAttribute('data-ha-ignore', 'true');
    window.addEventListener('resize', () => this.position());
    document.body.appendChild(panel);
    this.panel = panel;
    return panel;
  }

  private async handleSwitch(account: ManagedAccountMeta): Promise<void> {
    if (accountManager.switching) return;
    this.closePanel();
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
    if (outcome.busy || !outcome.ok) {
      if (!outcome.busy) {
        await alertAccountMessage({
          title: this.t('accounts.confirm.switchFailed.title'),
          message: this.t('sidebar.account.switch.failed'),
          okLabel: this.t('accounts.confirm.ok'),
        });
      }
      return;
    }

    this.statusText = '';
    this.onSwitched();
  }

  private async handleOAuthAdd(): Promise<void> {
    if (accountManager.oauthPending) {
      await accountManager.cancelOAuth();
      this.statusText = '';
      this.render();
      return;
    }
    this.statusText = '';
    this.statusTone = 'info';
    this.render();
    const res = await accountManager.startOAuth('antigravity_enterprise');
    if (res.ok && res.account) {
      this.statusText = this.t('accounts.oauth.added', { email: res.account.email });
      this.statusTone = 'info';
      setTimeout(() => {
        if (this.statusText) {
          this.statusText = '';
          this.render();
        }
      }, 3500);
    } else if (res.error && /cancel/i.test(res.error)) {
      this.statusText = '';
      this.statusTone = 'info';
    } else {
      this.statusText = this.t('accounts.oauth.failed');
      this.statusTone = 'error';
      setTimeout(() => {
        if (this.statusTone === 'error') {
          this.statusText = '';
          this.render();
        }
      }, 4000);
    }
    this.render();
  }

  private render(): void {
    const panel = this.panel;
    if (!panel || !this.isOpen()) return;

    const index = accountManager.getIndex();
    const activeEmailLower = (this.current?.email || '').toLowerCase();

    panel.textContent = '';

    const title = document.createElement('h2');
    title.id = TITLE_ID;
    title.className = 'ha-acc-title';
    title.textContent = this.t('accounts.section.title');
    panel.appendChild(title);

    const list = document.createElement('div');
    list.className = 'ha-acc-list';

    const accounts = [...index.accounts].sort((a, b) => {
      const aActive = a.email.toLowerCase() === activeEmailLower ? 0 : 1;
      const bActive = b.email.toLowerCase() === activeEmailLower ? 0 : 1;
      return aActive - bActive;
    });

    if (accounts.length === 0 && this.current) {
      list.appendChild(
        this.buildRow(
          {
            id: '__current__',
            email: this.current.email,
            name: this.current.name || this.current.email,
            avatarUrl: this.current.avatarUrl,
            plan: this.current.plan,
            createdAt: 0,
            lastUsedAt: 0,
          },
          true,
        ),
      );
    } else {
      for (const acc of accounts) {
        const isActive = Boolean(activeEmailLower && acc.email.toLowerCase() === activeEmailLower);
        list.appendChild(this.buildRow(acc, isActive));
      }
    }
    panel.appendChild(list);

    if (this.statusText) {
      const status = document.createElement('div');
      status.className = 'ha-acc-status';
      status.dataset.tone = this.statusTone;
      status.textContent = this.statusText;
      panel.appendChild(status);
    }

    const divider = document.createElement('div');
    divider.className = 'ha-acc-divider';
    panel.appendChild(divider);

    // Keep the footer actions in equal-width columns.
    const footer = document.createElement('div');
    footer.className = 'ha-acc-footer';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'ha-acc-action';
    addBtn.setAttribute(
      'aria-label',
      accountManager.oauthPending ? this.t('accounts.oauth.cancel') : this.t('sidebar.account.add'),
    );
    addBtn.append(
      svgIcon('M12 5v14', 'M5 12h14'),
      document.createTextNode(
        accountManager.oauthPending ? this.t('accounts.oauth.cancel') : this.t('sidebar.account.addShort'),
      ),
    );
    addBtn.addEventListener('click', () => void this.handleOAuthAdd());

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'ha-acc-action ha-acc-action-secondary';
    settingsBtn.setAttribute('aria-label', this.t('sidebar.account.openAccount'));
    settingsBtn.append(
      svgIcon('M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', undefined, { cx: 12, cy: 7, r: 4 }),
      document.createTextNode(this.t('sidebar.account.manageShort')),
    );
    settingsBtn.addEventListener('click', () => {
      this.closePanel();
      this.openManagePage();
    });

    footer.append(addBtn, settingsBtn);
    panel.appendChild(footer);
    this.position();
  }

  private buildRow(account: ManagedAccountMeta, isActive: boolean): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ha-acc-item';
    if (isActive) {
      btn.dataset.active = 'true';
      btn.setAttribute('aria-current', 'true');
    }
    btn.disabled = accountManager.switching;

    const displayName = account.alias || account.name || account.email.split('@')[0] || account.email;

    const avatar = document.createElement('span');
    avatar.className = 'ha-acc-avatar';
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

    const meta = document.createElement('span');
    meta.className = 'ha-acc-meta';

    const nameRow = document.createElement('span');
    nameRow.className = 'ha-acc-name-row';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'ha-acc-name';
    nameSpan.textContent = displayName;
    nameRow.appendChild(nameSpan);

    const planRaw = shortenAccountPlan(account.plan);
    if (planRaw) {
      const tag = document.createElement('span');
      tag.className = 'ha-acc-plan-tag';
      const lower = planRaw.toLowerCase();
      if (lower.includes('ultra')) {
        tag.dataset.tier = 'ultra';
        tag.textContent = 'Ultra';
      } else if (lower.includes('pro')) {
        tag.dataset.tier = 'pro';
        tag.textContent = 'Pro';
      } else {
        tag.textContent = planRaw;
      }
      nameRow.appendChild(tag);
    }
    meta.appendChild(nameRow);

    const emailSpan = document.createElement('span');
    emailSpan.className = 'ha-acc-email';
    emailSpan.textContent = account.email;
    meta.appendChild(emailSpan);

    const right = document.createElement('span');
    right.className = 'ha-acc-right';

    if (isActive) {
      const check = svgIcon('M20 6L9 17l-5-5');
      check.classList.add('ha-acc-check');
      right.appendChild(check);
    }

    btn.append(avatar, meta, right);

    if (!isActive && account.id !== '__current__') {
      btn.addEventListener('click', () => void this.handleSwitch(account));
    }

    return btn;
  }
}
