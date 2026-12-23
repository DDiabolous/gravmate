import { buildAccountSwitchOverlaySnippet } from './account-switch-overlay.ts';

/**
 * Main-process multi-account vault, OAuth login, quota fetcher, and seamless
 * hot-switch IPC for Antigravity 2.0.
 *
 * Hot-switch mechanism (inspired by Antigravity-Manager):
 *   1. Refresh target account access_token if expiring within 15 minutes.
 *   2. Write credentials to OS Keychain/Credential Manager (`gemini:antigravity`)
 *      AND local fallback files (`~/.gemini/jetski-standalone-oauth-token`,
 *      `~/.gemini/antigravity/antigravity-oauth-token`) + sync `app_storage.json`
 *      onboarding flags so no ToS/login dialog appears.
 *   3. Terminate ONLY descendant `language_server` subprocesses of the current
 *      Antigravity Electron process (`process.pid`), keeping the main window and
 *      active conversation intact.
 *   4. Re-assert credentials immediately after kill to defeat exit-hook races.
 *   5. Wait for Antigravity's supervisor to respawn `language_server`. Keep the
 *      separate overlay visible until the workspace reports the target account.
 */

export const ACCOUNT_SWITCH_MARKER = '__GRAVMATE_ACCOUNT_MANAGER_IPC_INSTALLED__';
const ACCOUNT_SWITCH_BLOCK = /\n?\/\* gravmate:account-switch:start \*\/[\s\S]*?\/\* gravmate:account-switch:end \*\/\n?/g;

export interface ParsedImportAccountEntry {
  refreshToken: string;
  accessToken?: string;
  expiryTimestamp?: number;
  idToken?: string;
  email?: string;
  name?: string;
  alias?: string;
  avatarUrl?: string;
  plan?: string;
  oauthClientKey?: string;
  projectId?: string;
  isGcpTos?: boolean;
}

/**
 * Pure parser for flexible account imports:
 * - Single or newline-separated refresh tokens (`1//...`)
 * - GravMate export JSON (`{ accounts: [...] }`)
 * - Antigravity-Manager export JSON (array or `{ accounts: [...] }` with `token.refresh_token`)
 */
export function parseAccountImportPayload(rawInput: string): ParsedImportAccountEntry[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  const out: ParsedImportAccountEntry[] = [];
  const seen = new Set<string>();

  const pushEntry = (entry: ParsedImportAccountEntry | null) => {
    if (!entry || !entry.refreshToken) return;
    const rt = entry.refreshToken.trim();
    if (!rt || seen.has(rt)) return;
    seen.add(rt);
    out.push({ ...entry, refreshToken: rt });
  };

  const parseObj = (item: unknown): ParsedImportAccountEntry | null => {
    if (!item || typeof item !== 'object') return null;
    const obj = item as Record<string, unknown>;
    const tokenObj = (obj.token && typeof obj.token === 'object' ? obj.token : null) as Record<string, unknown> | null;
    const refreshToken =
      (typeof obj.refreshToken === 'string' && obj.refreshToken) ||
      (typeof obj.refresh_token === 'string' && obj.refresh_token) ||
      (typeof tokenObj?.refresh_token === 'string' && tokenObj.refresh_token) ||
      (typeof tokenObj?.refreshToken === 'string' && tokenObj.refreshToken) ||
      '';
    if (!refreshToken.trim()) return null;

    const accessToken =
      (typeof obj.accessToken === 'string' && obj.accessToken) ||
      (typeof obj.access_token === 'string' && obj.access_token) ||
      (typeof tokenObj?.access_token === 'string' && tokenObj.access_token) ||
      (typeof tokenObj?.accessToken === 'string' && tokenObj.accessToken) ||
      undefined;

    const rawExpiry =
      obj.expiryTimestamp ?? obj.expiry_timestamp ?? tokenObj?.expiry_timestamp ?? tokenObj?.expiryTimestamp;
    const expiryTimestamp =
      typeof rawExpiry === 'number' && Number.isFinite(rawExpiry)
        ? rawExpiry > 10_000_000_000
          ? Math.floor(rawExpiry / 1000)
          : Math.floor(rawExpiry)
        : undefined;

    const idToken =
      (typeof obj.idToken === 'string' && obj.idToken) ||
      (typeof obj.id_token === 'string' && obj.id_token) ||
      (typeof tokenObj?.id_token === 'string' && tokenObj.id_token) ||
      undefined;

    const email =
      (typeof obj.email === 'string' && obj.email.trim()) ||
      (typeof tokenObj?.email === 'string' && tokenObj.email.trim()) ||
      undefined;

    const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : undefined;
    const alias = typeof obj.alias === 'string' && obj.alias.trim() ? obj.alias.trim() : undefined;
    const avatarUrl =
      (typeof obj.avatarUrl === 'string' && obj.avatarUrl.trim()) ||
      (typeof obj.picture === 'string' && obj.picture.trim()) ||
      undefined;
    const plan = typeof obj.plan === 'string' && obj.plan.trim() ? obj.plan.trim() : undefined;
    const oauthClientKey =
      (typeof obj.oauthClientKey === 'string' && obj.oauthClientKey.trim()) ||
      (typeof tokenObj?.oauth_client_key === 'string' && tokenObj.oauth_client_key.trim()) ||
      undefined;
    const projectId =
      (typeof obj.projectId === 'string' && obj.projectId.trim()) ||
      (typeof tokenObj?.project_id === 'string' && tokenObj.project_id.trim()) ||
      undefined;
    const isGcpTos =
      typeof obj.isGcpTos === 'boolean'
        ? obj.isGcpTos
        : typeof tokenObj?.is_gcp_tos === 'boolean'
          ? tokenObj.is_gcp_tos
          : undefined;

    return {
      refreshToken,
      accessToken,
      expiryTimestamp,
      idToken,
      email,
      name,
      alias,
      avatarUrl,
      plan,
      oauthClientKey,
      projectId,
      isGcpTos,
    };
  };

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) pushEntry(parseObj(item));
        return out;
      }
      if (parsed && typeof parsed === 'object') {
        const record = parsed as Record<string, unknown>;
        if (Array.isArray(record.accounts)) {
          for (const item of record.accounts) pushEntry(parseObj(item));
          return out;
        }
        pushEntry(parseObj(record));
        return out;
      }
    } catch {
      // Fall through to line-by-line refresh token extraction
    }
  }

  for (const line of trimmed.split(/\r?\n/)) {
    const clean = line.trim().replace(/^["',]+|["',]+$/g, '');
    if (!clean) continue;
    if (clean.startsWith('1//') || clean.length >= 24) {
      pushEntry({ refreshToken: clean });
    }
  }

  return out;
}

/**
 * Parses a Keyring / fallback file credential payload (`go-keyring-base64:...` or JSON).
 */
export function parseAntigravityCredentialBlob(raw: string): {
  accessToken: string;
  refreshToken: string;
  expiryTimestamp: number;
  email: string;
  idToken?: string;
} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let jsonText = trimmed;
  if (trimmed.startsWith('go-keyring-base64:')) {
    try {
      jsonText = Buffer.from(trimmed.slice('go-keyring-base64:'.length).trim(), 'base64').toString('utf8');
    } catch {
      return null;
    }
  }
  try {
    const obj = JSON.parse(jsonText) as Record<string, unknown>;
    const tok = (obj.token && typeof obj.token === 'object' ? obj.token : obj) as Record<string, unknown>;
    const refreshToken = typeof tok.refresh_token === 'string' ? tok.refresh_token.trim() : '';
    const accessToken = typeof tok.access_token === 'string' ? tok.access_token.trim() : '';
    if (!refreshToken) return null;
    let expiryTimestamp = 0;
    if (typeof tok.expiry === 'string') {
      const parsedMs = Date.parse(tok.expiry);
      if (Number.isFinite(parsedMs)) expiryTimestamp = Math.floor(parsedMs / 1000);
    } else if (typeof tok.expiry_date === 'number' && Number.isFinite(tok.expiry_date)) {
      expiryTimestamp = tok.expiry_date > 10_000_000_000 ? Math.floor(tok.expiry_date / 1000) : Math.floor(tok.expiry_date);
    }
    const email =
      (typeof obj.id_token_email === 'string' && obj.id_token_email.trim()) ||
      (typeof obj.email === 'string' && obj.email.trim()) ||
      '';
    const idToken = typeof obj.id_token === 'string' && obj.id_token.trim() ? obj.id_token.trim() : undefined;
    return { accessToken, refreshToken, expiryTimestamp, email, idToken };
  } catch {
    return null;
  }
}

/**
 * Formats an Antigravity `gemini:antigravity` Keyring / fallback JSON payload.
 * On macOS `security -i`, omit `id_token` if the encoded line would exceed 3800 bytes.
 */
export function buildAntigravityKeyringPayload(params: {
  accessToken: string;
  refreshToken: string;
  expiryTimestamp: number;
  email: string;
  idToken?: string;
  forMacKeychain?: boolean;
}): string {
  const secs =
    params.expiryTimestamp > 10_000_000_000
      ? Math.floor(params.expiryTimestamp / 1000)
      : Math.floor(params.expiryTimestamp || Date.now() / 1000 + 3500);
  const iso = new Date(secs * 1000).toISOString().replace(/\.(\d{3})Z$/, '.$1000Z');
  const base: Record<string, unknown> = {
    token: {
      access_token: params.accessToken,
      token_type: 'Bearer',
      refresh_token: params.refreshToken,
      expiry: iso,
      expires_in: 3599,
    },
    auth_method: 'consumer',
    id_token_email: params.email,
  };
  if (params.idToken) {
    const withId = JSON.stringify({ ...base, id_token: params.idToken });
    if (!params.forMacKeychain || Buffer.from(withId, 'utf8').toString('base64').length <= 3600) {
      return withId;
    }
  }
  return JSON.stringify(base);
}

/**
 * Patches an existing `gemini:antigravity-unified` credential blob in-place,
 * preserving all unknown client-owned metadata fields while updating OAuth
 * tokens and email. Returns `null` if the input cannot be parsed as a unified
 * credential object with a `token` sub-object.
 */
export function patchUnifiedCredentialBlob(
  raw: string,
  params: {
    accessToken: string;
    refreshToken: string;
    expiryTimestamp: number;
    email: string;
    idToken?: string;
    forMacKeychain?: boolean;
    forWinCredMan?: boolean;
  },
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const encoded = trimmed.startsWith('go-keyring-base64:');
  let jsonText = trimmed;
  if (encoded) {
    try {
      jsonText = Buffer.from(trimmed.slice('go-keyring-base64:'.length).trim(), 'base64').toString('utf8');
    } catch {
      return null;
    }
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const root = parsed as Record<string, unknown>;
  if (!root.token || typeof root.token !== 'object' || Array.isArray(root.token)) return null;
  const token = root.token as Record<string, unknown>;

  const secs =
    params.expiryTimestamp > 10_000_000_000
      ? Math.floor(params.expiryTimestamp / 1000)
      : Math.floor(params.expiryTimestamp || Date.now() / 1000 + 3500);
  const iso = new Date(secs * 1000).toISOString().replace(/\.(\d{3})Z$/, '.$1000Z');

  token.access_token = params.accessToken || '';
  token.token_type = 'Bearer';
  token.refresh_token = params.refreshToken;
  token.expiry = iso;
  token.expires_in = 3599;
  root.id_token_email = params.email;
  if (params.idToken) {
    root.id_token = params.idToken;
  } else {
    delete root.id_token;
  }

  let json = JSON.stringify(root);
  if (
    params.forMacKeychain &&
    root.id_token !== undefined &&
    Buffer.from(json, 'utf8').toString('base64').length > 3600
  ) {
    delete root.id_token;
    json = JSON.stringify(root);
  }
  if (params.forWinCredMan && Buffer.byteLength(json) > 2560) {
    if (root.id_token !== undefined) {
      delete root.id_token;
      json = JSON.stringify(root);
    }
    if (Buffer.byteLength(json) > 2560) {
      throw new Error('credential-too-large');
    }
  }
  return encoded ? 'go-keyring-base64:' + Buffer.from(json, 'utf8').toString('base64') : json;
}

export function installAccountSwitchIpc(source: string): string {
  return source.replace(ACCOUNT_SWITCH_BLOCK, '') + buildMainProcessAccountIpcSnippet();
}

export function buildMainProcessAccountIpcSnippet(): string {
  return String.raw`
/* gravmate:account-switch:start */
;(function __gravmateAccountManagerIpc__() {
  if (globalThis.${ACCOUNT_SWITCH_MARKER}) return;
  globalThis.${ACCOUNT_SWITCH_MARKER} = true;

  try {
    const electronMod = require('electron');
    const ipcMain = electronMod && electronMod.ipcMain;
    if (!ipcMain || typeof ipcMain.handle !== 'function') return;

    const app = electronMod.app;
    const shell = electronMod.shell;
    const safeStorage = electronMod.safeStorage;
    const netMod = electronMod.net;
    const dialogMod = electronMod.dialog;
    const BrowserWindowMod = electronMod.BrowserWindow;

    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const http = require('node:http');
    const crypto = require('node:crypto');
    const childProcess = require('node:child_process');

    let resolvedOAuthClients = null;
    const OAUTH_SCOPES = [
      'https://www.googleapis.com/auth/cloud-platform',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://www.googleapis.com/auth/cclog',
      'https://www.googleapis.com/auth/experimentsandconfigs',
      'openid',
    ].join(' ');
    const OAUTH_UNIFIED_SCOPES = [
      'https://www.googleapis.com/auth/flexible-api',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
      'openid',
    ].join(' ');
    const TOKEN_URL = 'https://oauth2.googleapis.com/token';
    const USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
    const QUOTA_ENDPOINTS = [
      'https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary',
      'https://daily-cloudcode-pa.sandbox.googleapis.com/v1internal:retrieveUserQuotaSummary',
    ];
    const FETCH_MODELS_ENDPOINTS = [
      'https://daily-cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels',
      'https://daily-cloudcode-pa.sandbox.googleapis.com/v1internal:fetchAvailableModels',
    ];
    const LOAD_ASSIST_ENDPOINTS = [
      'https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist',
      'https://daily-cloudcode-pa.sandbox.googleapis.com/v1internal:loadCodeAssist',
      'https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist',
    ];

    function buildUpstreamUserAgent() {
      let ver = '2.38.0';
      try {
        if (app && typeof app.getVersion === 'function') {
          const raw = String(app.getVersion() || '').trim();
          const m = raw.match(/\d+\.\d+\.\d+/);
          if (m) ver = m[0];
        }
      } catch (_) {}
      const osType =
        process.platform === 'darwin'
          ? 'darwin'
          : process.platform === 'win32'
            ? 'windows'
            : 'linux';
      const archType = process.arch === 'x64' ? 'amd64' : process.arch || 'amd64';
      return 'antigravity/hub/' + ver + ' (aidev_client; os_type=' + osType + '; arch=' + archType + ')';
    }

    function getGravMateHome() {
      return process.env.GRAVMATE_HOME_DIR || path.join(os.homedir(), '.gravmate');
    }
    function getVaultDir() {
      return path.join(getGravMateHome(), 'accounts');
    }
    function getCredsDir() {
      return path.join(getVaultDir(), 'credentials');
    }
    function getIndexPath() {
      return path.join(getVaultDir(), 'index.json');
    }

    function trusted(event) {
      if (!event || !event.senderFrame || event.senderFrame !== event.sender.mainFrame) return false;
      try {
        const url = new URL(event.senderFrame.url);
        return (
          (url.protocol === 'https:' || url.protocol === 'http:') &&
          (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]')
        );
      } catch (_) {
        return false;
      }
    }

    async function httpFetch(url, init) {
      const fn = netMod && typeof netMod.fetch === 'function' ? netMod.fetch.bind(netMod) : globalThis.fetch;
      return fn(url, init);
    }

    function atomicWriteFile(filePath, data, mode) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
      const tmp = filePath + '.' + crypto.randomUUID() + '.tmp';
      try {
        fs.writeFileSync(tmp, data, { mode: mode || 0o600, flag: 'wx' });
        fs.renameSync(tmp, filePath);
      } finally {
        try { fs.rmSync(tmp, { force: true }); } catch (_) {}
      }
    }

    function readIndex() {
      try {
        const raw = fs.readFileSync(getIndexPath(), 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.accounts)) {
          return {
            version: 1,
            currentAccountId: typeof parsed.currentAccountId === 'string' ? parsed.currentAccountId : null,
            accounts: parsed.accounts,
          };
        }
      } catch (_) {}
      return { version: 1, currentAccountId: null, accounts: [] };
    }

    function writeIndex(index) {
      atomicWriteFile(getIndexPath(), JSON.stringify(index, null, 2) + '\n', 0o600);
    }

    function saveSecret(accountId, secret) {
      const plain = JSON.stringify(secret);
      let stored;
      try {
        if (safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable()) {
          const enc = safeStorage.encryptString(plain);
          stored = 'GMENC1:' + enc.toString('base64');
        }
      } catch (_) {}
      if (!stored) {
        stored = 'GMRAW1:' + Buffer.from(plain, 'utf8').toString('base64');
      }
      atomicWriteFile(path.join(getCredsDir(), accountId + '.enc'), stored, 0o600);
    }

    function loadSecret(accountId) {
      try {
        const raw = fs.readFileSync(path.join(getCredsDir(), accountId + '.enc'), 'utf8').trim();
        let plain = '';
        if (raw.startsWith('GMENC1:')) {
          const buf = Buffer.from(raw.slice(7), 'base64');
          plain = safeStorage.decryptString(buf);
        } else if (raw.startsWith('GMRAW1:')) {
          plain = Buffer.from(raw.slice(7), 'base64').toString('utf8');
        } else {
          plain = raw;
        }
        const parsed = JSON.parse(plain);
        if (parsed && typeof parsed.refreshToken === 'string' && parsed.refreshToken) {
          return parsed;
        }
      } catch (_) {}
      return null;
    }

    function deleteSecret(accountId) {
      try {
        fs.rmSync(path.join(getCredsDir(), accountId + '.enc'), { force: true });
      } catch (_) {}
    }

    function shortenPlan(raw) {
      const s = String(raw || '').trim();
      if (!s) return '';
      if (/ultra/i.test(s)) return 'Ultra';
      if (/pro/i.test(s)) return 'Pro';
      if (/plus/i.test(s)) return 'Plus';
      if (/enterprise/i.test(s)) return 'Enterprise';
      if (/business/i.test(s)) return 'Business';
      if (/free|standard|starter/i.test(s)) return '';
      return s;
    }

    function parseCredentialBlob(raw) {
      const trimmed = String(raw || '').trim();
      if (!trimmed) return null;
      let jsonText = trimmed;
      if (trimmed.startsWith('go-keyring-base64:')) {
        try {
          jsonText = Buffer.from(trimmed.slice('go-keyring-base64:'.length).trim(), 'base64').toString('utf8');
        } catch (_) {
          return null;
        }
      }
      try {
        const obj = JSON.parse(jsonText);
        const tok = obj && typeof obj.token === 'object' && obj.token ? obj.token : obj;
        const refreshToken = typeof tok.refresh_token === 'string' ? tok.refresh_token.trim() : '';
        const accessToken = typeof tok.access_token === 'string' ? tok.access_token.trim() : '';
        if (!refreshToken) return null;
        let expiryTimestamp = 0;
        if (typeof tok.expiry === 'string') {
          const ms = Date.parse(tok.expiry);
          if (Number.isFinite(ms)) expiryTimestamp = Math.floor(ms / 1000);
        } else if (typeof tok.expiry_date === 'number' && Number.isFinite(tok.expiry_date)) {
          expiryTimestamp = tok.expiry_date > 10000000000 ? Math.floor(tok.expiry_date / 1000) : Math.floor(tok.expiry_date);
        }
        const email =
          (typeof obj.id_token_email === 'string' && obj.id_token_email.trim()) ||
          (typeof obj.email === 'string' && obj.email.trim()) ||
          '';
        const idToken = typeof obj.id_token === 'string' && obj.id_token.trim() ? obj.id_token.trim() : undefined;
        return { accessToken, refreshToken, expiryTimestamp, email, idToken };
      } catch (_) {
        return null;
      }
    }

    function buildKeyringPayload(secret, email, forMacKeychain) {
      const secs =
        secret.expiryTimestamp > 10000000000
          ? Math.floor(secret.expiryTimestamp / 1000)
          : Math.floor(secret.expiryTimestamp || Date.now() / 1000 + 3500);
      const iso = new Date(secs * 1000).toISOString().replace(/\.(\d{3})Z$/, '.$1000Z');
      const base = {
        token: {
          access_token: secret.accessToken || '',
          token_type: 'Bearer',
          refresh_token: secret.refreshToken,
          expiry: iso,
          expires_in: 3599,
        },
        auth_method: 'consumer',
        id_token_email: email,
      };
      if (secret.idToken) {
        const withId = JSON.stringify(Object.assign({}, base, { id_token: secret.idToken }));
        if (!forMacKeychain || Buffer.from(withId, 'utf8').toString('base64').length <= 3600) {
          return withId;
        }
      }
      return JSON.stringify(base);
    }

    function patchUnifiedCredential(raw, secret, email, opts) {
      const trimmed = String(raw || '').trim();
      if (!trimmed) return null;
      const encoded = trimmed.startsWith('go-keyring-base64:');
      let jsonText = trimmed;
      if (encoded) {
        try {
          jsonText = Buffer.from(trimmed.slice('go-keyring-base64:'.length).trim(), 'base64').toString('utf8');
        } catch (_) {
          return null;
        }
      }
      let root;
      try {
        root = JSON.parse(jsonText);
      } catch (_) {
        return null;
      }
      if (!root || typeof root !== 'object' || Array.isArray(root)) return null;
      const token = root.token;
      if (!token || typeof token !== 'object' || Array.isArray(token)) return null;

      const secs =
        secret.expiryTimestamp > 10000000000
          ? Math.floor(secret.expiryTimestamp / 1000)
          : Math.floor(secret.expiryTimestamp || Date.now() / 1000 + 3500);
      const iso = new Date(secs * 1000).toISOString().replace(/\.(\d{3})Z$/, '.$1000Z');

      token.access_token = secret.accessToken || '';
      token.token_type = 'Bearer';
      token.refresh_token = secret.refreshToken;
      token.expiry = iso;
      token.expires_in = 3599;
      root.id_token_email = email;
      if (secret.idToken) {
        root.id_token = secret.idToken;
      } else {
        delete root.id_token;
      }

      let json = JSON.stringify(root);
      if (
        opts && opts.forMacKeychain &&
        root.id_token !== undefined &&
        Buffer.from(json, 'utf8').toString('base64').length > 3600
      ) {
        delete root.id_token;
        json = JSON.stringify(root);
      }
      if (opts && opts.forWinCredMan && Buffer.byteLength(json) > 2560) {
        if (root.id_token !== undefined) {
          delete root.id_token;
          json = JSON.stringify(root);
          switchLog('credential-compact');
        }
        if (Buffer.byteLength(json) > 2560) throw new Error('credential-too-large');
      }
      return encoded ? 'go-keyring-base64:' + Buffer.from(json, 'utf8').toString('base64') : json;
    }

    function hasUnifiedSessionMarkers() {
      try {
        if (fs.existsSync(path.join(os.homedir(), '.gemini', 'antigravity-unified-session'))) {
          return true;
        }
      } catch (_) {}
      try {
        if (app && typeof app.getPath === 'function') {
          const userData = app.getPath('userData');
          const candidates = [
            path.join(userData, 'credential-user-scope'),
            path.join(path.dirname(userData), 'Antigravity', 'credential-user-scope'),
          ];
          for (const p of candidates) {
            if (fs.existsSync(p)) return true;
          }
        }
      } catch (_) {}
      try {
        if (process.platform === 'darwin') {
          if (fs.existsSync(path.join(os.homedir(), 'Library', 'Application Support', 'Antigravity', 'credential-user-scope'))) {
            return true;
          }
        } else if (process.platform === 'win32' && process.env.APPDATA) {
          if (fs.existsSync(path.join(process.env.APPDATA, 'Antigravity', 'credential-user-scope'))) {
            return true;
          }
        }
      } catch (_) {}
      return false;
    }

    function readRawSystemKeyring(accountName) {
      try {
        if (process.platform === 'darwin') {
          const out = childProcess.execFileSync(
            '/usr/bin/security',
            ['find-generic-password', '-s', 'gemini', '-a', accountName, '-w'],
            { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] },
          );
          return String(out || '').trim() || null;
        }
        if (process.platform === 'linux') {
          const out = childProcess.execFileSync(
            'secret-tool',
            ['lookup', 'service', 'gemini', 'username', accountName],
            { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] },
          );
          return String(out || '').trim() || null;
        }
        if (process.platform === 'win32') {
          const targetName = 'gemini:' + accountName;
          const ps = [
            'Add-Type -TypeDefinition @"',
            'using System; using System.Runtime.InteropServices; using System.Text;',
            'public class GmCred {',
            '  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]',
            '  public struct CREDENTIAL { public uint Flags; public uint Type; public string TargetName; public string Comment; public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten; public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist; public uint AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }',
            '  [DllImport("advapi32.dll", SetLastError=true, CharSet=CharSet.Unicode)]',
            '  public static extern bool CredRead(string target, uint type, uint flags, out IntPtr credPtr);',
            '  [DllImport("advapi32.dll")] public static extern void CredFree(IntPtr credPtr);',
            '  public static string Read(string target) {',
            '    IntPtr p; if (!CredRead(target, 1, 0, out p)) return "";',
            '    try { var c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL)); byte[] b = new byte[c.CredentialBlobSize]; Marshal.Copy(c.CredentialBlob, b, 0, b.Length); return Encoding.UTF8.GetString(b); } finally { CredFree(p); }',
            '  }',
            '}',
            '"@',
            '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
            '[GmCred]::Read("' + targetName + '")',
          ].join('\n');
          const out = childProcess.execFileSync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
            { encoding: 'utf8', timeout: 6000, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
          );
          return String(out || '').trim() || null;
        }
      } catch (_) {}
      return null;
    }

    function writeRawSystemKeyring(accountName, rawValue) {
      if (process.platform === 'darwin') {
        const cleaned = String(rawValue || '').replace(/[\r\n]/g, '');
        const encodedArg = /[\s"'\\]/.test(cleaned)
          ? '"' + cleaned.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
          : cleaned;
        const cmdLine = 'add-generic-password -U -s gemini -a ' + accountName + ' -w ' + encodedArg + '\n';
        const res = childProcess.spawnSync('/usr/bin/security', ['-i'], {
          input: cmdLine,
          encoding: 'utf8',
          timeout: 5000,
        });
        if (res.status !== 0) {
          throw new Error('credential-write');
        }
        return;
      }

      if (process.platform === 'win32') {
        const targetName = 'gemini:' + accountName;
        const b64 = Buffer.from(String(rawValue || ''), 'utf8').toString('base64');
        const ps = [
          'Add-Type -TypeDefinition @"',
          'using System; using System.Runtime.InteropServices;',
          'public class GmCredW {',
          '  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]',
          '  public struct CREDENTIAL { public uint Flags; public uint Type; public string TargetName; public string Comment; public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten; public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist; public uint AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }',
          '  [DllImport("advapi32.dll", SetLastError=true, CharSet=CharSet.Unicode)] public static extern bool CredWrite(ref CREDENTIAL cred, uint flags);',
          '  public static void Write(string target, string user, string b64) {',
          '    byte[] bytes = Convert.FromBase64String(b64);',
          '    IntPtr p = Marshal.AllocHGlobal(bytes.Length);',
          '    try {',
          '      Marshal.Copy(bytes, 0, p, bytes.Length);',
          '      var c = new CREDENTIAL { Type = 1, TargetName = target, UserName = user, CredentialBlobSize = (uint)bytes.Length, CredentialBlob = p, Persist = 2 };',
          '      if (!CredWrite(ref c, 0)) throw new Exception("CredWrite failed: " + Marshal.GetLastWin32Error());',
          '    } finally { Marshal.FreeHGlobal(p); }',
          '  }',
          '}',
          '"@',
          '[GmCredW]::Write("' + targetName + '", "' + accountName + '", [Console]::In.ReadToEnd().Trim())',
          'Write-Output "written"',
        ].join('\n');
        // Send only the static script on the command line. Keep account data on stdin.
        const script = "$ErrorActionPreference = 'Stop'\n" + ps;
        const res = childProcess.spawnSync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
          { input: b64, encoding: 'utf8', timeout: 8000, windowsHide: true },
        );
        if (res.status !== 0 || res.stdout?.trim() !== 'written') {
          const code = /CredWrite failed: (\d{1,10})/.exec(res.stderr || '')?.[1];
          throw new Error('credential-write' + (code ? '-win32-' + code : res.error?.code === 'ETIMEDOUT' ? '-timeout' : ''));
        }
        return;
      }

      if (process.platform === 'linux') {
        const label = "Password for '" + accountName + "' on 'gemini'";
        const r1 = childProcess.spawnSync(
          'secret-tool',
          ['store', '--collection=/org/freedesktop/secrets/collection/login', '--label=' + label, 'service', 'gemini', 'username', accountName],
          { input: String(rawValue || ''), encoding: 'utf8', timeout: 6000 },
        );
        const r2 = childProcess.spawnSync(
          'secret-tool',
          ['store', '--label=gemini', 'service', 'gemini', 'username', accountName],
          { input: String(rawValue || ''), encoding: 'utf8', timeout: 6000 },
        );
        if (r1.status !== 0 && r2.status !== 0) {
          throw new Error('Linux secret-tool write failed: ' + (r1.stderr || r2.stderr || 'unknown'));
        }
      }
    }

    function readSystemKeyring() {
      const preferUnified = isUnifiedVersion || hasUnifiedSessionMarkers();
      const order = preferUnified ? ['antigravity-unified', 'antigravity'] : ['antigravity', 'antigravity-unified'];
      for (const accountName of order) {
        const raw = readRawSystemKeyring(accountName);
        if (!raw) continue;
        const parsed = parseCredentialBlob(raw);
        if (parsed) {
          parsed.fromUnified = accountName === 'antigravity-unified';
          return parsed;
        }
      }
      return null;
    }

    function readFallbackFileCredentials() {
      const geminiDir = path.join(os.homedir(), '.gemini');
      const candidates = [
        path.join(geminiDir, 'antigravity', 'antigravity-oauth-token'),
        path.join(geminiDir, 'jetski-standalone-oauth-token'),
        path.join(geminiDir, 'oauth_creds.json'),
      ];
      for (const p of candidates) {
        try {
          if (!fs.existsSync(p)) continue;
          const parsed = parseCredentialBlob(fs.readFileSync(p, 'utf8'));
          if (parsed) return parsed;
        } catch (_) {}
      }
      return null;
    }

    function syncUnifiedKeyring(secret, email) {
      const unifiedRequired = isUnifiedVersion && hasUnifiedSessionMarkers();
      const oldRaw = readRawSystemKeyring('antigravity-unified');
      if (!oldRaw) {
        if (unifiedRequired) throw new Error('credential-unified-missing');
        return false;
      }
      const updatedRaw = patchUnifiedCredential(oldRaw, secret, email, {
        forMacKeychain: process.platform === 'darwin',
        forWinCredMan: process.platform === 'win32',
      });
      if (!updatedRaw) {
        if (unifiedRequired) throw new Error('credential-unified-format');
        return false;
      }
      writeRawSystemKeyring('antigravity-unified', updatedRaw);
      const checkRaw = readRawSystemKeyring('antigravity-unified');
      const check = checkRaw ? parseCredentialBlob(checkRaw) : null;
      if (!check) throw new Error('credential-readback');
      if (check.refreshToken !== secret.refreshToken) throw new Error('credential-mismatch');
      switchLog('unified-keyring-verified');
      return true;
    }

    function writeSystemKeyring(secret, email) {
      if (process.platform === 'darwin') {
        const json = buildKeyringPayload(secret, email, true);
        const value = 'go-keyring-base64:' + Buffer.from(json, 'utf8').toString('base64');
        // Update in place. Never delete the existing item before a successful write.
        writeRawSystemKeyring('antigravity', value);
        const checkRaw = readRawSystemKeyring('antigravity');
        const check = checkRaw ? parseCredentialBlob(checkRaw) : null;
        if (!check) throw new Error('credential-readback');
        if (check.refreshToken !== secret.refreshToken) throw new Error('credential-mismatch');
        return;
      }

      if (process.platform === 'win32') {
        let json = buildKeyringPayload(secret, email, false);
        // CRED_MAX_CREDENTIAL_BLOB_SIZE is measured in bytes, before transport encoding.
        if (Buffer.byteLength(json) > 2560 && secret.idToken) {
          json = buildKeyringPayload({ ...secret, idToken: undefined }, email, false);
          switchLog('credential-compact');
        }
        if (Buffer.byteLength(json) > 2560) throw new Error('credential-too-large');
        writeRawSystemKeyring('antigravity', json);
        const checkRaw = readRawSystemKeyring('antigravity');
        const check = checkRaw ? parseCredentialBlob(checkRaw) : null;
        if (!check) throw new Error('credential-readback');
        if (check.refreshToken !== secret.refreshToken) throw new Error('credential-mismatch');
        return;
      }

      if (process.platform === 'linux') {
        const json = buildKeyringPayload(secret, email, false);
        writeRawSystemKeyring('antigravity', json);
      }
    }

    function writeFallbackFiles(secret, email) {
      const geminiDir = path.join(os.homedir(), '.gemini');
      fs.mkdirSync(geminiDir, { recursive: true, mode: 0o700 });
      const pretty = JSON.stringify(JSON.parse(buildKeyringPayload(secret, email, false)), null, 2);

      // 1. Standalone fallback
      const standalonePath = path.join(geminiDir, 'jetski-standalone-oauth-token');
      atomicWriteFile(standalonePath, pretty, 0o600);

      // 2. Antigravity 2.0 Hub fallback
      const hubDir = path.join(geminiDir, 'antigravity');
      if (fs.existsSync(hubDir)) {
        atomicWriteFile(path.join(hubDir, 'antigravity-oauth-token'), pretty, 0o600);
      }

      // 3. Gemini CLI / ecosystem sync
      const expiryMs =
        secret.expiryTimestamp > 10000000000
          ? secret.expiryTimestamp
          : (secret.expiryTimestamp || Math.floor(Date.now() / 1000) + 3500) * 1000;
      const oauthCreds = {
        access_token: secret.accessToken || '',
        refresh_token: secret.refreshToken,
        token_type: 'Bearer',
        expiry_date: expiryMs,
        scope: 'https://www.googleapis.com/auth/userinfo.email openid https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/userinfo.profile',
      };
      if (secret.idToken) oauthCreds.id_token = secret.idToken;
      atomicWriteFile(path.join(geminiDir, 'oauth_creds.json'), JSON.stringify(oauthCreds, null, 2), 0o600);
      atomicWriteFile(
        path.join(geminiDir, 'google_accounts.json'),
        JSON.stringify({ active: email, old: [] }, null, 2),
        0o600,
      );
    }

    function syncOnboardingStorage(email, isGcpTos) {
      try {
        if (!app || typeof app.getPath !== 'function') return;
        const userData = app.getPath('userData');
        const candidates = [
          path.join(userData, 'app_storage.json'),
          path.join(path.dirname(userData), 'Antigravity', 'app_storage.json'),
        ];
        const tosStr = isGcpTos ? 'true' : 'false';
        for (const p of candidates) {
          if (!fs.existsSync(p)) continue;
          try {
            const data = JSON.parse(fs.readFileSync(p, 'utf8'));
            if (!data || typeof data !== 'object') continue;
            data['agy.onboarding.lastLoginUsername'] = email;
            data['agy.onboarding.lastLoginIsGcpTos'] = tosStr;
            data['jetski.onboarding.lastLoginUsername'] = email;
            data['jetski.onboarding.lastLoginIsGcpTos'] = tosStr;
            data['ide-install-wizard-shown'] = 'true';
            atomicWriteFile(p, JSON.stringify(data, null, 2), 0o600);
          } catch (_) {}
        }
      } catch (_) {}
    }

    function applyCredentials(secret, email, isGcpTos) {
      const unifiedSynced = syncUnifiedKeyring(secret, email);
      syncOnboardingStorage(email, Boolean(isGcpTos));
      let keyringErr = null;
      try {
        writeSystemKeyring(secret, email);
        switchLog('keyring-verified');
      } catch (err) {
        if (verifiedSwitch && !unifiedSynced) throw err;
        switchLog('keyring-warning');
        keyringErr = err;
      }
      writeFallbackFiles(secret, email);
      if (keyringErr) {
        // Fallback files are written and readable by language_server; warn only
        try { console.warn('[gravmate:accounts] keyring write warning:', String(keyringErr)); } catch (_) {}
      }
    }

    function listDescendantLanguageServerPids() {
      const rootPid = process.pid;
      const childrenByParent = new Map();
      const cmdByPid = new Map();

      try {
        if (process.platform === 'win32') {
          const out = childProcess.execFileSync(
            'powershell.exe',
            [
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name -ErrorAction Stop | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$($_.Name)" }',
            ],
            { encoding: 'utf8', timeout: 6000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
          );
          for (const line of out.split(/\r?\n/)) {
            const parts = line.split('|');
            if (parts.length < 3) continue;
            const pid = Number(parts[0]);
            const ppid = Number(parts[1]);
            if (!Number.isFinite(pid) || !Number.isFinite(ppid)) continue;
            if (!childrenByParent.has(ppid)) childrenByParent.set(ppid, []);
            childrenByParent.get(ppid).push(pid);
            cmdByPid.set(pid, (parts[2] + ' ' + parts.slice(3).join('|')).toLowerCase());
          }
        } else {
          const out = childProcess.execFileSync(
            'ps',
            ['-eo', 'pid=,ppid=,args='],
            { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] },
          );
          for (const line of out.split(/\r?\n/)) {
            const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
            if (!m) continue;
            const pid = Number(m[1]);
            const ppid = Number(m[2]);
            if (!childrenByParent.has(ppid)) childrenByParent.set(ppid, []);
            childrenByParent.get(ppid).push(pid);
            cmdByPid.set(pid, m[3].toLowerCase());
          }
        }
      } catch (_) {
        return [];
      }

      const visited = new Set([rootPid]);
      const queue = [rootPid];
      const matches = [];
      while (queue.length > 0) {
        const cur = queue.shift();
        const kids = childrenByParent.get(cur) || [];
        for (const kid of kids) {
          if (visited.has(kid)) continue;
          visited.add(kid);
          queue.push(kid);
          const cmd = cmdByPid.get(kid) || '';
          if (cmd.includes('language_server')) {
            matches.push(kid);
          }
        }
      }
      return matches;
    }

    function killPid(pid) {
      try {
        if (process.platform === 'win32') {
          return childProcess.spawnSync('taskkill', ['/F', '/PID', String(pid)], { timeout: 4000, windowsHide: true }).status === 0;
        } else {
          process.kill(pid, 'SIGKILL');
          return true;
        }
      } catch (_) {}
    }

    async function waitForLanguageServerRespawn(killedPids, timeoutMs) {
      const killedSet = new Set(killedPids);
      const deadline = Date.now() + (timeoutMs || 15000);
      while (Date.now() < deadline) {
        const current = listDescendantLanguageServerPids();
        if (current.some((pid) => !killedSet.has(pid))) {
          return true;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      return false;
    }

    function getOAuthClientsCachePath() {
      return path.join(getVaultDir(), 'oauth-clients.json');
    }

    function mergeOAuthClientSource(target, raw) {
      if (!raw || typeof raw !== 'object') return;
      for (const key of ['antigravity_enterprise', 'antigravity_gcp']) {
        const src = raw[key];
        if (!src || typeof src !== 'object') continue;
        if (typeof src.clientId === 'string' && src.clientId.trim()) {
          target[key].clientId = src.clientId.trim();
        }
        if (typeof src.clientSecret === 'string' && src.clientSecret.trim()) {
          target[key].clientSecret = src.clientSecret.trim();
        }
      }
    }

    function discoverOAuthClientsFromApp(target) {
      const resourcesPath = typeof process.resourcesPath === 'string' ? process.resourcesPath : '';
      if (!resourcesPath) return;

      if (!target.antigravity_enterprise.clientId || !target.antigravity_gcp.clientId) {
        const asarPath = path.join(resourcesPath, 'app.asar');
        try {
          // Electron's patched fs treats the ASAR itself as a directory.
          const originalFs = require('original-fs');
          if (originalFs.existsSync(asarPath)) {
            const asarText = originalFs.readFileSync(asarPath).toString('latin1');
            const idBlockRe = /clientId:\s*["']([0-9]{10,15}-[a-z0-9]{20,40}\.apps\.googleusercontent\.com)["'][\s\S]{0,160}(?:scopes|scopeSets):/g;
            let enterpriseId = '';
            let gcpId = '';
            for (const m of asarText.matchAll(idBlockRe)) {
              const tail = asarText.slice(m.index, m.index + 240);
              if (tail.includes('aicode')) {
                enterpriseId = m[1];
              } else if (m[1] !== enterpriseId) {
                gcpId = m[1];
              }
            }
            if (!target.antigravity_enterprise.clientId && enterpriseId) {
              target.antigravity_enterprise.clientId = enterpriseId;
            }
            if (!target.antigravity_gcp.clientId && gcpId) {
              target.antigravity_gcp.clientId = gcpId;
            }
          }
        } catch (_) {}
      }

      if (!target.antigravity_enterprise.clientSecret || !target.antigravity_gcp.clientSecret) {
        const binDir = path.join(resourcesPath, 'bin');
        const candidates = [];
        try {
          const primaryName = process.platform === 'win32' ? 'language_server.exe' : 'language_server';
          const primaryPath = path.join(binDir, primaryName);
          if (fs.existsSync(primaryPath)) {
            candidates.push(primaryPath);
          } else if (fs.existsSync(binDir)) {
            for (const name of fs.readdirSync(binDir)) {
              if (name.startsWith('language_server')) {
                candidates.push(path.join(binDir, name));
              }
            }
          }
          for (const binPath of candidates) {
            const lsText = fs.readFileSync(binPath).toString('latin1');
            const foundSecrets = Array.from(
              new Set(Array.from(lsText.matchAll(/GOCSPX-[A-Za-z0-9_-]{28}/g)).map((m) => m[0])),
            );
            if (foundSecrets.length > 0) {
              if (!target.antigravity_enterprise.clientSecret) {
                target.antigravity_enterprise.candidateSecrets = foundSecrets;
              }
              if (!target.antigravity_gcp.clientSecret) {
                target.antigravity_gcp.candidateSecrets = foundSecrets;
              }
              break;
            }
          }
        } catch (_) {}
      }
    }

    function loadOAuthClients() {
      if (resolvedOAuthClients) return resolvedOAuthClients;
      const clients = {
        antigravity_enterprise: { clientId: '', clientSecret: '', candidateSecrets: [], isGcpTos: false },
        antigravity_gcp: { clientId: '', clientSecret: '', candidateSecrets: [], isGcpTos: true },
      };
      if (process.env.GRAVMATE_OAUTH_CLIENTS_JSON) {
        try {
          mergeOAuthClientSource(clients, JSON.parse(process.env.GRAVMATE_OAUTH_CLIENTS_JSON));
        } catch (_) {}
      }
      try {
        const cachePath = getOAuthClientsCachePath();
        if (fs.existsSync(cachePath)) {
          mergeOAuthClientSource(clients, JSON.parse(fs.readFileSync(cachePath, 'utf8')));
        }
      } catch (_) {}
      if (
        !clients.antigravity_enterprise.clientId ||
        !clients.antigravity_enterprise.clientSecret ||
        !clients.antigravity_gcp.clientId ||
        !clients.antigravity_gcp.clientSecret
      ) {
        discoverOAuthClientsFromApp(clients);
      }
      resolvedOAuthClients = clients;
      return clients;
    }

    function saveVerifiedOAuthClient(clientKey, clientId, clientSecret, isGcpTos) {
      try {
        const clients = loadOAuthClients();
        if (clients[clientKey]) {
          clients[clientKey].clientId = clientId;
          clients[clientKey].clientSecret = clientSecret;
          clients[clientKey].candidateSecrets = [clientSecret];
        }
        const cachePath = getOAuthClientsCachePath();
        let existing = {};
        if (fs.existsSync(cachePath)) {
          try {
            existing = JSON.parse(fs.readFileSync(cachePath, 'utf8')) || {};
          } catch (_) {
            existing = {};
          }
        }
        existing[clientKey] = { clientId, clientSecret, isGcpTos: Boolean(isGcpTos) };
        fs.mkdirSync(path.dirname(cachePath), { recursive: true });
        fs.writeFileSync(cachePath, JSON.stringify(existing, null, 2) + '\n', { mode: 0o600 });
      } catch (_) {}
    }

    function getClientConfig(clientKey) {
      const clients = loadOAuthClients();
      const key = String(clientKey || '').toLowerCase();
      if (key === 'antigravity_gcp' || key.includes('gcp') || key.includes('vertex')) {
        return { key: 'antigravity_gcp', cfg: clients.antigravity_gcp };
      }
      return { key: 'antigravity_enterprise', cfg: clients.antigravity_enterprise };
    }

    async function exchangeOAuthToken(entry, extraParams) {
      if (!entry || !entry.cfg || !entry.cfg.clientId) {
        return {
          ok: false,
          configurationMissing: true,
          error: 'OAuth client configuration unavailable (not found in Antigravity app or ~/.gravmate/accounts/oauth-clients.json)',
        };
      }
      const secretList = entry.cfg.clientSecret
        ? [entry.cfg.clientSecret]
        : Array.isArray(entry.cfg.candidateSecrets)
          ? entry.cfg.candidateSecrets
          : [];
      if (secretList.length === 0) {
        return {
          ok: false,
          configurationMissing: true,
          error: 'OAuth client secret unavailable (not found in Antigravity app or ~/.gravmate/accounts/oauth-clients.json)',
        };
      }
      let lastErr = 'OAuth token request failed';
      for (const secret of secretList) {
        const params = Object.assign(
          {
            client_id: entry.cfg.clientId,
            client_secret: secret,
          },
          extraParams,
        );
        const res = await httpFetch(TOKEN_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(params).toString(),
        });
        const text = await res.text();
        if (res.ok) {
          if (entry.cfg.clientSecret !== secret) {
            saveVerifiedOAuthClient(entry.key, entry.cfg.clientId, secret, entry.cfg.isGcpTos);
          }
          return { ok: true, data: JSON.parse(text) };
        }
        lastErr = 'HTTP ' + res.status + ': ' + text.slice(0, 240);
        const isInvalidClient = res.status === 401 || text.includes('invalid_client');
        if (!isInvalidClient) {
          break;
        }
      }
      return { ok: false, error: lastErr };
    }

    async function refreshAccessToken(refreshToken, preferredClientKey) {
      const preferred = getClientConfig(preferredClientKey);
      const alternative = getClientConfig(preferred.key === 'antigravity_gcp' ? 'antigravity_enterprise' : 'antigravity_gcp');

      let refreshError;
      let configurationError;
      for (const entry of [preferred, alternative]) {
        const result = await exchangeOAuthToken(entry, {
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        });
        if (result.ok) {
          const data = result.data;
          const expiresIn = Number(data.expires_in) || 3599;
          return {
            accessToken: String(data.access_token || ''),
            refreshToken: String(data.refresh_token || refreshToken),
            expiryTimestamp: Math.floor(Date.now() / 1000) + expiresIn,
            idToken: typeof data.id_token === 'string' ? data.id_token : undefined,
            oauthClientKey: entry.key,
            isGcpTos: entry.cfg.isGcpTos,
          };
        }
        if (result.configurationMissing) {
          configurationError ??= result.error;
        } else {
          refreshError ??= result.error;
        }
      }
      throw new Error(refreshError || configurationError || 'Token refresh failed');
    }

    async function ensureFreshSecret(accountId, secret) {
      const now = Math.floor(Date.now() / 1000);
      if (secret.accessToken && secret.expiryTimestamp && secret.expiryTimestamp > now + 900) {
        return secret;
      }
      const refreshed = await refreshAccessToken(secret.refreshToken, secret.oauthClientKey);
      const merged = Object.assign({}, secret, refreshed, {
        idToken: refreshed.idToken || secret.idToken,
      });
      if (accountId) saveSecret(accountId, merged);
      return merged;
    }

    async function fetchUserInfo(accessToken) {
      const res = await httpFetch(USERINFO_URL, {
        headers: { Authorization: 'Bearer ' + accessToken },
      });
      if (!res.ok) throw new Error('Failed to fetch userinfo: HTTP ' + res.status);
      const data = await res.json();
      const email = typeof data.email === 'string' ? data.email.trim() : '';
      const name =
        (typeof data.name === 'string' && data.name.trim()) ||
        [data.given_name, data.family_name].filter(Boolean).join(' ').trim() ||
        email.split('@')[0] ||
        '';
      const avatarUrl = typeof data.picture === 'string' ? data.picture.trim() : '';
      return { email, name, avatarUrl };
    }

    function classifyGroupId(name, buckets) {
      const s = String(name || '');
      if (/^all\s+models$/i.test(s.trim())) return 'other';
      if (/argon/i.test(s)) return 'argon';
      if (/claude|gpt|\b3p\b/i.test(s)) return 'claude-gpt';
      if (/gemini/i.test(s)) return 'gemini';
      if (Array.isArray(buckets)) {
        const joined = buckets.map((b) => String((b && b.bucketId) || '')).join(' ');
        if (/argon/i.test(joined)) return 'argon';
        if (/claude|gpt|\b3p\b/i.test(joined)) return 'claude-gpt';
        if (/gemini/i.test(joined)) return 'gemini';
      }
      return 'other';
    }

    function normalizeQuotaSummary(rawGroups) {
      if (!Array.isArray(rawGroups)) return [];
      const out = [];
      for (const g of rawGroups) {
        if (!g || typeof g !== 'object') continue;
        const displayName = typeof g.displayName === 'string' ? g.displayName : '';
        const buckets = Array.isArray(g.buckets) ? g.buckets : [];
        const id = classifyGroupId(displayName, buckets);
        let fiveHour = null;
        let weekly = null;
        for (const b of buckets) {
          if (!b || b.disabled === true) continue;
          let frac =
            b.remaining && typeof b.remaining.value === 'number'
              ? b.remaining.value
              : typeof b.remainingFraction === 'number'
                ? b.remainingFraction
                : null;
          const resetStr = typeof b.resetTime === 'string' ? b.resetTime.trim() : '';
          const bucketIdStr = typeof b.bucketId === 'string' ? b.bucketId.trim() : '';
          const windowStr = typeof b.window === 'string' ? b.window.trim() : '';
          // In proto3 JSON, 0.0 remainingFraction is omitted when a bucket is depleted
          // (resetTime present, or both bucketId and window present — aligned with Antigravity-Manager)
          if (frac === null && (resetStr || (bucketIdStr && windowStr))) {
            frac = 0;
          }
          if (frac === null || !Number.isFinite(frac)) continue;
          const pctLeft = Math.max(0, Math.min(100, Math.round(frac * 100)));
          const resetAtMs = resetStr ? Date.parse(resetStr) || null : null;
          const isWeekly = /weekly/i.test(windowStr) || /weekly/i.test(bucketIdStr) || /weekly/i.test(String(b.displayName || ''));
          if (isWeekly) weekly = { pctLeft, resetAtMs };
          else fiveHour = { pctLeft, resetAtMs };
        }
        if (fiveHour || weekly) out.push({ id, displayName, fiveHour, weekly });
      }
      return out;
    }

    function mergeQuotaFromAvailableModels(groups, rawModels) {
      if (!rawModels || typeof rawModels !== 'object') return groups;
      const derived = {};
      for (const [modelId, info] of Object.entries(rawModels)) {
        if (!info || typeof info !== 'object' || info.isInternal === true) continue;
        const qi = info.quotaInfo;
        if (!qi || typeof qi !== 'object') continue;
        const resetStr = typeof qi.resetTime === 'string' ? qi.resetTime.trim() : '';
        let frac = typeof qi.remainingFraction === 'number' ? qi.remainingFraction : null;
        if (frac === null && resetStr) frac = 0;
        if (frac === null || !Number.isFinite(frac)) continue;

        const label = String(info.displayName || modelId || '');
        const key = String(modelId || '') + ' ' + label;
        let groupId = null;
        if (/argon/i.test(key)) {
          groupId = null;
        } else if (/claude|gpt|oss/i.test(key)) {
          groupId = 'claude-gpt';
        } else if (/gemini/i.test(key)) {
          groupId = 'gemini';
        }
        if (!groupId) continue;

        const pctLeft = Math.max(0, Math.min(100, Math.round(frac * 100)));
        const resetAtMs = resetStr ? Date.parse(resetStr) || null : null;
        const prev = derived[groupId];
        if (!prev || pctLeft < prev.pctLeft) {
          derived[groupId] = { pctLeft, resetAtMs };
        }
      }

      const next = Array.isArray(groups) ? groups.map((g) => Object.assign({}, g)) : [];
      for (const [groupId, slot] of Object.entries(derived)) {
        const existing = next.find((g) => g.id === groupId);
        if (!existing) {
          next.push({
            id: groupId,
            displayName: groupId === 'gemini' ? 'Gemini models' : 'Claude and GPT models',
            fiveHour: slot,
            weekly: null,
          });
        } else if (!existing.fiveHour) {
          existing.fiveHour = slot;
        }
      }
      return next;
    }

    async function fetchPlanAndQuota(accessToken) {
      let plan = '';
      let planId = '';
      let projectId = '';
      let groups = [];

      const headers = {
        Authorization: 'Bearer ' + accessToken,
        'Content-Type': 'application/json',
        'User-Agent': buildUpstreamUserAgent(),
      };

      for (const url of LOAD_ASSIST_ENDPOINTS) {
        try {
          const res = await httpFetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify({ metadata: { ideType: 'IDE_UNSPECIFIED', platform: 'PLATFORM_UNSPECIFIED', pluginType: 'GEMINI' } }),
          });
          if (!res.ok) continue;
          const data = await res.json();
          if (typeof data.cloudaicompanionProject === 'string') projectId = data.cloudaicompanionProject;
          const tier = data.paidTier || data.currentTier || null;
          if (tier) {
            plan = shortenPlan(tier.name || tier.id || '');
            planId = String(tier.id || '');
          }
          break;
        } catch (_) {}
      }

      const projectPayload = JSON.stringify(projectId ? { project: projectId } : {});

      for (const url of QUOTA_ENDPOINTS) {
        try {
          const res = await httpFetch(url, {
            method: 'POST',
            headers,
            body: projectPayload,
          });
          if (!res.ok) continue;
          const data = await res.json();
          const parsed = normalizeQuotaSummary(data?.response?.groups ?? data?.groups ?? []);
          if (parsed.length > 0) {
            groups = parsed;
            break;
          }
        } catch (_) {}
      }

      // A valid quota summary describes the account's actual quota pools.
      // The legacy model list is only a fallback when that summary is unavailable.
      if (groups.length === 0) {
        for (const url of FETCH_MODELS_ENDPOINTS) {
          try {
            const res = await httpFetch(url, {
              method: 'POST',
              headers,
              body: projectPayload,
            });
            if (!res.ok) continue;
            const data = await res.json();
            if (data && data.models && typeof data.models === 'object') {
              groups = mergeQuotaFromAvailableModels(groups, data.models);
              break;
            }
          } catch (_) {}
        }
      }

      return { plan, planId, projectId, groups };
    }

    function upsertManagedAccount(metaPatch, secret, makeCurrent) {
      const index = readIndex();
      const emailLower = String(metaPatch.email || '').trim().toLowerCase();
      if (!emailLower) throw new Error('Account email is required');

      let existing = index.accounts.find((a) => String(a.email || '').toLowerCase() === emailLower);
      const now = Date.now();
      if (existing) {
        existing.email = metaPatch.email.trim();
        if (metaPatch.name) existing.name = metaPatch.name;
        if (metaPatch.avatarUrl) existing.avatarUrl = metaPatch.avatarUrl;
        if (metaPatch.plan !== undefined && metaPatch.plan !== '') existing.plan = shortenPlan(metaPatch.plan);
        if (metaPatch.planId) existing.planId = metaPatch.planId;
        if (metaPatch.alias !== undefined && metaPatch.alias !== '') existing.alias = metaPatch.alias;
        if (metaPatch.projectId) existing.projectId = metaPatch.projectId;
        if (metaPatch.oauthClientKey) existing.oauthClientKey = metaPatch.oauthClientKey;
        if (typeof metaPatch.isGcpTos === 'boolean') existing.isGcpTos = metaPatch.isGcpTos;
        if (metaPatch.quota) existing.quota = metaPatch.quota;
        if (makeCurrent) existing.lastUsedAt = now;
      } else {
        existing = {
          id: crypto.randomUUID(),
          email: metaPatch.email.trim(),
          name: metaPatch.name || metaPatch.email.split('@')[0] || metaPatch.email,
          alias: metaPatch.alias || '',
          avatarUrl: metaPatch.avatarUrl || '',
          plan: shortenPlan(metaPatch.plan || ''),
          planId: metaPatch.planId || '',
          projectId: metaPatch.projectId || '',
          oauthClientKey: metaPatch.oauthClientKey || 'antigravity_enterprise',
          isGcpTos: Boolean(metaPatch.isGcpTos),
          quota: metaPatch.quota || null,
          createdAt: now,
          lastUsedAt: makeCurrent ? now : 0,
        };
        index.accounts.push(existing);
      }

      if (secret && secret.refreshToken) {
        const prev = loadSecret(existing.id) || {};
        saveSecret(existing.id, Object.assign({}, prev, secret));
      }

      if (makeCurrent) {
        index.currentAccountId = existing.id;
      }
      writeIndex(index);
      return existing;
    }

    function parseImportPayload(rawInput) {
      const trimmed = String(rawInput || '').trim();
      if (!trimmed) return [];
      const out = [];
      const seen = new Set();
      const push = (item) => {
        if (!item || !item.refreshToken) return;
        const rt = String(item.refreshToken).trim();
        if (!rt || seen.has(rt)) return;
        seen.add(rt);
        out.push(Object.assign({}, item, { refreshToken: rt }));
      };
      const extract = (obj) => {
        if (!obj || typeof obj !== 'object') return null;
        const tok = obj.token && typeof obj.token === 'object' ? obj.token : null;
        const rt = obj.refreshToken || obj.refresh_token || (tok && (tok.refresh_token || tok.refreshToken)) || '';
        if (!rt || typeof rt !== 'string') return null;
        return {
          refreshToken: rt,
          accessToken: obj.accessToken || obj.access_token || (tok && (tok.access_token || tok.accessToken)) || '',
          expiryTimestamp: Number(obj.expiryTimestamp || obj.expiry_timestamp || (tok && (tok.expiry_timestamp || tok.expiryTimestamp)) || 0),
          idToken: obj.idToken || obj.id_token || (tok && tok.id_token) || undefined,
          email: obj.email || (tok && tok.email) || '',
          name: obj.name || '',
          alias: obj.alias || '',
          avatarUrl: obj.avatarUrl || obj.picture || '',
          plan: obj.plan || '',
          oauthClientKey: obj.oauthClientKey || (tok && tok.oauth_client_key) || undefined,
          projectId: obj.projectId || (tok && tok.project_id) || undefined,
          isGcpTos: typeof obj.isGcpTos === 'boolean' ? obj.isGcpTos : (tok && typeof tok.is_gcp_tos === 'boolean' ? tok.is_gcp_tos : undefined),
        };
      };
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            for (const item of parsed) push(extract(item));
            return out;
          }
          if (parsed && typeof parsed === 'object') {
            if (Array.isArray(parsed.accounts)) {
              for (const item of parsed.accounts) push(extract(item));
              return out;
            }
            push(extract(parsed));
            return out;
          }
        } catch (_) {}
      }
      for (const line of trimmed.split(/\r?\n/)) {
        const clean = line.trim().replace(/^["',]+|["',]+$/g, '');
        if (clean && (clean.startsWith('1//') || clean.length >= 24)) {
          push({ refreshToken: clean });
        }
      }
      return out;
    }

    let activeOAuthServer = null;
    let activeOAuthReject = null;

    function cancelActiveOAuth() {
      if (activeOAuthServer) {
        try { activeOAuthServer.close(); } catch (_) {}
        activeOAuthServer = null;
      }
      if (activeOAuthReject) {
        const rej = activeOAuthReject;
        activeOAuthReject = null;
        rej(new Error('OAuth cancelled'));
      }
    }

    // --- IPC Handlers ---

    // 2.40+ unified sessions require an existing readable antigravity-unified entry; otherwise fall back to native RE_SIGN_IN.
    const [appMajor, appMinor] = String(app?.getVersion?.() || '').split('.').map(Number);
    const isUnifiedVersion = appMajor > 2 || (appMajor === 2 && appMinor >= 40);
    function requiresNativeLogin() {
      if (!isUnifiedVersion || !hasUnifiedSessionMarkers()) return false;
      const raw = readRawSystemKeyring('antigravity-unified');
      return !(raw && parseCredentialBlob(raw));
    }
    ipcMain.handle('gravmate:accounts-native-login', event => trusted(event) && requiresNativeLogin());
    let requestedNativeAccount = null;
    ipcMain.handle('gravmate:accounts-native-start', (event, id) => {
      if (!trusted(event) || !isUnifiedVersion || !readIndex().accounts.some(a => a.id === id)) return false;
      requestedNativeAccount = { id, until: Date.now() + 300000 };
      switchLog('native-login-requested');
      return true;
    });
    ipcMain.handle('gravmate:accounts-native-unconfirmed', (event, id) => {
      if (!trusted(event) || !requestedNativeAccount || requestedNativeAccount.id !== id) return false;
      requestedNativeAccount = null;
      switchLog('native-target-unconfirmed');
      return true;
    });
    ipcMain.handle('gravmate:accounts-native-current', (event, email) => {
      if (!trusted(event) || !isUnifiedVersion || typeof email !== 'string' || !email) return null;
      const index = readIndex();
      const current = index.accounts.find(a => a.email.toLowerCase() === email.toLowerCase());
      const id = current?.id ?? null;
      if (index.currentAccountId !== id) {
        if (current) current.lastUsedAt = Date.now();
        index.currentAccountId = id;
        writeIndex(index);
      }
      if (current) {
        try {
          const rawUnified = readRawSystemKeyring('antigravity-unified');
          const parsed = rawUnified ? parseCredentialBlob(rawUnified) : null;
          if (parsed && parsed.refreshToken && (!parsed.email || parsed.email.toLowerCase() === email.toLowerCase())) {
            const prevSecret = loadSecret(current.id) || {};
            saveSecret(current.id, Object.assign({}, prevSecret, {
              accessToken: parsed.accessToken || prevSecret.accessToken || '',
              refreshToken: parsed.refreshToken,
              expiryTimestamp: parsed.expiryTimestamp || prevSecret.expiryTimestamp || 0,
              idToken: parsed.idToken || prevSecret.idToken,
              oauthClientKey: 'antigravity_gcp',
            }));
            if (current.oauthClientKey !== 'antigravity_gcp') {
              current.oauthClientKey = 'antigravity_gcp';
              writeIndex(index);
            }
            switchLog('native-secret-upgraded');
          }
        } catch (_) {}
      }
      if (requestedNativeAccount && Date.now() < requestedNativeAccount.until) {
        switchLog(id === requestedNativeAccount.id ? 'native-target-confirmed' : 'native-other-account');
      } else {
        switchLog(current ? 'native-identity-confirmed' : 'native-identity-unmanaged');
      }
      requestedNativeAccount = null;
      return index;
    });

    ipcMain.handle('gravmate:accounts-list', (event) => {
      if (!trusted(event)) return { currentAccountId: null, accounts: [] };
      return readIndex();
    });

    ipcMain.handle('gravmate:accounts-import-current', async (event, liveProfile) => {
      if (!trusted(event)) return { ok: false, error: 'Untrusted origin' };
      try {
        const generation = switchGeneration;
        const blocked = () => accountSwitchInProgress || pendingSwitch || generation !== switchGeneration;
        if (blocked()) return { ok: false, busy: true };
        const cred = readSystemKeyring() || readFallbackFileCredentials();
        if (!cred || !cred.refreshToken) {
          return { ok: false, error: 'No active local credentials found' };
        }
        let secret = {
          accessToken: cred.accessToken,
          refreshToken: cred.refreshToken,
          expiryTimestamp: cred.expiryTimestamp,
          idToken: cred.idToken,
          oauthClientKey: cred.fromUnified ? 'antigravity_gcp' : 'antigravity_enterprise',
        };
        let email = (liveProfile && typeof liveProfile.email === 'string' && liveProfile.email.trim()) || cred.email || '';
        let name = (liveProfile && typeof liveProfile.name === 'string' && liveProfile.name.trim()) || '';
        let avatarUrl = (liveProfile && typeof liveProfile.avatarUrl === 'string' && liveProfile.avatarUrl.trim()) || '';
        let plan = (liveProfile && typeof liveProfile.plan === 'string' && liveProfile.plan.trim()) || '';
        let planId = (liveProfile && typeof liveProfile.planId === 'string' && liveProfile.planId.trim()) || '';

        if (!email || !secret.accessToken || secret.expiryTimestamp <= Math.floor(Date.now() / 1000) + 300) {
          try {
            secret = await ensureFreshSecret(null, secret);
          } catch (_) {}
        }
        // A profile snapshot can still belong to the previous renderer session.
        if (blocked()) return { ok: false, busy: true };
        if (email && cred.email && email.toLowerCase() !== cred.email.toLowerCase()) {
          switchLog('import-profile-mismatch');
          return { ok: false, error: 'Account identity mismatch' };
        }
        const info = await fetchUserInfo(secret.accessToken);
        if (blocked()) return { ok: false, busy: true };
        if (!info.email || (email && info.email.toLowerCase() !== email.toLowerCase())) {
          switchLog('import-identity-mismatch');
          return { ok: false, error: 'Account identity mismatch' };
        }
        email = info.email;
        name = name || info.name;
        avatarUrl = avatarUrl || info.avatarUrl;
        const meta = upsertManagedAccount(
          { email, name, avatarUrl, plan, planId, oauthClientKey: secret.oauthClientKey },
          secret,
          true,
        );
        return { ok: true, account: meta, index: readIndex() };
      } catch (err) {
        return { ok: false, error: String(err && err.message ? err.message : err) };
      }
    });

    ipcMain.handle('gravmate:accounts-oauth-start', async (event, options) => {
      if (!trusted(event)) return { ok: false, error: 'Untrusted origin' };
      cancelActiveOAuth();
      const requestedKey = options && options.clientKey;
      const useUnifiedOAuth =
        isUnifiedVersion &&
        (!requestedKey || requestedKey === 'antigravity_enterprise' || requestedKey === 'antigravity_unified');
      const clientInfo = getClientConfig(useUnifiedOAuth ? 'antigravity_gcp' : requestedKey);
      const oauthIsGcpTos = useUnifiedOAuth ? false : clientInfo.cfg.isGcpTos;
      const oauthScope = useUnifiedOAuth ? OAUTH_UNIFIED_SCOPES : OAUTH_SCOPES;
      if (!clientInfo.cfg || !clientInfo.cfg.clientId) {
        return {
          ok: false,
          error: 'OAuth client configuration not found in Antigravity installation or ~/.gravmate/accounts/oauth-clients.json',
        };
      }
      const state = crypto.randomBytes(16).toString('hex');

      return new Promise((resolve) => {
        let settled = false;
        const finish = (payload) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutHandle);
          if (activeOAuthServer) {
            try { activeOAuthServer.close(); } catch (_) {}
            activeOAuthServer = null;
          }
          activeOAuthReject = null;
          resolve(payload);
        };

        const timeoutHandle = setTimeout(() => {
          finish({ ok: false, error: 'OAuth timed out' });
        }, 180000);

        activeOAuthReject = (err) => finish({ ok: false, error: String(err.message || err) });

        const server = http.createServer(async (req, res) => {
          try {
            const reqUrl = new URL(req.url || '/', 'http://localhost');
            if (reqUrl.pathname !== '/oauth-callback') {
              res.writeHead(404);
              res.end('Not Found');
              return;
            }
            const errParam = reqUrl.searchParams.get('error');
            const code = reqUrl.searchParams.get('code');
            const returnedState = reqUrl.searchParams.get('state');
            if (errParam || !code || returnedState !== state) {
              res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end('<!doctype html><html><body style="font-family:system-ui;padding:40px;text-align:center"><h2>Authorization failed</h2><p>You can close this tab and return to Antigravity.</p></body></html>');
              finish({ ok: false, error: errParam || 'Invalid OAuth callback' });
              return;
            }

            const addr = server.address();
            const redirectUri = 'http://localhost:' + addr.port + '/oauth-callback';
            const tokenExchange = await exchangeOAuthToken(clientInfo, {
              code,
              redirect_uri: redirectUri,
              grant_type: 'authorization_code',
            });
            if (!tokenExchange.ok) {
              throw new Error('Token exchange failed: ' + String(tokenExchange.error || '').slice(0, 200));
            }
            const tokenData = tokenExchange.data;
            if (!tokenData.refresh_token) {
              throw new Error('Google did not return a refresh_token. Please retry and grant consent.');
            }
            const secret = {
              accessToken: String(tokenData.access_token || ''),
              refreshToken: String(tokenData.refresh_token),
              expiryTimestamp: Math.floor(Date.now() / 1000) + (Number(tokenData.expires_in) || 3599),
              idToken: typeof tokenData.id_token === 'string' ? tokenData.id_token : undefined,
              oauthClientKey: clientInfo.key,
              isGcpTos: oauthIsGcpTos,
            };

            const info = await fetchUserInfo(secret.accessToken);
            const pq = await fetchPlanAndQuota(secret.accessToken);
            const meta = upsertManagedAccount(
              {
                email: info.email,
                name: info.name,
                avatarUrl: info.avatarUrl,
                plan: pq.plan,
                planId: pq.planId,
                projectId: pq.projectId,
                oauthClientKey: clientInfo.key,
                isGcpTos: oauthIsGcpTos,
                quota: pq.groups.length > 0 ? { groups: pq.groups, updatedAt: Date.now() } : null,
              },
              Object.assign({}, secret, { projectId: pq.projectId || undefined }),
              false,
            );

            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
              '<!doctype html><html><body style="font-family:system-ui;padding:48px;text-align:center;color:#1f2328"><h2>Account added to GravMate</h2><p>' +
                info.email.replace(/[<>&"]/g, '') +
                '</p><p style="opacity:0.65">You can close this tab and return to Antigravity.</p><script>setTimeout(()=>window.close(),1200)</script></body></html>',
            );
            finish({ ok: true, account: meta, index: readIndex() });
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<!doctype html><html><body style="font-family:system-ui;padding:40px;text-align:center"><h2>Authorization error</h2><p>Please return to Antigravity and try again.</p></body></html>');
            finish({ ok: false, error: String(err && err.message ? err.message : err) });
          }
        });

        activeOAuthServer = server;
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          const redirectUri = 'http://localhost:' + addr.port + '/oauth-callback';
          const authUrl =
            'https://accounts.google.com/o/oauth2/v2/auth?' +
            new URLSearchParams({
              client_id: clientInfo.cfg.clientId,
              redirect_uri: redirectUri,
              response_type: 'code',
              scope: oauthScope,
              access_type: 'offline',
              prompt: 'consent select_account',
              state,
            }).toString();
          if (shell && typeof shell.openExternal === 'function') {
            shell.openExternal(authUrl);
          }
        });
        server.on('error', (err) => finish({ ok: false, error: String(err.message || err) }));
      });
    });

    ipcMain.handle('gravmate:accounts-oauth-cancel', (event) => {
      if (!trusted(event)) return { ok: false };
      cancelActiveOAuth();
      return { ok: true };
    });

    ipcMain.handle('gravmate:accounts-import-data', async (event, rawInput) => {
      if (!trusted(event)) return { ok: false, error: 'Untrusted origin' };
      const entries = parseImportPayload(rawInput);
      if (entries.length === 0) {
        return { ok: false, error: 'No valid refresh tokens or accounts found' };
      }
      const imported = [];
      const errors = [];
      for (const item of entries) {
        try {
          const refreshed = await refreshAccessToken(item.refreshToken, item.oauthClientKey);
          const secret = {
            accessToken: refreshed.accessToken,
            refreshToken: refreshed.refreshToken,
            expiryTimestamp: refreshed.expiryTimestamp,
            idToken: refreshed.idToken || item.idToken,
            oauthClientKey: refreshed.oauthClientKey,
            projectId: item.projectId,
            isGcpTos: typeof item.isGcpTos === 'boolean' ? item.isGcpTos : refreshed.isGcpTos,
          };
          const info = await fetchUserInfo(secret.accessToken);
          const pq = await fetchPlanAndQuota(secret.accessToken);
          const meta = upsertManagedAccount(
            {
              email: info.email || item.email,
              name: info.name || item.name,
              alias: item.alias,
              avatarUrl: info.avatarUrl || item.avatarUrl,
              plan: pq.plan || item.plan,
              planId: pq.planId,
              projectId: pq.projectId || item.projectId,
              oauthClientKey: secret.oauthClientKey,
              isGcpTos: secret.isGcpTos,
              quota: pq.groups.length > 0 ? { groups: pq.groups, updatedAt: Date.now() } : null,
            },
            secret,
            false,
          );
          imported.push(meta);
        } catch (err) {
          errors.push((item.email || item.refreshToken.slice(0, 12)) + ': ' + String(err && err.message ? err.message : err));
        }
      }
      return {
        ok: imported.length > 0,
        importedCount: imported.length,
        errors,
        index: readIndex(),
      };
    });

    ipcMain.handle('gravmate:accounts-export-json', (event) => {
      if (!trusted(event)) return { ok: false, error: 'Untrusted origin' };
      const index = readIndex();
      const exported = [];
      for (const acc of index.accounts) {
        const secret = loadSecret(acc.id);
        if (!secret || !secret.refreshToken) continue;
        exported.push({
          email: acc.email,
          name: acc.name,
          alias: acc.alias || '',
          plan: acc.plan || '',
          avatarUrl: acc.avatarUrl || '',
          refresh_token: secret.refreshToken,
          oauth_client_key: secret.oauthClientKey || acc.oauthClientKey || 'antigravity_enterprise',
          project_id: secret.projectId || acc.projectId || '',
          is_gcp_tos: Boolean(secret.isGcpTos || acc.isGcpTos),
        });
      }
      return {
        ok: true,
        json: JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), accounts: exported }, null, 2),
        count: exported.length,
      };
    });

    ipcMain.handle('gravmate:accounts-refresh-quota', async (event, accountId) => {
      if (!trusted(event)) return { ok: false, error: 'Untrusted origin' };
      const { accounts } = readIndex();
      const targets = accountId
        ? accounts.filter((a) => a.id === accountId)
        : accounts;
      const errors = [];
      const updates = new Map();
      for (const acc of targets) {
        try {
          const secret = loadSecret(acc.id);
          if (!secret) throw new Error('Account credentials unavailable');
          const fresh = await ensureFreshSecret(acc.id, secret);
          const pq = await fetchPlanAndQuota(fresh.accessToken);
          if (pq.groups.length === 0) throw new Error('No usable quota returned');
          updates.set(acc.id, { ...pq, updatedAt: Date.now() });
        } catch (err) {
          errors.push(acc.email + ': ' + String(err && err.message ? err.message : err));
        }
      }
      // Keep account edits and removals made while quota requests were in flight.
      const index = readIndex();
      const refreshedAccountIds = [];
      for (const acc of index.accounts) {
        const update = updates.get(acc.id);
        if (!update) continue;
        if (update.updatedAt >= (acc.quota?.updatedAt || 0)) {
          if (update.plan) acc.plan = update.plan;
          if (update.planId) acc.planId = update.planId;
          if (update.projectId) acc.projectId = update.projectId;
          acc.quota = { groups: update.groups, updatedAt: update.updatedAt };
        }
        refreshedAccountIds.push(acc.id);
      }
      if (refreshedAccountIds.length > 0) writeIndex(index);
      return {
        ok: targets.length > 0 && refreshedAccountIds.length === targets.length,
        total: targets.length,
        refreshedAccountIds,
        errors,
        index,
      };
    });

    ipcMain.handle('gravmate:accounts-update', (event, patch) => {
      if (!trusted(event) || !patch || typeof patch.id !== 'string') return { ok: false };
      const index = readIndex();
      const acc = index.accounts.find((a) => a.id === patch.id);
      if (!acc) return { ok: false, error: 'Account not found' };
      if (typeof patch.alias === 'string') acc.alias = patch.alias.trim().slice(0, 64);
      if (typeof patch.plan === 'string' && patch.plan.trim()) acc.plan = shortenPlan(patch.plan);
      if (typeof patch.name === 'string' && patch.name.trim()) acc.name = patch.name.trim().slice(0, 120);
      if (typeof patch.avatarUrl === 'string' && patch.avatarUrl.trim()) acc.avatarUrl = patch.avatarUrl.trim();
      writeIndex(index);
      return { ok: true, index };
    });

    ipcMain.handle('gravmate:accounts-delete', (event, accountId) => {
      if (!trusted(event) || typeof accountId !== 'string') return { ok: false };
      const index = readIndex();
      const before = index.accounts.length;
      index.accounts = index.accounts.filter((a) => a.id !== accountId);
      if (index.currentAccountId === accountId) {
        index.currentAccountId = null;
      }
      if (index.accounts.length !== before) {
        deleteSecret(accountId);
        writeIndex(index);
      }
      return { ok: true, index };
    });

    ipcMain.handle('gravmate:accounts-confirm', async (event, opts) => {
      if (process.platform !== 'darwin' || !trusted(event) || typeof dialogMod?.showMessageBox !== 'function') {
        return { available: false, confirmed: false };
      }
      const title = typeof opts?.title === 'string' ? opts.title.slice(0, 120) : '';
      const message = typeof opts?.message === 'string' ? opts.message.slice(0, 240) : '';
      const detail = typeof opts?.detail === 'string' ? opts.detail.slice(0, 480) : '';
      const confirmLabel = typeof opts?.confirmLabel === 'string' ? opts.confirmLabel.slice(0, 48) : 'OK';
      const cancelLabel = typeof opts?.cancelLabel === 'string' ? opts.cancelLabel.slice(0, 48) : 'Cancel';
      const destructive = Boolean(opts?.destructive);
      const boxOpts = {
        type: destructive ? 'warning' : 'question',
        title,
        message,
        detail,
        buttons: [cancelLabel, confirmLabel],
        defaultId: destructive ? 0 : 1,
        cancelId: 0,
        noLink: true,
      };
      try {
        const win = BrowserWindowMod?.fromWebContents?.(event.sender);
        const res = win
          ? await dialogMod.showMessageBox(win, boxOpts)
          : await dialogMod.showMessageBox(boxOpts);
        return { available: true, confirmed: res && res.response === 1 };
      } catch (_) {
        return { available: false, confirmed: false };
      }
    });

    ${buildAccountSwitchOverlaySnippet()}
    const windowsSwitch = process.platform === 'win32';
    const verifiedSwitch = windowsSwitch || process.platform === 'darwin';
    let switchGeneration = 0;
    function switchLog(stage) {
      if (!verifiedSwitch) return;
      try {
        const file = path.join(getVaultDir(), 'switch.log');
        if (fs.existsSync(file) && fs.statSync(file).size > 262144) fs.renameSync(file, file + '.1');
        fs.appendFileSync(file, new Date().toISOString() + ' ' + stage + '\n', { mode: 0o600 });
      } catch (_) { console.warn('[gravmate:accounts]', stage); }
    }
    let pendingSwitch = null;
    // Reload can arrive before the supervisor's new PID is observed.
    ipcMain.handle('gravmate:accounts-switch-resume', async (event) => {
      if (!trusted(event)) return null;
      const generation = switchGeneration;
      while (accountSwitchInProgress && generation === switchGeneration) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const p = pendingSwitch;
      if (!p || generation !== switchGeneration || !ownsSwitch(event, p)) return null;
      p.resumed = true;
      return { ticket: p.ticket, email: p.email };
    });
    function failPendingSwitch(p) {
      const visible = p.overlay && activeSwitchOverlay === p.overlay;
      finishSwitchOverlay(p.overlay, false);
      if (p.resumed && visible && p.owner && !p.owner.isDestroyed()) {
        const message = typeof p.failureMessage === 'string' ? p.failureMessage.slice(0, 200) : 'Could not confirm the account switch.';
        if (p.owner.webContents && typeof p.owner.webContents.send === 'function' && !p.owner.webContents.isDestroyed?.()) {
          try { p.owner.webContents.send('gravmate:accounts-switch-error', { message }); } catch (_) {}
        } else {
          void dialogMod?.showMessageBox?.(p.owner, { type: 'warning', message }).catch(() => {});
        }
      }
    }
    function ownsSwitch(event, p) {
      return p.sender === event.sender || (p.owner && switchOwner(event.sender) === p.owner);
    }
    ipcMain.handle('gravmate:accounts-switch-result', (event, ticket, email) => {
      const pending = pendingSwitch;
      if (!trusted(event) || !pending || !ownsSwitch(event, pending) || pending.ticket !== ticket) return { ok: false };
      pendingSwitch = null;
      clearTimeout(pending.timer);
      try {
        const index = readIndex();
        const acc = index.accounts.find(a => a.id === pending.id);
        if (acc && typeof email === 'string' && email && email.toLowerCase() === acc.email.toLowerCase()) {
          acc.lastUsedAt = Date.now();
          index.currentAccountId = acc.id;
          writeIndex(index);
          switchLog('identity-confirmed');
          return { ok: true, index };
        }
        switchLog(email ? 'identity-mismatch' : 'identity-unavailable');
        const persisted = readSystemKeyring();
        const expected = loadSecret(pending.id);
        switchLog(!persisted ? 'post-restart-unreadable' :
          persisted.refreshToken === expected?.refreshToken ? 'post-restart-match' : 'post-restart-changed');
        if (!email && isUnifiedVersion && hasUnifiedSessionMarkers() && persisted && expected && persisted.refreshToken === expected.refreshToken) {
          switchLog('legacy-token-reauth-needed');
          finishSwitchOverlay(pending.overlay, false);
          return { ok: false, needsReauth: true, error: 'Account switch not confirmed' };
        }
      } catch (_) { switchLog('index-update-failed'); }
      failPendingSwitch(pending);
      return { ok: false, error: 'Account switch not confirmed' };
    });
    let accountSwitchInProgress = false;
    ipcMain.handle('gravmate:accounts-hot-switch', async (event, accountId, options) => {
      if (!trusted(event) || typeof accountId !== 'string') {
        return { ok: false, error: 'Invalid request' };
      }
      if (requiresNativeLogin()) return { ok: false, error: 'Native sign-in required' };
      if (accountSwitchInProgress || pendingSwitch || activeSwitchOverlay) return { ok: false, busy: true };
      const index = readIndex();
      const acc = index.accounts.find((a) => a.id === accountId);
      if (!acc) return { ok: false, error: 'Account not found' };

      const rawSecret = loadSecret(acc.id);
      if (!rawSecret || !rawSecret.refreshToken) {
        return { ok: false, error: 'Stored credentials missing for ' + acc.email };
      }

      switchGeneration++;
      accountSwitchInProgress = true;
      let overlay = null;
      try {
        try {
          overlay = await beginSwitchOverlay(event, acc, options);
        } catch (_) {
          finishSwitchOverlay(activeSwitchOverlay, false);
        }
        switchLog('refresh-start');
        const freshSecret = await ensureFreshSecret(null, rawSecret);
        if (verifiedSwitch) {
          const info = await fetchUserInfo(freshSecret.accessToken).catch(() => null);
          if (!info?.email) throw new Error('identity-unavailable');
          if (info.email.toLowerCase() !== acc.email.toLowerCase()) throw new Error('identity-mismatch');
        }
        if (freshSecret !== rawSecret) saveSecret(acc.id, freshSecret);
        const before = verifiedSwitch ? listDescendantLanguageServerPids() : [];
        if (verifiedSwitch && !before.length) throw new Error('server-not-found');
        switchLog('credentials-start');
        applyCredentials(freshSecret, acc.email, acc.isGcpTos);
        switchLog('credentials-verified');
        const lsPids = verifiedSwitch ? before : listDescendantLanguageServerPids();
        for (const pid of lsPids) {
          const killed = killPid(pid);
          if (verifiedSwitch && !killed) throw new Error('server-stop-failed');
        }
        if (lsPids.length > 0 && !verifiedSwitch) {
          switchLog('post-stop-reapply');
          try { applyCredentials(freshSecret, acc.email, acc.isGcpTos); }
          catch (_) { switchLog('post-stop-reapply-failed'); }
        }
        switchLog('server-restarting');
        const respawned = lsPids.length > 0 && await waitForLanguageServerRespawn(lsPids, 15000);
        if (verifiedSwitch) {
          if (!respawned) throw new Error('server-restart-timeout');
          switchLog('awaiting-identity');
          const ticket = crypto.randomBytes(16).toString('hex');
          const timer = setTimeout(() => {
            if (pendingSwitch?.ticket !== ticket) return;
            const pending = pendingSwitch;
            pendingSwitch = null;
            switchLog('identity-timeout');
            failPendingSwitch(pending);
          }, 20000);
          pendingSwitch = { ticket, timer, email: acc.email.toLowerCase(),
            failureMessage: typeof options?.failureMessage === 'string' ? options.failureMessage.slice(0, 200) : 'Account switch not confirmed',
            owner: switchOwner(event.sender), sender: event.sender, id: acc.id, overlay };
          finishSwitchOverlay(overlay, true);
          return { ok: true, hotSwitched: true, respawned, account: acc, ticket };
        }

        switchLog(!lsPids.length ? 'server-not-found' : respawned ? 'server-respawned' : 'server-restart-timeout');
        acc.lastUsedAt = Date.now();
        index.currentAccountId = acc.id;
        writeIndex(index);
        finishSwitchOverlay(overlay, true);

        return {
          ok: true,
          hotSwitched: lsPids.length > 0,
          respawned,
          account: acc,
          index,
        };
      } catch (err) {
        finishSwitchOverlay(overlay || activeSwitchOverlay, false);
        if (verifiedSwitch) {
          const reason = /^(identity-(unavailable|mismatch)|credential-(unified-(missing|format)|write(-win32-\d+|-timeout)?|readback|mismatch|too-large)|server-(not-found|stop-failed|restart-timeout))$/.test(err?.message) ? err.message : 'switch-failed';
          switchLog(reason);
          return { ok: false, error: reason };
        }
        return { ok: false, error: String(err && err.message ? err.message : err) };
      } finally {
        accountSwitchInProgress = false;
      }
    });
  } catch (err) {
    try { console.error('[gravmate:accounts] init error:', err); } catch (_) {}
  }
})();
/* gravmate:account-switch:end */
`;
}
