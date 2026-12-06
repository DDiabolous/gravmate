const repository = 'DDiabolous/gravmate';
const latestEndpoint = `https://api.github.com/repos/${repository}/releases/latest`;
const versionPattern = /^(?:v)?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export async function checkForDesktopUpdate(currentVersion: string, request = fetch) {
  const current = versionPattern.exec(currentVersion);
  if (!current) throw new Error('无法识别当前 GravMate 版本。');

  let response: Response;
  try {
    response = await request(latestEndpoint, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': `GravMate/${currentVersion}` },
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new Error('无法连接 GitHub，请检查网络后重试。');
  }
  if (response.status === 403 || response.status === 429) {
    throw new Error('GitHub 暂时限制更新请求，请稍后重试。');
  }
  if (!response.ok) throw new Error('暂时无法获取 GitHub 发布信息，请稍后重试。');

  let release: { tag_name?: unknown } | null;
  try {
    release = await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('无法读取 GitHub 发布信息，请稍后重试。');
    throw new Error('读取 GitHub 发布信息失败，请检查网络后重试。');
  }

  const tag = release?.tag_name;
  const latest = typeof tag === 'string' ? versionPattern.exec(tag) : null;
  if (!latest) throw new Error('无法识别 GitHub 发布版本。');
  const parts = latest.slice(1);
  const firstChange = parts.findIndex((part, index) => part !== current[index + 1]);

  return {
    latestVersion: parts.join('.'),
    updateAvailable: firstChange !== -1 && BigInt(parts[firstChange]!) > BigInt(current[firstChange + 1]!),
    releaseUrl: `https://github.com/${repository}/releases/tag/${tag}`,
  };
}
