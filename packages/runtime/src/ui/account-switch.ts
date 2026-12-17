import { ACCOUNT_SWITCH_EMAIL_PATTERN, OVERLAY_ID, SHARED_PLAN_PILL_CSS, SWITCH_OVERLAY_CSS, accountSwitchOverlayMarkup, sampleSwitchWallpaperTint } from './account-switch-overlay.ts';
import { hasCenterLoadingIndicator, hasVisibleWorkspaceEditor, isVisibleWorkspaceElement } from './workspace-readiness.ts';
import {
  applyMainWorldModelById,
  fetchMainWorldSnapshot,
  invalidateMainWorldQuotaCache,
  navigateMainWorldRoute,
  type MainWorldQuotaGroup,
} from '../bridge/main-world.ts';

export { SHARED_PLAN_PILL_CSS };

type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>;

export interface ManagedAccountQuota {
  groups: MainWorldQuotaGroup[];
  updatedAt: number;
}

export interface ManagedAccountMeta {
  id: string;
  email: string;
  name: string;
  alias?: string;
  avatarUrl?: string;
  plan?: string;
  planId?: string;
  projectId?: string;
  oauthClientKey?: string;
  isGcpTos?: boolean;
  quota?: ManagedAccountQuota | null;
  createdAt: number;
  lastUsedAt: number;
}

export interface AccountVaultIndex {
  version: number;
  currentAccountId: string | null;
  accounts: ManagedAccountMeta[];
}

export interface HotSwitchOutcome {
  ok: boolean;
  busy?: boolean;
  error?: string;
  account?: ManagedAccountMeta;
}

export const EVENT_ACCOUNTS_CHANGED = 'gravmate:accounts-changed';

const COMPOSER_SELECTOR =
  '[aria-label="Message input"][contenteditable="true"], [aria-label="Message input"] [contenteditable="true"], textarea[aria-label="Message input"], [data-testid="message-input"][contenteditable="true"], [data-testid="message-input"] [contenteditable="true"], textarea[data-testid="message-input"]';
const STOP_LABEL_RE = /stop|cancel|停止|取消|중지/i;
const OVERLAY_STYLE_ID = 'ha-account-switch-overlay-style';
const AUX_SIDEBAR_TOGGLE_SELECTOR = '[data-testid="toggle-aux-sidebar"]';
const RESTORE_AUX_CLOSED_KEY = 'ha_switch_restore_aux_closed';
const RESTORE_AUX_TTL_MS = 45_000;

function getAuxSidebarToggle(): HTMLButtonElement | null {
  if (typeof document === 'undefined') return null;
  for (const btn of document.querySelectorAll<HTMLButtonElement>(AUX_SIDEBAR_TOGGLE_SELECTOR)) {
    if (isVisibleWorkspaceElement(btn)) return btn;
  }
  return null;
}

function isAuxSidebarOpen(btn: HTMLButtonElement | null = getAuxSidebarToggle()): boolean | null {
  if (!btn || !btn.isConnected) return null;
  const pressed = btn.getAttribute('aria-pressed');
  if (pressed === 'true') return true;
  if (pressed === 'false') return false;
  const expanded = btn.getAttribute('aria-expanded');
  if (expanded === 'true') return true;
  if (expanded === 'false') return false;
  const dataState = btn.getAttribute('data-state');
  if (dataState === 'open' || dataState === 'on') return true;
  if (dataState === 'closed' || dataState === 'off') return false;

  const rect = btn.getBoundingClientRect();
  if (rect.width <= 0 || typeof window === 'undefined') return null;
  // When the right aux pane is visible, the toggle sits at the left of that pane (~>=180px from window right edge).
  return window.innerWidth - rect.right >= 180;
}

function markRestoreAuxClosed(shouldClose: boolean): void {
  try {
    if (shouldClose) sessionStorage.setItem(RESTORE_AUX_CLOSED_KEY, String(Date.now()));
    else sessionStorage.removeItem(RESTORE_AUX_CLOSED_KEY);
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

function hasPendingRestoreAuxClosed(): boolean {
  try {
    const raw = sessionStorage.getItem(RESTORE_AUX_CLOSED_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || Date.now() - ts > RESTORE_AUX_TTL_MS) {
      sessionStorage.removeItem(RESTORE_AUX_CLOSED_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

let closingAuxPromise: Promise<boolean> | null = null;

async function closeAuxSidebarOnce(): Promise<boolean> {
  if (closingAuxPromise) return closingAuxPromise;
  closingAuxPromise = (async () => {
    const btn = getAuxSidebarToggle();
    if (!btn || btn.disabled || isAuxSidebarOpen(btn) !== true) return false;
    btn.click();
    await new Promise<void>((resolve) => setTimeout(resolve, 180));
    if (isAuxSidebarOpen() === false) {
      markRestoreAuxClosed(false);
      return true;
    }
    return false;
  })().finally(() => {
    closingAuxPromise = null;
  });
  return closingAuxPromise;
}

async function restoreAuxSidebarIfNeeded(watchMs = 2400): Promise<void> {
  if (!hasPendingRestoreAuxClosed()) return;
  const deadline = Date.now() + watchMs;
  let clicked = false;
  while (Date.now() <= deadline && hasPendingRestoreAuxClosed()) {
    const btn = getAuxSidebarToggle();
    const open = isAuxSidebarOpen(btn);
    if (open === true && !clicked && btn && !btn.disabled) {
      clicked = true;
      if (await closeAuxSidebarOnce()) return;
    } else if (clicked && open === false) {
      markRestoreAuxClosed(false);
      return;
    }
    if (Date.now() >= deadline) break;
    await new Promise<void>((resolve) => setTimeout(resolve, 200));
  }
  markRestoreAuxClosed(false);
}
function showSwitchOverlay(target?: ManagedAccountMeta, tint?: string): void {
  if (typeof document === 'undefined' || !document.body) return;
  if (!document.getElementById(OVERLAY_STYLE_ID)) {
    const style = document.createElement('style');
    style.id = OVERLAY_STYLE_ID;
    style.textContent = SWITCH_OVERLAY_CSS + SHARED_PLAN_PILL_CSS;
    document.head.appendChild(style);
  }
  document.getElementById(OVERLAY_ID)?.remove();

  const template = document.createElement('template');
  const name = [target?.alias, target?.name].find((value) => value?.trim() && !ACCOUNT_SWITCH_EMAIL_PATTERN.test(value));
  const plan = shortenAccountPlan(target?.plan);
  template.innerHTML = accountSwitchOverlayMarkup(
    document.documentElement.getAttribute('data-ha-theme'),
    target && { name: name?.trim(), avatarUrl: target.avatarUrl, plan: plan === 'Pro' || plan === 'Ultra' ? plan : undefined },
  );
  const overlay = template.content.firstElementChild as HTMLElement;
  if (tint) overlay.style.setProperty('--ha-switch-tint', tint);
  document.body.appendChild(overlay);
  requestAnimationFrame(() => {
    overlay.dataset.visible = 'true';
  });
}

function hideSwitchOverlay(): void {
  const overlay = document.getElementById(OVERLAY_ID);
  if (!overlay) return;
  overlay.dataset.leaving = 'true';
  setTimeout(() => overlay.remove(), 380);
}

function getIpc(): Invoke | null {
  const fn = (globalThis as Record<string, unknown>).__GRAVMATE_IPC_INVOKE__;
  return typeof fn === 'function' ? (fn as Invoke) : null;
}

interface SwitchOverlayStatus {
  supported?: boolean;
  pending?: { id: string; email: string } | null;
}

async function getSwitchOverlayStatus(invoke: Invoke): Promise<SwitchOverlayStatus | null> {
  try {
    return await invoke('gravmate:accounts-switch-overlay-status') as SwitchOverlayStatus | null;
  } catch {
    return null;
  }
}

let watchingSwitchOverlay = false;

export async function resumeAccountSwitchOverlay(): Promise<void> {
  const invoke = getIpc();
  if (!invoke || watchingSwitchOverlay) return;
  watchingSwitchOverlay = true;
  try {
    const pending = (await getSwitchOverlayStatus(invoke))?.pending;
    if (!pending) return;

    const deadline = Date.now() + 28000;
    let stable = false;
    while (Date.now() < deadline) {
      const snapshot = await fetchMainWorldSnapshot(false, false);
      const shellReady = !hasCenterLoadingIndicator() && (hasVisibleWorkspaceEditor() ||
        isVisibleWorkspaceElement(document.querySelector('[data-testid="settings-button"]')));
      const ready = shellReady && snapshot?.serviceReady === true &&
        snapshot.user?.email.trim().toLowerCase() === pending.email;
      if (ready && stable) {
        if (hasPendingRestoreAuxClosed()) {
          const closed = await closeAuxSidebarOnce();
          if (!closed) void restoreAuxSidebarIfNeeded(1800);
        }
        await invoke('gravmate:accounts-switch-overlay-ready', pending);
        return;
      }
      stable = ready;
      await new Promise<void>((resolve) => setTimeout(resolve, 350));
    }
  } catch {
    // The main process removes the overlay if this renderer cannot signal readiness.
  } finally {
    watchingSwitchOverlay = false;
  }
}

function getComposer(): HTMLElement | null {
  return document.querySelector<HTMLElement>(COMPOSER_SELECTOR);
}

function readDraft(editor: HTMLElement | null): string {
  if (!editor) return '';
  return editor instanceof HTMLTextAreaElement ? editor.value : editor.innerText ?? '';
}

export function isConversationStreaming(): boolean {
  const editor = getComposer();
  return Array.from(document.querySelectorAll<HTMLButtonElement>('button')).some((button) => {
    if (!button.getClientRects().length || button.disabled || button.closest('[role="dialog"]')) {
      return false;
    }
    const label = button.getAttribute('aria-label') ?? button.title ?? '';
    return (
      STOP_LABEL_RE.test(label) &&
      (/(generat|response|agent|turn|task|回复|生成|作業|応答|응답)/i.test(label) ||
        Boolean(editor && button.parentElement?.parentElement?.contains(editor)))
    );
  });
}

export function shortenAccountPlan(plan: string | undefined): string {
  const cleaned = String(plan || '').trim();
  if (!cleaned) return '';
  if (/ultra/i.test(cleaned)) return 'Ultra';
  if (/pro/i.test(cleaned)) return 'Pro';
  if (/plus/i.test(cleaned)) return 'Plus';
  if (/enterprise/i.test(cleaned)) return 'Enterprise';
  if (/business/i.test(cleaned)) return 'Business';
  return cleaned;
}

export function getQuotaMinPct(account: ManagedAccountMeta): number | null {
  const groups = account.quota?.groups;
  if (!groups || groups.length === 0) return null;
  let min = 100;
  let found = false;
  for (const g of groups) {
    if (g.fiveHour) {
      min = Math.min(min, g.fiveHour.pctLeft);
      found = true;
    } else if (g.weekly) {
      min = Math.min(min, g.weekly.pctLeft);
      found = true;
    }
  }
  return found ? min : null;
}

export function pickNextAvailableAccount(
  accounts: readonly ManagedAccountMeta[],
  activeEmail: string,
): ManagedAccountMeta | null {
  const lower = activeEmail.trim().toLowerCase();
  const others = accounts.filter((a) => a.email.toLowerCase() !== lower);
  if (others.length === 0) return null;

  // Prefer accounts with known quota > 0, sorted by highest minimum remaining pct
  const scored = others
    .map((acc) => ({ acc, pct: getQuotaMinPct(acc) }))
    .sort((a, b) => (b.pct ?? 50) - (a.pct ?? 50));

  const nonDepleted = scored.find((s) => s.pct === null || s.pct > 0);
  return (nonDepleted ?? scored[0])?.acc ?? null;
}

/** Shared CSS for the Pro iridescent pillow badge and Ultra black-gold badge. */
export function createPlanPill(plan: string | undefined): HTMLSpanElement | null {
  const short = shortenAccountPlan(plan);
  if (!short) return null;
  const pill = document.createElement('span');
  pill.className = 'ha-plan-pill';
  pill.dataset.plan = short.toLowerCase();
  pill.textContent = short;
  return pill;
}

class AccountManagerController {
  public switching = false;
  public switchingAccountId = '';
  public oauthPending = false;
  private cachedIndex: AccountVaultIndex = { version: 1, currentAccountId: null, accounts: [] };
  private autoImportedEmails = new Set<string>();

  public getIndex(): AccountVaultIndex {
    return this.cachedIndex;
  }

  private emitChange(detail?: Record<string, unknown>): void {
    window.dispatchEvent(new CustomEvent(EVENT_ACCOUNTS_CHANGED, { detail: detail ?? {} }));
  }

  public async list(): Promise<AccountVaultIndex> {
    const invoke = getIpc();
    if (!invoke) return this.cachedIndex;
    try {
      const res = (await invoke('gravmate:accounts-list')) as AccountVaultIndex | null;
      if (res && Array.isArray(res.accounts)) {
        this.cachedIndex = res;
      }
    } catch {
      // Keep cached index
    }
    return this.cachedIndex;
  }

  public async autoEnrollCurrent(liveProfile: {
    email?: string;
    name?: string;
    avatarUrl?: string;
    plan?: string;
    planId?: string;
  }): Promise<void> {
    const email = liveProfile.email?.trim().toLowerCase();
    if (!email || this.autoImportedEmails.has(email) || this.switching) return;
    this.autoImportedEmails.add(email);
    await this.importCurrent(liveProfile);
  }

  public async importCurrent(liveProfile?: {
    email?: string;
    name?: string;
    avatarUrl?: string;
    plan?: string;
    planId?: string;
  }): Promise<{ ok: boolean; account?: ManagedAccountMeta; error?: string }> {
    const invoke = getIpc();
    if (!invoke) return { ok: false, error: 'IPC unavailable' };
    try {
      const res = (await invoke('gravmate:accounts-import-current', liveProfile ?? {})) as {
        ok?: boolean;
        account?: ManagedAccountMeta;
        index?: AccountVaultIndex;
        error?: string;
      };
      if (res?.index) this.cachedIndex = res.index;
      if (res?.ok) this.emitChange({ importedCurrent: true });
      return { ok: Boolean(res?.ok), account: res?.account, error: res?.error };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }

  public async startOAuth(
    clientKey: 'antigravity_enterprise' | 'antigravity_gcp' = 'antigravity_enterprise',
  ): Promise<{ ok: boolean; account?: ManagedAccountMeta; error?: string }> {
    const invoke = getIpc();
    if (!invoke) return { ok: false, error: 'IPC unavailable' };
    this.oauthPending = true;
    this.emitChange({ oauthPending: true });
    try {
      const res = (await invoke('gravmate:accounts-oauth-start', { clientKey })) as {
        ok?: boolean;
        account?: ManagedAccountMeta;
        index?: AccountVaultIndex;
        error?: string;
      };
      if (res?.index) this.cachedIndex = res.index;
      return { ok: Boolean(res?.ok), account: res?.account, error: res?.error };
    } catch (err) {
      return { ok: false, error: String(err) };
    } finally {
      this.oauthPending = false;
      this.emitChange({ oauthPending: false });
    }
  }

  public async cancelOAuth(): Promise<void> {
    const invoke = getIpc();
    this.oauthPending = false;
    try {
      await invoke?.('gravmate:accounts-oauth-cancel');
    } catch {
      // Ignore
    }
    this.emitChange({ oauthPending: false });
  }

  public async importData(rawInput: string): Promise<{
    ok: boolean;
    importedCount: number;
    errors: string[];
    error?: string;
  }> {
    const invoke = getIpc();
    if (!invoke) return { ok: false, importedCount: 0, errors: [], error: 'IPC unavailable' };
    try {
      const res = (await invoke('gravmate:accounts-import-data', rawInput)) as {
        ok?: boolean;
        importedCount?: number;
        errors?: string[];
        index?: AccountVaultIndex;
        error?: string;
      };
      if (res?.index) this.cachedIndex = res.index;
      if (res?.ok) this.emitChange({ importedData: true });
      return {
        ok: Boolean(res?.ok),
        importedCount: res?.importedCount ?? 0,
        errors: Array.isArray(res?.errors) ? res.errors : [],
        error: res?.error,
      };
    } catch (err) {
      return { ok: false, importedCount: 0, errors: [], error: String(err) };
    }
  }

  public async exportJson(): Promise<{ ok: boolean; json?: string; count?: number; error?: string }> {
    const invoke = getIpc();
    if (!invoke) return { ok: false, error: 'IPC unavailable' };
    try {
      const res = (await invoke('gravmate:accounts-export-json')) as {
        ok?: boolean;
        json?: string;
        count?: number;
        error?: string;
      };
      return { ok: Boolean(res?.ok), json: res?.json, count: res?.count, error: res?.error };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }

  public async refreshQuota(accountId?: string): Promise<{ ok: boolean; total: number; refreshedAccountIds: string[] }> {
    const invoke = getIpc();
    const failed = { ok: false, total: 0, refreshedAccountIds: [] };
    if (!invoke) return failed;
    try {
      const res = (await invoke('gravmate:accounts-refresh-quota', accountId)) as {
        ok?: boolean;
        total?: number;
        refreshedAccountIds?: string[];
        index?: AccountVaultIndex;
      };
      if (res?.index) this.cachedIndex = res.index;
      const refreshedAccountIds = Array.isArray(res?.refreshedAccountIds) ? res.refreshedAccountIds : [];
      if (refreshedAccountIds.length > 0) this.emitChange({ quotaRefreshed: true });
      return {
        ok: Boolean(res?.ok) && refreshedAccountIds.length > 0,
        total: res?.total ?? 0,
        refreshedAccountIds,
      };
    } catch {
      return failed;
    }
  }

  public async updateAccount(patch: {
    id: string;
    alias?: string;
    plan?: string;
    name?: string;
    avatarUrl?: string;
  }): Promise<boolean> {
    const invoke = getIpc();
    if (!invoke) return false;
    try {
      const res = (await invoke('gravmate:accounts-update', patch)) as {
        ok?: boolean;
        index?: AccountVaultIndex;
      };
      if (res?.index) this.cachedIndex = res.index;
      if (res?.ok) this.emitChange({ updated: patch.id });
      return Boolean(res?.ok);
    } catch {
      return false;
    }
  }

  public async deleteAccount(accountId: string): Promise<boolean> {
    const invoke = getIpc();
    if (!invoke) return false;
    try {
      const res = (await invoke('gravmate:accounts-delete', accountId)) as {
        ok?: boolean;
        index?: AccountVaultIndex;
      };
      if (res?.index) this.cachedIndex = res.index;
      if (res?.ok) this.emitChange({ deleted: accountId });
      return Boolean(res?.ok);
    } catch {
      return false;
    }
  }

  /**
   * Seamless hot-switch: swaps Keychain + fallback credentials, restarts only
   * descendant `language_server`, keeps window & active conversation alive,
   * then refreshes userStatus, quota, and validates selected model availability.
   */
  public async hotSwitch(
    accountId: string,
    opts?: { force?: boolean; failureMessage?: string },
  ): Promise<HotSwitchOutcome> {
    if (this.switching) return { ok: false, busy: true };
    if (!opts?.force && isConversationStreaming()) {
      return { ok: false, busy: true };
    }
    const invoke = getIpc();
    if (!invoke) return { ok: false, error: 'IPC unavailable' };

    const target = this.cachedIndex.accounts.find((a) => a.id === accountId);
    const prevRoute = location.pathname;
    const prevDraft = readDraft(getComposer());
    const auxWasClosed = isAuxSidebarOpen() === false;
    markRestoreAuxClosed(auxWasClosed);

    this.switching = true;
    this.switchingAccountId = accountId;
    this.emitChange({ switching: true, accountId });

    try {
      const nativeOverlay = (await getSwitchOverlayStatus(invoke))?.supported === true;
      const root = document.documentElement;
      const theme = root.getAttribute('data-ha-theme');
      const tint = sampleSwitchWallpaperTint(theme);
      if (!nativeOverlay) showSwitchOverlay(target, tint);
      const res = (await invoke('gravmate:accounts-hot-switch', accountId, {
        nativeOverlay,
        scheme: root.getAttribute('data-ha-color-scheme'),
        theme,
        tint,
        failureMessage: opts?.failureMessage,
      })) as {
        ok?: boolean;
        busy?: boolean;
        hotSwitched?: boolean;
        respawned?: boolean;
        account?: ManagedAccountMeta;
        index?: AccountVaultIndex;
        error?: string;
      };
      if (res?.index) this.cachedIndex = res.index;
      if (!res?.ok) {
        markRestoreAuxClosed(false);
        return { ok: false, busy: res?.busy, error: res?.error || 'Hot switch failed' };
      }

      await invalidateMainWorldQuotaCache();

      // Poll MainWorld up to 8s until supervisor-respawned language_server publishes new userStatus
      const targetEmailLower = (res.account?.email || target?.email || '').toLowerCase();
      let confirmedSnap = null;
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        await new Promise<void>((r) => setTimeout(r, 400));
        const snap = await fetchMainWorldSnapshot(true, true);
        if (snap?.serviceReady && snap.user?.email) {
          confirmedSnap = snap;
          if (!targetEmailLower || snap.user.email.toLowerCase() === targetEmailLower) {
            break;
          }
        }
      }

      // Guard against accidental route drift to /onboarding or / during language_server reconnect
      if (/^\/c\//.test(prevRoute) && location.pathname !== prevRoute) {
        await navigateMainWorldRoute(prevRoute);
      }

      // Restore composer draft if reconnect cleared it
      if (prevDraft) {
        const editor = getComposer();
        if (editor && !readDraft(editor)) {
          editor.focus();
          document.execCommand('insertText', false, prevDraft);
        }
      }

      // Auto-fallback model if the previously selected model is unavailable on the new account (e.g. Ultra -> Pro)
      if (confirmedSnap && confirmedSnap.selectedModelId && confirmedSnap.modelFamilies.length > 0) {
        const availableIds = new Set<string>();
        for (const fam of confirmedSnap.modelFamilies) {
          for (const v of fam.variants) availableIds.add(v.modelId);
        }
        if (availableIds.size > 0 && !availableIds.has(confirmedSnap.selectedModelId)) {
          const fallbackModelId = confirmedSnap.modelFamilies[0]?.variants[0]?.modelId;
          if (fallbackModelId) {
            await applyMainWorldModelById(fallbackModelId);
          }
        }
      }

      if (hasPendingRestoreAuxClosed()) {
        const closed = await closeAuxSidebarOnce();
        if (!closed && !nativeOverlay) {
          void restoreAuxSidebarIfNeeded(2400);
        }
      }

      this.emitChange({ switchedAccount: res.account ?? target });
      if (nativeOverlay) {
        void resumeAccountSwitchOverlay();
        void restoreAuxSidebarIfNeeded(2400);
      }
      return { ok: true, account: res.account ?? target };
    } catch (err) {
      markRestoreAuxClosed(false);
      return { ok: false, error: String(err) };
    } finally {
      this.switching = false;
      this.switchingAccountId = '';
      hideSwitchOverlay();
      this.emitChange({ switching: false });
    }
  }
}

export const accountManager = new AccountManagerController();

const CONFIRM_DIALOG_ID = 'ha-account-confirm-dialog';
const CONFIRM_STYLE_ID = 'ha-account-confirm-style';

const CONFIRM_DIALOG_CSS = `
#${CONFIRM_DIALOG_ID} {
  --ha-cd-bg: rgb(255 255 255);
  --ha-cd-fg: rgb(10 10 12);
  --ha-cd-border: rgb(10 10 12 / 9%);
  --ha-cd-shadow: 0 22px 54px -14px rgb(10 10 12 / 22%), 0 4px 14px -2px rgb(10 10 12 / 8%);
  margin: auto;
  padding: 20px 22px 18px;
  width: min(360px, calc(100vw - 32px));
  box-sizing: border-box;
  border-radius: 16px;
  border: 1px solid var(--border, var(--ha-cd-border));
  background: var(--card, var(--ha-cd-bg));
  color: var(--foreground, var(--ha-cd-fg));
  box-shadow: var(--shadow-lg, var(--ha-cd-shadow));
  font-family: inherit;
  user-select: none;
}
html[data-ha-color-scheme="dark"] #${CONFIRM_DIALOG_ID} {
  --ha-cd-bg: rgb(19 19 23);
  --ha-cd-fg: rgb(255 255 255);
  --ha-cd-border: rgb(255 255 255 / 8.6%);
  --ha-cd-shadow: 0 26px 60px -12px rgb(0 0 0 / 56%);
}
body[data-agy-theme] #${CONFIRM_DIALOG_ID} {
  background: var(--glass, var(--ha-cd-bg));
  border-color: var(--glass-border, var(--ha-cd-border));
  backdrop-filter: blur(20px) saturate(1.6);
  -webkit-backdrop-filter: blur(20px) saturate(1.6);
}
#${CONFIRM_DIALOG_ID}::backdrop {
  background: rgba(10, 12, 16, 0.34);
  backdrop-filter: blur(3px);
  -webkit-backdrop-filter: blur(3px);
}
#${CONFIRM_DIALOG_ID} .ha-cd-title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.35;
}
#${CONFIRM_DIALOG_ID} .ha-cd-detail {
  margin: 0 0 18px;
  font-size: 13px;
  line-height: 1.5;
  opacity: 0.68;
  word-break: break-word;
}
#${CONFIRM_DIALOG_ID} .ha-cd-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
#${CONFIRM_DIALOG_ID} .ha-cd-btn {
  appearance: none;
  border: 0;
  outline: none;
  height: 30px;
  padding: 0 14px;
  border-radius: 9999px;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  background: color-mix(in srgb, currentColor 7%, transparent);
  color: inherit;
  transition: background 140ms ease, opacity 140ms ease;
}
#${CONFIRM_DIALOG_ID} .ha-cd-btn:hover {
  background: color-mix(in srgb, currentColor 12%, transparent);
}
#${CONFIRM_DIALOG_ID} .ha-cd-btn:focus-visible {
  outline: 2px solid var(--ha-cd-fg);
  outline-offset: 2px;
}
#${CONFIRM_DIALOG_ID} .ha-cd-btn-primary {
  background: var(--ha-cd-fg);
  color: var(--ha-cd-bg);
}
#${CONFIRM_DIALOG_ID} .ha-cd-btn-primary:hover {
  opacity: 0.88;
  background: var(--ha-cd-fg);
}
#${CONFIRM_DIALOG_ID} .ha-cd-btn-danger {
  background: #dc2626;
  color: #ffffff;
}
#${CONFIRM_DIALOG_ID} .ha-cd-btn-danger:hover {
  background: #b91c1c;
}
`;

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  detail?: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
}

let confirmationOpen = false;

export async function confirmAccountAction(opts: ConfirmDialogOptions): Promise<boolean> {
  if (typeof document === 'undefined' || !document.body || confirmationOpen) return false;
  confirmationOpen = true;
  try {
    const invoke = getIpc();
    if (invoke) {
      try {
        const result = await invoke('gravmate:accounts-confirm', opts) as {
          available?: boolean;
          confirmed?: boolean;
        } | null;
        if (result?.available === true) return result.confirmed === true;
      } catch {
        // Older installations may not expose native confirmation.
      }
    }
    return await showAccountConfirmationDialog(opts);
  } finally {
    confirmationOpen = false;
  }
}

function showAccountConfirmationDialog(opts: ConfirmDialogOptions): Promise<boolean> {
  if (!document.getElementById(CONFIRM_STYLE_ID)) {
    const style = document.createElement('style');
    style.id = CONFIRM_STYLE_ID;
    style.textContent = CONFIRM_DIALOG_CSS;
    document.head.appendChild(style);
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (val: boolean) => {
      if (settled) return;
      settled = true;
      dialog.remove();
      resolve(val);
    };

    const dialog = document.createElement('dialog');
    dialog.id = CONFIRM_DIALOG_ID;
    dialog.setAttribute('data-ha-ignore', 'true');

    const title = document.createElement('h4');
    title.className = 'ha-cd-title';
    title.textContent = opts.message || opts.title;

    const detail = document.createElement('p');
    detail.className = 'ha-cd-detail';
    detail.textContent = opts.detail || '';

    const actions = document.createElement('div');
    actions.className = 'ha-cd-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'ha-cd-btn';
    cancelBtn.textContent = opts.cancelLabel;
    cancelBtn.addEventListener('click', () => finish(false));

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = opts.destructive
      ? 'ha-cd-btn ha-cd-btn-danger'
      : 'ha-cd-btn ha-cd-btn-primary';
    confirmBtn.textContent = opts.confirmLabel;
    confirmBtn.addEventListener('click', () => finish(true));

    actions.append(cancelBtn, confirmBtn);
    dialog.append(title);
    if (opts.detail) dialog.append(detail);
    dialog.append(actions);

    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(false);
    });
    dialog.addEventListener('close', () => finish(false));
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) finish(false);
    });

    document.body.appendChild(dialog);
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    (opts.destructive ? cancelBtn : confirmBtn).focus();
  });
}
