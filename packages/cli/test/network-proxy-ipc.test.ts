import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildMainProcessProxyBootstrapSnippet,
  mergeNoProxyList,
  NETWORK_PROXY_MARKER,
  normalizeProxyUrl,
  parseMacScutilProxyOutput,
  parseWindowsRegProxyOutput,
  prependProxyBootstrapToMain,
} from '../src/network-proxy-ipc.ts';

test('parseMacScutilProxyOutput parses HTTPS/HTTP/SOCKS proxies cleanly', () => {
  const scutilBoth = `<dictionary> {
  HTTPEnable : 1
  HTTPPort : 7897
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 7897
  HTTPSProxy : 127.0.0.1
  SOCKSEnable : 1
  SOCKSPort : 7897
  SOCKSProxy : 127.0.0.1
}`;
  assert.equal(parseMacScutilProxyOutput(scutilBoth), 'http://127.0.0.1:7897');

  const scutilSocksOnly = `<dictionary> {
  HTTPEnable : 0
  HTTPSEnable : 0
  SOCKSEnable : 1
  SOCKSPort : 1080
  SOCKSProxy : 127.0.0.1
}`;
  assert.equal(parseMacScutilProxyOutput(scutilSocksOnly), 'socks5://127.0.0.1:1080');

  const scutilOff = `<dictionary> {
  HTTPEnable : 0
  HTTPSEnable : 0
  SOCKSEnable : 0
}`;
  assert.equal(parseMacScutilProxyOutput(scutilOff), null);
});

test('parseWindowsRegProxyOutput parses enabled and disabled registry output', () => {
  const simple = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    127.0.0.1:7890
`;
  assert.equal(parseWindowsRegProxyOutput(simple), 'http://127.0.0.1:7890');

  const multi = `
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    http=127.0.0.1:7890;https=127.0.0.1:7891;socks=127.0.0.1:7892
`;
  assert.equal(parseWindowsRegProxyOutput(multi), 'http://127.0.0.1:7891');

  const disabled = `
    ProxyEnable    REG_DWORD    0x0
    ProxyServer    REG_SZ    127.0.0.1:7890
`;
  assert.equal(parseWindowsRegProxyOutput(disabled), null);
});

test('normalizeProxyUrl and mergeNoProxyList sanitize values and protect loopback', () => {
  assert.equal(normalizeProxyUrl('127.0.0.1:7890'), 'http://127.0.0.1:7890');
  assert.equal(normalizeProxyUrl('socks5://127.0.0.1:1080/'), 'socks5://127.0.0.1:1080');
  assert.equal(normalizeProxyUrl('javascript:alert(1)'), '');
  assert.equal(normalizeProxyUrl(''), '');

  assert.equal(mergeNoProxyList(undefined), '127.0.0.1,localhost,::1');
  assert.equal(mergeNoProxyList('*.local, localhost , 10.0.0.0/8'), '*.local,localhost,10.0.0.0/8,127.0.0.1,::1');
});

test('prependProxyBootstrapToMain produces valid JS, preserves use strict, and is idempotent', () => {
  const snippet = buildMainProcessProxyBootstrapSnippet();
  assert.doesNotThrow(() => new Function(snippet));
  assert.ok(snippet.includes('network-proxy.json'));
  assert.ok(snippet.includes('disable-quic'));

  const original = '"use strict";\nconst electron = require("electron");\n';
  const once = prependProxyBootstrapToMain(original);
  assert.ok(once.startsWith('"use strict";\n'));
  assert.ok(once.includes(NETWORK_PROXY_MARKER));
  assert.ok(once.indexOf(NETWORK_PROXY_MARKER) < once.indexOf('const electron = require("electron")'));
  assert.equal(prependProxyBootstrapToMain(once), once);
});
