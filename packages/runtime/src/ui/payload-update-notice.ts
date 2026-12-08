import type { RuntimeConfig } from '../types.ts';

const NOTICE_ID = 'gravmate-payload-update-notice';

type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>;
type OnIpc = (channel: string, listener: (payload: unknown) => void) => () => void;

interface Strings {
  title: (version: string) => string;
  restart: string;
  later: string;
}

const STRINGS: Record<string, Strings> = {
  'zh-CN': { title: (v) => `GravMate 补丁已更新到 ${v}，重启后生效`, restart: '立即重启', later: '稍后' },
  'zh-TW': { title: (v) => `GravMate 補丁已更新至 ${v}，重新啟動後生效`, restart: '立即重新啟動', later: '稍後' },
  'ja-JP': { title: (v) => `GravMate パッチが ${v} に更新されました。再起動後に反映されます`, restart: '今すぐ再起動', later: '後で' },
  'ko-KR': { title: (v) => `GravMate 패치가 ${v}(으)로 업데이트되었습니다. 재시작 후 적용됩니다`, restart: '지금 재시작', later: '나중에' },
  en: { title: (v) => `GravMate patch updated to ${v}. Restart to apply.`, restart: 'Restart now', later: 'Later' },
};

function getInvoke(): Invoke | undefined {
  const fn = (globalThis as Record<string, unknown>).__GRAVMATE_IPC_INVOKE__;
  return typeof fn === 'function' ? (fn as Invoke) : undefined;
}

function getOn(): OnIpc | undefined {
  const fn = (globalThis as Record<string, unknown>).__GRAVMATE_IPC_ON__;
  return typeof fn === 'function' ? (fn as OnIpc) : undefined;
}

/**
 * Tells the user when a newer cloud payload has been downloaded (it only takes effect after
 * Antigravity restarts) and offers to restart right away.
 */
export class PayloadUpdateNotice {
  private config: RuntimeConfig;
  private dismissedVersion: string | null = null;
  private shownVersion: string | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(config: RuntimeConfig) {
    this.config = config;
  }

  start(): void {
    const onIpc = getOn();
    if (onIpc && !this.unsubscribe) {
      this.unsubscribe = onIpc('gravmate:payload-updated', (payload: unknown) => {
        const version = (payload as { version?: unknown } | undefined)?.version;
        if (typeof version === 'string' && version) this.show(version);
      });
    }
    window.addEventListener('focus', this.refreshStatus);
    this.refreshStatus();
  }

  private refreshStatus = (): void => {
    // The desktop updater can stage a payload while Antigravity remains open.
    const invoke = getInvoke();
    if (!invoke) return;
    void invoke('gravmate:payload-status')
      .then((res) => {
        const s = res as { pendingRestart?: boolean; pendingVersion?: string; current?: { version?: string } | null } | null;
        const version = s?.pendingVersion ?? s?.current?.version;
        if (s?.pendingRestart && typeof version === 'string') this.show(version);
      })
      .catch(() => undefined);
  };

  syncConfig(config: RuntimeConfig): void {
    this.config = config;
    if (this.shownVersion) {
      const existing = document.getElementById(NOTICE_ID);
      existing?.remove();
      const v = this.shownVersion;
      this.shownVersion = null;
      this.show(v);
    }
  }

  private strings(): Strings {
    return STRINGS[this.config.locale] ?? STRINGS.en!;
  }

  private show(version: string): void {
    if (!document.body || this.dismissedVersion === version) return;
    if (this.shownVersion === version && document.getElementById(NOTICE_ID)) return;
    document.getElementById(NOTICE_ID)?.remove();
    this.shownVersion = version;

    const s = this.strings();
    const box = document.createElement('div');
    box.id = NOTICE_ID;
    box.setAttribute('role', 'status');
    box.style.cssText = [
      'position:fixed',
      'right:16px',
      'bottom:16px',
      'z-index:2147483000',
      'max-width:360px',
      'padding:12px 14px',
      'border-radius:10px',
      'background:rgba(30,30,34,0.96)',
      'color:#f2f2f5',
      'font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      'box-shadow:0 6px 24px rgba(0,0,0,0.35)',
      'display:flex',
      'flex-direction:column',
      'gap:10px',
    ].join(';');

    const text = document.createElement('div');
    text.textContent = s.title(version);

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end';

    const mkButton = (label: string, primary: boolean): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = [
        'cursor:pointer',
        'border:0',
        'border-radius:6px',
        'padding:5px 12px',
        'font:inherit',
        primary ? 'background:#4c8dff;color:#fff' : 'background:rgba(255,255,255,0.12);color:inherit',
      ].join(';');
      return b;
    };

    const later = mkButton(s.later, false);
    later.addEventListener('click', () => {
      this.dismissedVersion = version;
      box.remove();
    });
    const restart = mkButton(s.restart, true);
    restart.addEventListener('click', () => {
      restart.disabled = true;
      const invoke = getInvoke();
      if (invoke) void invoke('gravmate:payload-restart').catch(() => undefined);
    });

    row.append(later, restart);
    box.append(text, row);
    document.body.appendChild(box);
  }
}
