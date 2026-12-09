const repository = 'DDiabolous/gravmate';
const latestEndpoint = `https://github.com/${repository}/releases/latest`;
const releaseTagPathPattern = new RegExp(`^/${repository}/releases/tag/([^/?#]+)$`, 'i');
const versionPattern = /^(?:v)?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function extractTagFromUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl, latestEndpoint);
    if (parsed.origin !== 'https://github.com') return null;
    const match = releaseTagPathPattern.exec(parsed.pathname);
    return match ? decodeURIComponent(match[1]!) : null;
  } catch {
    return null;
  }
}

export async function checkForDesktopUpdate(currentVersion: string, request = fetch) {
  const current = versionPattern.exec(currentVersion);
  if (!current) throw new Error('无法识别当前 GravMate 版本。');

  let response: Response;
  try {
    response = await request(latestEndpoint, {
      headers: { Accept: 'text/html', 'User-Agent': `GravMate/${currentVersion}` },
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new Error('无法连接 GitHub，请检查网络后重试。');
  }
  response.body?.cancel().catch(() => {});

  if (response.status === 403 || response.status === 429) {
    throw new Error('GitHub 暂时限制更新请求，请稍后重试。');
  }
  const isRedirect = response.status >= 300 && response.status < 400;
  if (!isRedirect && !response.ok) {
    throw new Error('暂时无法获取 GitHub 发布信息，请稍后重试。');
  }

  const targetUrl = response.headers.get('location') || response.url;
  const tag = targetUrl ? extractTagFromUrl(targetUrl) : null;
  const latest = tag ? versionPattern.exec(tag) : null;
  if (!tag || !latest) throw new Error('无法识别 GitHub 发布版本。');
  const parts = latest.slice(1);
  const firstChange = parts.findIndex((part, index) => part !== current[index + 1]);

  return {
    latestVersion: parts.join('.'),
    updateAvailable: firstChange !== -1 && BigInt(parts[firstChange]!) > BigInt(current[firstChange + 1]!),
    releaseUrl: `https://github.com/${repository}/releases/tag/${tag}`,
  };
}
