#!/usr/bin/env node
/**
 * One-click exporter: renders docs/promo.html into a GitHub-README-ready 1080p/720p H.264 MP4.
 *
 * Prerequisites:
 *   npm install -D playwright   (or npx playwright)
 *   brew install ffmpeg         (macOS) / apt install ffmpeg (Linux)
 *
 * Usage:
 *   node scripts/export-promo-mp4.mjs                 # Chinese (default) -> .tmp/gravmate-promo-zh.mp4
 *   node scripts/export-promo-mp4.mjs --lang en       # English           -> .tmp/gravmate-promo-en.mp4
 *   node scripts/export-promo-mp4.mjs --fps 30        # Custom FPS (default 30)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};

const LANG = getArg('--lang', 'zh') === 'en' ? 'en' : 'zh';
const WIDTH = Number(getArg('--width', '1280'));
const HEIGHT = Number(getArg('--height', '720'));
const OUT_DIR = path.join(ROOT, '.tmp');
const OUT_MP4 = path.join(OUT_DIR, `gravmate-promo-${LANG}.mp4`);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const filePath = path.join(ROOT, decodeURIComponent(urlPath));
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function main() {
  // Check ffmpeg
  const ffCheck = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (ffCheck.status !== 0) {
    console.error('❌ 未检测到 ffmpeg，请先安装：brew install ffmpeg');
    process.exit(1);
  }

  // Load Playwright
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    console.error('❌ 未检测到 playwright，请先安装：npm install -D playwright && npx playwright install chromium');
    process.exit(1);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const rawVideoDir = path.join(OUT_DIR, 'promo-raw-video');
  fs.mkdirSync(rawVideoDir, { recursive: true });

  const { server, port } = await startStaticServer();
  const url = `http://127.0.0.1:${port}/docs/promo.html?clean=1&autoplay=1&lang=${LANG}`;
  console.log(`🎬 正在录制 GravMate 宣传片 (${LANG.toUpperCase()}, ${WIDTH}x${HEIGHT})...`);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    recordVideo: { dir: rawVideoDir, size: { width: WIDTH, height: HEIGHT } },
  });
  const page = await context.newPage();

  await page.goto(url, { waitUntil: 'networkidle' });
  // Wait for full 67s playback + 1.2s tail hold
  await page.waitForFunction(() => window.__PROMO__ && !window.__PROMO__.isPlaying(), null, {
    timeout: 90_000,
  });
  await page.waitForTimeout(1200);

  const videoPath = await page.video().path();
  await context.close();
  await browser.close();
  server.close();

  console.log('⚙️  正在使用 ffmpeg 转码为 GitHub README 兼容的 H.264 MP4...');
  const conv = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-i', videoPath,
      '-c:v', 'libx264',
      '-preset', 'slow',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      OUT_MP4,
    ],
    { stdio: 'inherit' },
  );

  if (conv.status !== 0) {
    console.error('❌ ffmpeg 转码失败');
    process.exit(1);
  }

  console.log(`\n✅ 导出成功：${OUT_MP4}`);
  console.log('👉 下一步：将该 MP4 拖入 GitHub 任意 Issue 输入框获取 https://github.com/user-attachments/assets/... 链接，粘贴到 README.md 即可在线播放！');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
