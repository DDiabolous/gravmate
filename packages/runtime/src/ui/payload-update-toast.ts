import { formatPluginText, type PluginUiKey } from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';
import type { AppearanceManager } from './appearance-manager.ts';

const ANNOUNCED_STORAGE_KEY = 'gravmate:announced-payload-update';

export const PAYLOAD_UPDATED_CHANNEL = 'gravmate:payload-updated';
export const PAYLOAD_STATUS_CHANNEL = 'gravmate:payload-status';
export const PAYLOAD_RESTART_CHANNEL = 'gravmate:payload-restart';

export interface PayloadUpdatedEvent {
  version: string;
  requiresRestart: boolean;
}

export function formatPayloadVersionLabel(version: string): string {
  const trimmed = version.trim();
  if (!trimmed) return '';
  return /^\d/.test(trimmed) ? `v${trimmed}` : trimmed;
}

export function parsePayloadUpdatedEvent(
  arg1: unknown,
  arg2?: unknown,
): PayloadUpdatedEvent | null {
  const raw = (arg2 ?? arg1) as { version?: unknown; requiresRestart?: unknown } | null | undefined;
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.version !== 'string') return null;
  const version = raw.version.trim();
  if (!version) return null;
  if (raw.requiresRestart === false) return null;
  return {
    version,
    requiresRestart: true,
  };
}

export function extractPendingRestartVersion(status: unknown): string | null {
  if (!status || typeof status !== 'object') return null;
  const record = status as { pendingRestart?: unknown; pendingVersion?: unknown };
  if (record.pendingRestart !== true) return null;
  if (typeof record.pendingVersion !== 'string') return null;
  const trimmed = record.pendingVersion.trim();
  return trimmed.length > 0 ? trimmed : null;
}

type IpcOnFn = (channel: string, listener: (...args: unknown[]) => void) => () => void;
type IpcInvokeFn = (channel: string, ...args: unknown[]) => Promise<unknown>;

function getIpcOn(): IpcOnFn | null {
  const fn = (globalThis as unknown as Record<string, unknown>).__GRAVMATE_IPC_ON__;
  return typeof fn === 'function' ? (fn as IpcOnFn) : null;
}

function getIpcInvoke(): IpcInvokeFn | null {
  const fn = (globalThis as unknown as Record<string, unknown>).__GRAVMATE_IPC_INVOKE__;
  return typeof fn === 'function' ? (fn as IpcInvokeFn) : null;
}

function readAnnouncedVersion(): string | null {
  try {
    return window.sessionStorage.getItem(ANNOUNCED_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeAnnouncedVersion(version: string): void {
  try {
    window.sessionStorage.setItem(ANNOUNCED_STORAGE_KEY, version);
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

export class PayloadUpdateNotifier {
  private config: RuntimeConfig;
  private appearanceManager: AppearanceManager;
  private activeVersion: string | null = null;
  private restarting = false;
  private unsubIpc: (() => void) | null = null;
  private statusTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(config: RuntimeConfig, appearanceManager: AppearanceManager) {
    this.config = config;
    this.appearanceManager = appearanceManager;
  }

  start(): void {
    const onIpc = getIpcOn();
    if (onIpc && !this.unsubIpc) {
      this.unsubIpc = onIpc(PAYLOAD_UPDATED_CHANNEL, (arg1: unknown, arg2?: unknown) => {
        const event = parsePayloadUpdatedEvent(arg1, arg2);
        if (event) {
          this.announceForVersion(event.version);
        }
      });
    }

    if (!this.statusTimer) {
      this.statusTimer = setTimeout(() => {
        this.statusTimer = null;
        void this.checkPendingStatus();
      }, 1500);
    }
  }

  syncConfig(next: RuntimeConfig): void {
    this.config = next;
  }

  stop(): void {
    if (this.statusTimer) {
      clearTimeout(this.statusTimer);
      this.statusTimer = null;
    }
    if (this.unsubIpc) {
      this.unsubIpc();
      this.unsubIpc = null;
    }
    this.activeVersion = null;
    this.restarting = false;
  }

  private t(key: PluginUiKey, params?: Record<string, string | number>): string {
    return formatPluginText(this.config, key, params);
  }

  private async checkPendingStatus(): Promise<void> {
    const invoke = getIpcInvoke();
    if (!invoke) return;
    try {
      const status = await invoke(PAYLOAD_STATUS_CHANNEL);
      const pendingVersion = extractPendingRestartVersion(status);
      if (pendingVersion) {
        this.announceForVersion(pendingVersion);
      }
    } catch {
      // Ignore host IPC errors
    }
  }

  private announceForVersion(rawVersion: string): void {
    const version = formatPayloadVersionLabel(rawVersion);
    if (!version) return;
    if (this.activeVersion === version || readAnnouncedVersion() === version) return;

    this.activeVersion = version;
    this.restarting = false;
    writeAnnouncedVersion(version);
    const userTitle = this.appearanceManager.getPreferences().petUserTitle.trim();
    const text = userTitle
      ? this.t('payloadUpdate.bubble.named', { name: userTitle, version })
      : this.t('payloadUpdate.bubble', { version });
    this.appearanceManager.announcePetNotification(
      text,
      12000,
      true,
      () => {
        void this.handleRestart();
      },
    );
  }

  private async handleRestart(): Promise<void> {
    if (this.restarting) return;
    const invoke = getIpcInvoke();
    if (!invoke) return;

    this.restarting = true;
    this.appearanceManager.announcePetNotification(this.t('payloadUpdate.restarting'), 5000, false);
    try {
      const ok = await invoke(PAYLOAD_RESTART_CHANNEL);
      if (ok === false) {
        this.restarting = false;
      }
    } catch {
      this.restarting = false;
    }
  }
}
