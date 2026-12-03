/**
 * Early main-process network proxy bootstrap & IPC handlers for Antigravity 2.0.
 *
 * Prepended at the very top of `dist/main.js` so `HTTP_PROXY` / `HTTPS_PROXY` /
 * `NO_PROXY` and `--disable-quic` are applied BEFORE Antigravity spawns its
 * `language_server` sidecar or initializes Electron networking.
 *
 * This lets users run Antigravity cleanly behind a standard system HTTP/SOCKS
 * proxy (macOS `scutil --proxy`, Windows registry Internet Settings, or custom
 * URL) without needing system-wide TUN mode.
 */

export const NETWORK_PROXY_MARKER = '__GRAVMATE_NETWORK_PROXY_BOOTSTRAPPED__';

export type NetworkProxyMode = 'system' | 'custom' | 'off';

const VALID_PROTOCOLS = new Set([
  'http:',
  'https:',
  'socks:',
  'socks4:',
  'socks5:',
  'socks5h:',
]);

export function normalizeProxyUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let trimmed = raw.trim();
  if (!trimmed) return '';
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    trimmed = `http://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (!VALID_PROTOCOLS.has(parsed.protocol) || !parsed.hostname) return '';
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return '';
  }
}

export function mergeNoProxyList(existing: string | undefined): string {
  const required = ['127.0.0.1', 'localhost', '::1'];
  const items: string[] = [];
  const seen = new Set<string>();
  const add = (entry: string) => {
    const clean = entry.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    items.push(clean);
  };
  if (typeof existing === 'string') {
    for (const part of existing.split(',')) add(part);
  }
  for (const req of required) add(req);
  return items.join(',');
}

export function parseMacScutilProxyOutput(stdout: string): string | null {
  if (!stdout) return null;
  const values = new Map<string, string>();
  for (const line of stdout.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (match?.[1] && match[2] !== undefined) {
      values.set(match[1], match[2]);
    }
  }
  if (values.get('HTTPSEnable') === '1') {
    const host = values.get('HTTPSProxy');
    const port = values.get('HTTPSPort');
    if (host && port) {
      const url = normalizeProxyUrl(`http://${host}:${port}`);
      if (url) return url;
    }
  }
  if (values.get('HTTPEnable') === '1') {
    const host = values.get('HTTPProxy');
    const port = values.get('HTTPPort');
    if (host && port) {
      const url = normalizeProxyUrl(`http://${host}:${port}`);
      if (url) return url;
    }
  }
  if (values.get('SOCKSEnable') === '1') {
    const host = values.get('SOCKSProxy');
    const port = values.get('SOCKSPort');
    if (host && port) {
      const url = normalizeProxyUrl(`socks5://${host}:${port}`);
      if (url) return url;
    }
  }
  return null;
}

export function parseWindowsRegProxyOutput(stdout: string): string | null {
  if (!stdout) return null;
  const enableMatch = /\bProxyEnable\s+REG_DWORD\s+(0x[0-9a-f]+|\d+)/i.exec(stdout);
  if (!enableMatch) return null;
  const enabled = Number.parseInt(enableMatch[1]!, enableMatch[1]!.toLowerCase().startsWith('0x') ? 16 : 10);
  if (enabled !== 1) return null;

  const serverMatch = /\bProxyServer\s+REG_SZ\s+(.+?)\s*$/im.exec(stdout);
  const rawServer = serverMatch?.[1]?.trim();
  if (!rawServer) return null;

  if (!rawServer.includes('=')) {
    return normalizeProxyUrl(rawServer) || null;
  }

  const byProto = new Map<string, string>();
  for (const entry of rawServer.split(';')) {
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const proto = entry.slice(0, eq).trim().toLowerCase();
    const target = entry.slice(eq + 1).trim();
    if (proto && target) byProto.set(proto, target);
  }
  const httpsTarget = byProto.get('https');
  if (httpsTarget) {
    const url = normalizeProxyUrl(`http://${httpsTarget.replace(/^https?:\/\//i, '')}`);
    if (url) return url;
  }
  const httpTarget = byProto.get('http');
  if (httpTarget) {
    const url = normalizeProxyUrl(`http://${httpTarget.replace(/^https?:\/\//i, '')}`);
    if (url) return url;
  }
  const socksTarget = byProto.get('socks');
  if (socksTarget) {
    const url = normalizeProxyUrl(`socks5://${socksTarget.replace(/^socks\d?:\/\//i, '')}`);
    if (url) return url;
  }
  return null;
}

/**
 * Prepends the self-contained proxy bootstrap IIFE to `dist/main.js`,
 * preserving any leading `#!` shebang or `"use strict";` directive.
 */
export function prependProxyBootstrapToMain(source: string): string {
  if (source.includes(NETWORK_PROXY_MARKER)) return source;
  const snippet = buildMainProcessProxyBootstrapSnippet();
  const shebangMatch = /^#![^\n]*\n/.exec(source);
  if (shebangMatch) {
    return `${shebangMatch[0]}${snippet}\n${source.slice(shebangMatch[0].length)}`;
  }
  const strictMatch = /^(['"])use strict\1;?\s*\n/.exec(source);
  if (strictMatch) {
    return `${strictMatch[0]}${snippet}\n${source.slice(strictMatch[0].length)}`;
  }
  return `${snippet}\n${source}`;
}

export function buildMainProcessProxyBootstrapSnippet(): string {
  return `/* gravmate:network-proxy:start */
;(function __haBootstrapNetworkProxy__() {
  try {
    if (globalThis.${NETWORK_PROXY_MARKER}) return;
    globalThis.${NETWORK_PROXY_MARKER} = true;
    const fsMod = require('node:fs');
    const osMod = require('node:os');
    const pathMod = require('node:path');
    const cpMod = require('node:child_process');
    const electronMod = require('electron');

    const VALID_MODES = new Set(['system', 'custom', 'off']);
    const VALID_PROTOCOLS = new Set(['http:', 'https:', 'socks:', 'socks4:', 'socks5:', 'socks5h:']);

    function getGravMateHome() {
      return process.env.GRAVMATE_HOME_DIR || pathMod.join(osMod.homedir(), '.gravmate');
    }

    function getProxyConfigPath() {
      return pathMod.join(getGravMateHome(), 'network-proxy.json');
    }

    function normalizeProxyUrl(raw) {
      if (typeof raw !== 'string') return '';
      let trimmed = raw.trim();
      if (!trimmed) return '';
      if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\\/\\//.test(trimmed)) {
        trimmed = 'http://' + trimmed;
      }
      try {
        const parsed = new URL(trimmed);
        if (!VALID_PROTOCOLS.has(parsed.protocol) || !parsed.hostname) return '';
        return parsed.toString().replace(/\\/$/, '');
      } catch (_) {
        return '';
      }
    }

    function mergeNoProxy(existing) {
      const required = ['127.0.0.1', 'localhost', '::1'];
      const items = [];
      const seen = new Set();
      const add = (v) => {
        const clean = String(v || '').trim();
        if (!clean) return;
        const k = clean.toLowerCase();
        if (seen.has(k)) return;
        seen.add(k);
        items.push(clean);
      };
      if (typeof existing === 'string') {
        for (const p of existing.split(',')) add(p);
      }
      for (const r of required) add(r);
      return items.join(',');
    }

    function parseMacScutil(stdout) {
      if (!stdout) return null;
      const map = new Map();
      for (const line of stdout.split(/\\r?\\n/)) {
        const m = /^\\s*([A-Za-z0-9_]+)\\s*:\\s*(.+?)\\s*$/.exec(line);
        if (m && m[1]) map.set(m[1], m[2]);
      }
      if (map.get('HTTPSEnable') === '1' && map.get('HTTPSProxy') && map.get('HTTPSPort')) {
        const u = normalizeProxyUrl('http://' + map.get('HTTPSProxy') + ':' + map.get('HTTPSPort'));
        if (u) return u;
      }
      if (map.get('HTTPEnable') === '1' && map.get('HTTPProxy') && map.get('HTTPPort')) {
        const u = normalizeProxyUrl('http://' + map.get('HTTPProxy') + ':' + map.get('HTTPPort'));
        if (u) return u;
      }
      if (map.get('SOCKSEnable') === '1' && map.get('SOCKSProxy') && map.get('SOCKSPort')) {
        const u = normalizeProxyUrl('socks5://' + map.get('SOCKSProxy') + ':' + map.get('SOCKSPort'));
        if (u) return u;
      }
      return null;
    }

    function parseWinReg(stdout) {
      if (!stdout) return null;
      const em = /\\bProxyEnable\\s+REG_DWORD\\s+(0x[0-9a-f]+|\\d+)/i.exec(stdout);
      if (!em) return null;
      const en = Number.parseInt(em[1], em[1].toLowerCase().startsWith('0x') ? 16 : 10);
      if (en !== 1) return null;
      const sm = /\\bProxyServer\\s+REG_SZ\\s+(.+?)\\s*$/im.exec(stdout);
      const raw = sm && sm[1] ? sm[1].trim() : '';
      if (!raw) return null;
      if (!raw.includes('=')) return normalizeProxyUrl(raw) || null;
      const map = new Map();
      for (const entry of raw.split(';')) {
        const eq = entry.indexOf('=');
        if (eq <= 0) continue;
        map.set(entry.slice(0, eq).trim().toLowerCase(), entry.slice(eq + 1).trim());
      }
      for (const [k, scheme] of [['https', 'http://'], ['http', 'http://'], ['socks', 'socks5://']]) {
        const target = map.get(k);
        if (target) {
          const u = normalizeProxyUrl(scheme + target.replace(/^[a-z0-9]+:\\/\\//i, ''));
          if (u) return u;
        }
      }
      return null;
    }

    function detectSystemProxy() {
      try {
        if (process.platform === 'darwin') {
          const out = cpMod.execFileSync('/usr/sbin/scutil', ['--proxy'], {
            encoding: 'utf8',
            timeout: 600,
            stdio: ['ignore', 'pipe', 'ignore'],
          });
          return parseMacScutil(out);
        }
        if (process.platform === 'win32') {
          const out = cpMod.execFileSync(
            'reg',
            ['query', 'HKCU\\\\Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Internet Settings'],
            { encoding: 'utf8', timeout: 600, stdio: ['ignore', 'pipe', 'ignore'] },
          );
          return parseWinReg(out);
        }
        const envProxy =
          process.env.HTTPS_PROXY ||
          process.env.https_proxy ||
          process.env.HTTP_PROXY ||
          process.env.http_proxy ||
          process.env.ALL_PROXY ||
          process.env.all_proxy ||
          '';
        return normalizeProxyUrl(envProxy) || null;
      } catch (_) {
        return null;
      }
    }

    function readProxyConfig() {
      try {
        const p = getProxyConfigPath();
        if (!fsMod.existsSync(p)) return { mode: 'system', customUrl: '' };
        const parsed = JSON.parse(fsMod.readFileSync(p, 'utf8'));
        const mode = VALID_MODES.has(parsed && parsed.mode) ? parsed.mode : 'system';
        const customUrl = normalizeProxyUrl(parsed && parsed.customUrl);
        return { mode, customUrl };
      } catch (_) {
        return { mode: 'system', customUrl: '' };
      }
    }

    function writeProxyConfig(next) {
      const mode = VALID_MODES.has(next && next.mode) ? next.mode : 'system';
      const customUrl = normalizeProxyUrl(next && next.customUrl);
      const clean = { mode, customUrl };
      try {
        fsMod.mkdirSync(getGravMateHome(), { recursive: true });
        fsMod.writeFileSync(getProxyConfigPath(), JSON.stringify(clean, null, 2), 'utf8');
      } catch (_) {}
      return clean;
    }

    const startupCfg = readProxyConfig();
    const startupDetected = detectSystemProxy();
    let appliedProxy = '';

    if (startupCfg.mode === 'custom' && startupCfg.customUrl) {
      appliedProxy = startupCfg.customUrl;
    } else if (startupCfg.mode === 'system') {
      const existingEnv = normalizeProxyUrl(
        process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '',
      );
      appliedProxy = existingEnv || startupDetected || '';
    }

    if (appliedProxy) {
      process.env.HTTP_PROXY = appliedProxy;
      process.env.http_proxy = appliedProxy;
      process.env.HTTPS_PROXY = appliedProxy;
      process.env.https_proxy = appliedProxy;
      const mergedNoProxy = mergeNoProxy(process.env.NO_PROXY || process.env.no_proxy);
      process.env.NO_PROXY = mergedNoProxy;
      process.env.no_proxy = mergedNoProxy;

      if (electronMod && electronMod.app && electronMod.app.commandLine) {
        try {
          electronMod.app.commandLine.appendSwitch('disable-quic');
          if (startupCfg.mode === 'custom') {
            electronMod.app.commandLine.appendSwitch('proxy-server', appliedProxy);
            electronMod.app.commandLine.appendSwitch('proxy-bypass-list', '127.0.0.1;localhost;::1;<local>');
          }
        } catch (_) {}
      }
    }

    globalThis.__GRAVMATE_NETWORK_PROXY_STATE__ = {
      appliedProxy,
      startupMode: startupCfg.mode,
      startupDetected: startupDetected || '',
    };
  } catch (_) {}
})();
/* gravmate:network-proxy:end */`;
}
