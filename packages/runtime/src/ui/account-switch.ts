import { ACCOUNT_SWITCH_EMAIL_PATTERN, OVERLAY_ID, SHARED_PLAN_PILL_CSS, SWITCH_OVERLAY_CSS, accountSwitchOverlayMarkup, sampleSwitchWallpaperTint } from './account-switch-overlay.ts';
import { nativeStyleSampler } from './native-style-sampler.ts';
import { hasCenterLoadingIndicator, hasVisibleWorkspaceEditor, isVisibleWorkspaceElement } from './workspace-readiness.ts';
import {
  applyMainWorldModelById,
  fetchMainWorldSnapshot,
  invalidateMainWorldQuotaCache,
  navigateMainWorldRoute,
  nativeAccount,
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
  needsReauth?: boolean;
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

type IpcOnFn = (channel: string, listener: (...args: unknown[]) => void) => () => void;

function getIpcOn(): IpcOnFn | null {
  const fn = (globalThis as Record<string, unknown>).__GRAVMATE_IPC_ON__;
  return typeof fn === 'function' ? (fn as IpcOnFn) : null;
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
    let resume = await invoke('gravmate:accounts-switch-resume').catch(() => null) as
      { ticket: string; email: string } | null;
    if (!pending && !resume) return;

    const deadline = Date.now() + (resume ? 16000 : 28000);
    let stable = false;
    let lastEmail = '';
    let identityStable = false;
    if (resume) await nativeAccount('refresh').catch(() => null);
    while (Date.now() < deadline) {
      const snapshot = await fetchMainWorldSnapshot(false, false);
      const email = snapshot?.serviceReady ? snapshot.user?.email.trim().toLowerCase() : '';
      if (resume) {
        lastEmail = email || lastEmail;
        if (email === resume.email && identityStable) {
          const result = await invoke('gravmate:accounts-switch-result', resume.ticket, email) as { ok?: boolean };
          if (!result?.ok) return;
          resume = null;
          await accountManager.list();
          if (!pending) return;
        } else {
          identityStable = email === resume.email;
          await new Promise<void>((resolve) => setTimeout(resolve, 350));
          continue;
        }
      }
      if (!pending) return;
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
    if (resume) await invoke('gravmate:accounts-switch-result', resume.ticket, lastEmail === resume.email ? '' : lastEmail);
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
  if (/free|standard|starter/i.test(cleaned)) return '';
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
  private observedEmail = '';
  private observedGeneration = 0;
  private retryAfter = 0;

  public async usesNativeLogin(): Promise<boolean> {
    return (await getIpc()?.('gravmate:accounts-native-login').catch(() => false)) === true;
  }

  public async startNativeLogin(account: ManagedAccountMeta): Promise<boolean> {
    if (this.switching || isConversationStreaming()) return false;
    this.switching = true;
    this.observedGeneration++;
    this.observedEmail = '';
    try {
      const invoke = getIpc();
      if (!invoke || !await invoke('gravmate:accounts-native-start', account.id)) return false;
      const email = await nativeAccount('login', account.isGcpTos);
      if (!email || email !== account.email.trim().toLowerCase()) return false;
      // The renderer store can lag behind a successful browser redirect.
      for (let attempt = 0; attempt < 20; attempt++) {
        const snap = await fetchMainWorldSnapshot(false, false);
        if (snap?.serviceReady && snap.user?.email?.trim().toLowerCase() === email) {
          const index = await invoke('gravmate:accounts-native-current', email) as AccountVaultIndex | null;
          if (index?.currentAccountId !== account.id) return false;
          this.cachedIndex = index;
          this.observedEmail = email;
          this.retryAfter = Infinity;
          await invalidateMainWorldQuotaCache();
          this.emitChange({ switchedAccount: account });
          return true;
        }
        await new Promise<void>(resolve => setTimeout(resolve, 400));
      }
      return false;
    } catch {
      return false;
    } finally {
      if (!this.observedEmail) await getIpc()?.('gravmate:accounts-native-unconfirmed', account.id).catch(() => {});
      this.switching = false;
    }
  }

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
    if (!email || this.switching || (email === this.observedEmail && Date.now() < this.retryAfter)) return;
    this.observedEmail = email;
    const generation = ++this.observedGeneration;
    this.retryAfter = Infinity;
    let verified = false;
    try {
      const native = await this.usesNativeLogin();
      if (generation !== this.observedGeneration) return;
      if (!native) {
        verified = (await this.importCurrent(liveProfile)).ok;
        return;
      }
      const identity = await nativeAccount('identity');
      if (generation !== this.observedGeneration || identity !== email) return;
      const index = await getIpc()?.('gravmate:accounts-native-current', email) as AccountVaultIndex | null;
      if (!index || generation !== this.observedGeneration) return;
      this.cachedIndex = index;
      verified = true;
      this.emitChange({ importedCurrent: true });
    } catch {
      // A navigation can detach the bridge while the host is signing in.
    } finally {
      if (!verified && generation === this.observedGeneration) this.retryAfter = Date.now() + 30000;
    }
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
        ticket?: string;
        legacy112?: boolean;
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
      await nativeAccount('refresh').catch(() => null);

      // Match the reload path. Ignore transient identities during service startup.
      const targetEmailLower = (res.account?.email || target?.email || '').trim().toLowerCase();
      let confirmedSnap = null;
      let previousMatch = false;
      let observedEmail = '';
      let retriedRefresh = false;
      const refreshAfter = Date.now() + 2000;
      const deadline = Date.now() + (res.ticket ? 16000 : 8000);
      while (Date.now() < deadline) {
        await new Promise<void>((r) => setTimeout(r, 400));
        const snap = await fetchMainWorldSnapshot(Boolean(res.legacy112), Boolean(res.legacy112));
        observedEmail = snap?.serviceReady ? snap.user?.email.trim().toLowerCase() || '' : '';
        const matches = Boolean(observedEmail && observedEmail === targetEmailLower);
        if (!matches && !retriedRefresh && Date.now() >= refreshAfter) {
          retriedRefresh = true;
          await nativeAccount('refresh').catch(() => null);
        }
        if (res.legacy112 && observedEmail) confirmedSnap = snap;
        if (matches && (res.legacy112 || previousMatch)) {
          confirmedSnap = snap;
          break;
        }
        previousMatch = matches;
      }

      if (res.ticket) {
        const identity = confirmedSnap || observedEmail !== targetEmailLower ? observedEmail : '';
        const result = await invoke('gravmate:accounts-switch-result', res.ticket, identity) as {
          ok?: boolean; needsReauth?: boolean; index?: AccountVaultIndex; error?: string;
        };
        if (!result?.ok) {
          markRestoreAuxClosed(false);
          return {
            ok: false,
            needsReauth: Boolean(result?.needsReauth),
            error: result?.error || 'Account switch not confirmed',
          };
        }
        if (result.index) this.cachedIndex = result.index;
      }

      if (!confirmedSnap && !res.legacy112) {
        markRestoreAuxClosed(false);
        return { ok: false, error: 'Account switch not confirmed' };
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

const CONFIRM_BACKDROP_ID = 'ha-account-confirm-backdrop';
const CONFIRM_DIALOG_ID = 'ha-account-confirm-dialog';
const CONFIRM_STYLE_ID = 'ha-account-confirm-style';

const CONFIRM_DIALOG_CSS = `
#${CONFIRM_BACKDROP_ID} {
  position: fixed;
  inset: 0;
  z-index: 2147482500;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(10, 12, 16, 0.24);
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
  opacity: 0;
  transition: opacity 160ms cubic-bezier(0.16, 1, 0.3, 1);
}
#${CONFIRM_BACKDROP_ID}[data-state="open"] {
  opacity: 1;
}
#${CONFIRM_BACKDROP_ID}[data-state="closing"] {
  opacity: 0;
  transition-duration: 120ms;
  transition-timing-function: ease;
}
html[data-ha-color-scheme="dark"] #${CONFIRM_BACKDROP_ID} {
  background: rgba(0, 0, 0, 0.48);
}
#${CONFIRM_DIALOG_ID} {
  --ha-cd-bg: rgb(255 255 255);
  --ha-cd-fg: rgb(17 24 39);
  --ha-cd-border: rgb(10 10 12 / 8%);
  --ha-cd-shadow: 0 18px 46px -12px rgb(10 10 12 / 20%), 0 4px 12px -2px rgb(10 10 12 / 7%);
  --ha-cd-primary-bg: #2b6cb0;
  --ha-cd-primary-hover: #245c97;
  margin: 0;
  padding: var(--ha-nd-pad, 18px 22px);
  width: fit-content;
  min-width: min(280px, calc(100vw - 32px));
  max-width: min(var(--ha-nd-max-w, 512px), calc(100vw - 32px));
  box-sizing: border-box;
  border-radius: var(--ha-nd-radius, 20px);
  border: var(--ha-nd-border, 1px solid var(--border, var(--ha-cd-border)));
  background: var(--card, var(--ha-cd-bg));
  color: var(--foreground, var(--ha-cd-fg));
  box-shadow: var(--ha-nd-shadow, var(--shadow-lg, var(--ha-cd-shadow)));
  font-family: inherit;
  user-select: none;
  opacity: 0;
  transform: scale(0.96) translateY(4px);
  transition: opacity var(--ha-nd-duration, 160ms) var(--ha-nd-easing, cubic-bezier(0.16, 1, 0.3, 1)),
              transform var(--ha-nd-duration, 160ms) var(--ha-nd-easing, cubic-bezier(0.16, 1, 0.3, 1));
  will-change: opacity, transform;
}
#${CONFIRM_BACKDROP_ID}[data-state="open"] #${CONFIRM_DIALOG_ID} {
  opacity: 1;
  transform: scale(1) translateY(0);
}
#${CONFIRM_BACKDROP_ID}[data-state="closing"] #${CONFIRM_DIALOG_ID} {
  opacity: 0;
  transform: scale(0.97) translateY(2px);
  transition-duration: 120ms;
  transition-timing-function: ease;
}
html[data-ha-color-scheme="dark"] #${CONFIRM_DIALOG_ID} {
  --ha-cd-bg: rgb(26 27 32);
  --ha-cd-fg: rgb(244 244 246);
  --ha-cd-border: rgb(255 255 255 / 9%);
  --ha-cd-shadow: 0 24px 56px -12px rgb(0 0 0 / 54%);
  --ha-cd-primary-bg: #3178c6;
  --ha-cd-primary-hover: #3b82f6;
}
body[data-agy-theme] #${CONFIRM_DIALOG_ID} {
  background: var(--glass, var(--card, var(--ha-cd-bg)));
  border-color: var(--glass-border, var(--border, var(--ha-cd-border)));
  backdrop-filter: blur(20px) saturate(1.6);
  -webkit-backdrop-filter: blur(20px) saturate(1.6);
}
@media (prefers-reduced-transparency: reduce) {
  body[data-agy-theme] #${CONFIRM_DIALOG_ID} {
    background: var(--card, var(--ha-cd-bg));
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  #${CONFIRM_BACKDROP_ID},
  #${CONFIRM_DIALOG_ID} {
    transition-duration: 0.01ms !important;
  }
}
#${CONFIRM_DIALOG_ID} .ha-cd-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}
#${CONFIRM_DIALOG_ID} .ha-cd-title {
  margin: 0;
  font-size: var(--ha-nd-title-size, 15px);
  font-weight: var(--ha-nd-title-weight, 600);
  line-height: var(--ha-nd-title-line, 1.35);
}
#${CONFIRM_DIALOG_ID} .ha-cd-close {
  appearance: none;
  border: 0;
  outline: none;
  width: var(--ha-nd-close-size, 26px);
  height: var(--ha-nd-close-size, 26px);
  padding: 0;
  border-radius: 9999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: inherit;
  opacity: 0.6;
  cursor: pointer;
  flex-shrink: 0;
  transition: opacity 140ms ease, background 140ms ease;
}
#${CONFIRM_DIALOG_ID} .ha-cd-close:hover {
  opacity: 1;
  background: color-mix(in srgb, currentColor 8%, transparent);
}
#${CONFIRM_DIALOG_ID} .ha-cd-close:focus-visible {
  opacity: 1;
  outline: 2px solid var(--ha-nd-primary-bg, var(--ha-cd-primary-bg));
  outline-offset: 2px;
}
#${CONFIRM_DIALOG_ID} .ha-cd-body {
  margin: 0 0 16px;
}
#${CONFIRM_DIALOG_ID} .ha-cd-message {
  margin: 0;
  font-size: var(--ha-nd-body-size, 13.5px);
  line-height: var(--ha-nd-body-line, 1.5);
  opacity: 0.86;
  word-break: break-word;
}
#${CONFIRM_DIALOG_ID} .ha-cd-detail {
  margin: 6px 0 0;
  font-size: calc(var(--ha-nd-body-size, 13.5px) - 1px);
  line-height: var(--ha-nd-body-line, 1.5);
  opacity: 0.62;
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
  height: var(--ha-nd-btn-h, 30px);
  min-width: 0;
  padding: var(--ha-nd-btn-pad, 0 14px);
  border-radius: var(--ha-nd-btn-radius, 9999px);
  font-family: inherit;
  font-size: var(--ha-nd-btn-size, 13px);
  font-weight: var(--ha-nd-btn-weight, 500);
  cursor: pointer;
  background: var(--ha-nd-cancel-bg, color-mix(in srgb, currentColor 7%, transparent));
  color: var(--ha-nd-cancel-color, inherit);
  transition: background 140ms ease, filter 140ms ease, opacity 140ms ease;
}
#${CONFIRM_DIALOG_ID} .ha-cd-btn:hover {
  filter: brightness(0.95);
}
#${CONFIRM_DIALOG_ID} .ha-cd-btn:focus-visible {
  outline: 2px solid var(--ha-nd-primary-bg, var(--ha-cd-primary-bg));
  outline-offset: 2px;
}
#${CONFIRM_DIALOG_ID} .ha-cd-btn-primary {
  background: var(--ha-nd-primary-bg, var(--ha-cd-primary-bg));
  color: var(--ha-nd-primary-color, #ffffff);
}
#${CONFIRM_DIALOG_ID} .ha-cd-btn-primary:hover {
  background: var(--ha-nd-primary-bg, var(--ha-cd-primary-hover));
  filter: brightness(0.92);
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

export interface AlertDialogOptions {
  title: string;
  message: string;
  detail?: string;
  okLabel: string;
}

let confirmationOpen = false;

export async function confirmAccountAction(opts: ConfirmDialogOptions): Promise<boolean> {
  if (typeof document === 'undefined' || !document.body || confirmationOpen) return false;
  confirmationOpen = true;
  try {
    return await showAccountModalDialog({
      title: opts.title,
      message: opts.message,
      detail: opts.detail,
      confirmLabel: opts.confirmLabel,
      cancelLabel: opts.cancelLabel,
      focusCancel: Boolean(opts.destructive),
    });
  } finally {
    confirmationOpen = false;
  }
}

export async function alertAccountMessage(opts: AlertDialogOptions): Promise<void> {
  if (typeof document === 'undefined' || !document.body || confirmationOpen) return;
  confirmationOpen = true;
  try {
    await showAccountModalDialog({
      title: opts.title,
      message: opts.message,
      detail: opts.detail,
      confirmLabel: opts.okLabel,
    });
  } finally {
    confirmationOpen = false;
  }
}

export function listenAccountSwitchErrors(
  getTitle: () => string,
  getOkLabel: () => string,
): () => void {
  const on = getIpcOn();
  if (!on) return () => {};
  return on('gravmate:accounts-switch-error', (arg1: unknown, arg2?: unknown) => {
    const raw = (arg2 ?? arg1) as { message?: unknown } | null | undefined;
    const message = typeof raw?.message === 'string' ? raw.message.trim() : '';
    if (!message) return;
    void alertAccountMessage({
      title: getTitle(),
      message,
      okLabel: getOkLabel(),
    });
  });
}

function showAccountModalDialog(opts: {
  title: string;
  message: string;
  detail?: string;
  confirmLabel: string;
  cancelLabel?: string;
  focusCancel?: boolean;
}): Promise<boolean> {
  if (!document.getElementById(CONFIRM_STYLE_ID)) {
    const style = document.createElement('style');
    style.id = CONFIRM_STYLE_ID;
    style.textContent = CONFIRM_DIALOG_CSS;
    document.head.appendChild(style);
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    };
    const finish = (val: boolean) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', handleKeyDown, true);
      backdrop.style.pointerEvents = 'none';
      backdrop.dataset.state = 'closing';
      setTimeout(() => backdrop.remove(), 140);
      resolve(val);
    };

    document.getElementById(CONFIRM_BACKDROP_ID)?.remove();

    const backdrop = document.createElement('div');
    backdrop.id = CONFIRM_BACKDROP_ID;
    backdrop.setAttribute('data-ha-ignore', 'true');

    const dialog = document.createElement('div');
    dialog.id = CONFIRM_DIALOG_ID;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('data-ha-ignore', 'true');
    nativeStyleSampler.applyDialogMetrics(dialog);

    const header = document.createElement('div');
    header.className = 'ha-cd-header';

    const title = document.createElement('h4');
    title.className = 'ha-cd-title';
    title.textContent = opts.title || opts.message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ha-cd-close';
    closeBtn.setAttribute('aria-label', opts.cancelLabel || opts.confirmLabel);
    const closeSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    closeSvg.setAttribute('width', '14');
    closeSvg.setAttribute('height', '14');
    closeSvg.setAttribute('viewBox', '0 0 14 14');
    closeSvg.setAttribute('fill', 'none');
    closeSvg.setAttribute('aria-hidden', 'true');
    const closePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    closePath.setAttribute('d', 'M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5');
    closePath.setAttribute('stroke', 'currentColor');
    closePath.setAttribute('stroke-width', '1.35');
    closePath.setAttribute('stroke-linecap', 'round');
    closeSvg.appendChild(closePath);
    closeBtn.appendChild(closeSvg);
    closeBtn.addEventListener('click', () => finish(false));

    header.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'ha-cd-body';
    if (opts.message && opts.title && opts.message !== opts.title) {
      const msgEl = document.createElement('p');
      msgEl.className = 'ha-cd-message';
      msgEl.textContent = opts.message;
      body.appendChild(msgEl);
    }
    if (opts.detail) {
      const detailEl = document.createElement('p');
      detailEl.className = 'ha-cd-detail';
      detailEl.textContent = opts.detail;
      body.appendChild(detailEl);
    }

    const actions = document.createElement('div');
    actions.className = 'ha-cd-actions';

    let cancelBtn: HTMLButtonElement | null = null;
    if (opts.cancelLabel) {
      cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'ha-cd-btn';
      cancelBtn.textContent = opts.cancelLabel;
      cancelBtn.addEventListener('click', () => finish(false));
      actions.appendChild(cancelBtn);
    }

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'ha-cd-btn ha-cd-btn-primary';
    confirmBtn.textContent = opts.confirmLabel;
    confirmBtn.addEventListener('click', () => finish(true));
    actions.appendChild(confirmBtn);

    dialog.append(header);
    if (body.childElementCount > 0) dialog.append(body);
    dialog.append(actions);

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) finish(false);
    });
    document.addEventListener('keydown', handleKeyDown, true);

    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);
    requestAnimationFrame(() => {
      if (!settled && backdrop.isConnected) {
        backdrop.dataset.state = 'open';
      }
    });
    (opts.focusCancel && cancelBtn ? cancelBtn : confirmBtn).focus();
  });
}
