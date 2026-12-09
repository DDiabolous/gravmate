import assert from 'node:assert/strict';
import test from 'node:test';
import { checkForDesktopUpdate } from '../../desktop/src/updates.ts';

const releaseRedirect = (tag: string) => async () =>
  new Response(null, {
    status: 302,
    headers: { location: `https://github.com/DDiabolous/gravmate/releases/tag/${tag}` },
  });

test('desktop updates compare version numbers and link to the matching release', async () => {
  assert.deepEqual(await checkForDesktopUpdate('1.9.10', releaseRedirect('v1.10.2')), {
    latestVersion: '1.10.2',
    updateAvailable: true,
    releaseUrl: 'https://github.com/DDiabolous/gravmate/releases/tag/v1.10.2',
  });
  assert.equal((await checkForDesktopUpdate('1.10.2', releaseRedirect('v1.10.2'))).updateAvailable, false);
  assert.equal((await checkForDesktopUpdate('2.0.0', releaseRedirect('v1.10.2'))).updateAvailable, false);

  // Also works with relative Location headers
  const relativeRedirect = async () =>
    new Response(null, {
      status: 302,
      headers: { location: '/DDiabolous/gravmate/releases/tag/v1.11.0' },
    });
  assert.equal((await checkForDesktopUpdate('1.10.2', relativeRedirect)).latestVersion, '1.11.0');
});

test('desktop updates distinguish unavailable releases from failed requests', async () => {
  await assert.rejects(checkForDesktopUpdate('1.0.0', releaseRedirect('v1.1.0-beta')), /无法识别 GitHub 发布版本/);
  await assert.rejects(
    checkForDesktopUpdate('1.0.0', async () =>
      new Response(null, { status: 302, headers: { location: 'https://example.com/DDiabolous/gravmate/releases/tag/v1.2.0' } }),
    ),
    /无法识别 GitHub 发布版本/,
  );
  await assert.rejects(
    checkForDesktopUpdate('1.0.0', async () => new Response(null, { status: 500 })),
    /暂时无法获取 GitHub 发布信息/,
  );
  await assert.rejects(checkForDesktopUpdate('1.0.0', async () => new Response(null, { status: 429 })), /限制更新请求/);
  await assert.rejects(checkForDesktopUpdate('1.0.0', async () => {
    throw new Error('offline');
  }), /无法连接 GitHub/);
});
