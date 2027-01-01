#!/usr/bin/env node
// Captures 16 mock-demo screenshots, looping README preview GIF, and <= 9 MB H.264 walkthrough MP4.
// Strictly serves demo/public/ locally on 127.0.0.1 (synthetic mock data ONLY — never connects to a router).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const REPO = path.resolve(import.meta.dirname, '..');
const PUB = path.join(REPO, 'demo', 'public');
const MEDIA = path.join(REPO, 'docs', 'media', 'v2');
const TMP = path.join(REPO, '.lktmp-media');
const MP4_OUT = path.join(REPO, 'lookout-mxv-v2.0.0-demo.mp4');
const GIF_OUT = path.join(MEDIA, 'demo-preview.gif');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
};

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      let target = path.join(PUB, decodeURIComponent(urlPath));
      if (urlPath.endsWith('/')) target = path.join(target, 'index.html');
      if (!target.startsWith(PUB)) { res.writeHead(403); res.end('forbidden'); return; }
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        // SPA fallback (except missing files with asset extensions)
        if (/\.[a-z0-9]{2,5}$/i.test(urlPath)) { res.writeHead(404); res.end('not found'); return; }
        target = path.join(PUB, 'index.html');
      }
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function waitIdle(page, ms = 750) {
  await page.waitForTimeout(ms);
}

async function main() {
  fs.mkdirSync(MEDIA, { recursive: true });
  fs.mkdirSync(TMP, { recursive: true });
  const srv = await startServer();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const pageErrors = [];
    const wireErrors = (p, label) => {
      p.on('pageerror', err => {
        const msg = `[${label} pageerror] ${err.message}`;
        console.warn(msg);
        pageErrors.push(msg);
      });
    };
    const shotNames = [];
    const snap = async (p, file) => {
      await p.screenshot({ path: path.join(MEDIA, file) });
      shotNames.push(file);
    };

    // --- Desktop screenshots (1440x900) ---
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    wireErrors(page, 'desktop');

    await page.goto(`${base}/#overview`, { waitUntil: 'networkidle' });
    await waitIdle(page, 1600);
    await snap(page, 'dashboard.png');

    await page.goto(`${base}/#devices`, { waitUntil: 'networkidle' });
    await waitIdle(page, 1000);
    await snap(page, 'devices.png');

    await page.goto(`${base}/#devices/02:11:22:33:44:01`, { waitUntil: 'networkidle' });
    await waitIdle(page, 1200);
    await snap(page, 'device-detail-charts.png');

    // Per-device Applications tab (blocking)
    const appsBtn = page.locator('#detail [data-devtab="apps"]');
    if (await appsBtn.count()) { await appsBtn.first().click(); await waitIdle(page, 900); }
    await snap(page, 'per-device-blocking.png');

    await page.goto(`${base}/#tools/appblock`, { waitUntil: 'networkidle' });
    await waitIdle(page, 1000);
    await snap(page, 'app-blocker.png');

    await page.goto(`${base}/#network/topology`, { waitUntil: 'networkidle' });
    await waitIdle(page, 1000);
    await snap(page, 'topology.png');

    await page.goto(`${base}/#tools/channels`, { waitUntil: 'networkidle' });
    await waitIdle(page, 1000);
    await snap(page, 'channel-analysis.png');

    await page.goto(`${base}/#tools/vpn`, { waitUntil: 'networkidle' });
    await waitIdle(page, 1200);
    await snap(page, 'vpn.png');

    await page.goto(`${base}/#activity/map`, { waitUntil: 'networkidle' });
    await waitIdle(page, 1400);
    await snap(page, 'map.png');

    await page.goto(`${base}/#activity/insights`, { waitUntil: 'networkidle' });
    await waitIdle(page, 1200);
    await snap(page, 'insights.png');

    await page.goto(`${base}/#tools/processes`, { waitUntil: 'networkidle' });
    await waitIdle(page, 1100);
    await snap(page, 'perf.png');

    await page.goto(`${base}/#system/interfaces`, { waitUntil: 'networkidle' });
    await waitIdle(page, 1000);
    await snap(page, 'interfaces-dns.png');

    // Customize modal on Dashboard
    await page.goto(`${base}/#overview`, { waitUntil: 'networkidle' });
    await waitIdle(page, 900);
    const custBtn = page.locator('#v2CustomizeBtn');
    if (await custBtn.count()) { await custBtn.click(); await waitIdle(page, 600); }
    await snap(page, 'customize-modal.png');
    await page.keyboard.press('Escape');
    await waitIdle(page, 300);

    // Dark + Forest/Emerald theme screenshot
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
      document.documentElement.dataset.preset = 'forest';
      document.documentElement.dataset.accent = 'forest';
    });
    await waitIdle(page, 700);
    await snap(page, 'dark-mode.png');
    await ctx.close();

    // --- Mobile screenshots (390x844) ---
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const mp = await mctx.newPage();
    wireErrors(mp, 'mobile');
    await mp.goto(`${base}/#tools/vpn`, { waitUntil: 'networkidle' });
    await waitIdle(mp, 1200);
    await snap(mp, 'mobile-vpn.png');

    await mp.goto(`${base}/#devices`, { waitUntil: 'networkidle' });
    await waitIdle(mp, 1000);
    await snap(mp, 'mobile-devices.png');
    await mctx.close();

    // Verify all 16 screenshots are unique (catch broken SPA navigation or blank stalls!)
    const seenHash = new Map();
    const dupes = [];
    for (const f of shotNames) {
      const h = crypto.createHash('sha256').update(fs.readFileSync(path.join(MEDIA, f))).digest('hex');
      if (seenHash.has(h)) dupes.push(`${f} === ${seenHash.get(h)}`);
      else seenHash.set(h, f);
    }
    if (dupes.length) {
      throw new Error(`Duplicate screenshots detected: ${dupes.join('; ')}`);
    }
    if (pageErrors.length) {
      console.warn(`Total page errors (${pageErrors.length}):\n${pageErrors.join('\n')}`);
      throw new Error(`Aborting media publish due to ${pageErrors.length} page error(s)`);
    }

    // --- Walkthrough video (1280x720, ~32-40s) ---
    const vctx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: { dir: TMP, size: { width: 1280, height: 720 } },
    });
    const vp = await vctx.newPage();
    wireErrors(vp, 'video');
    await vp.goto(`${base}/#overview`, { waitUntil: 'networkidle' });
    await waitIdle(vp, 2600);
    await vp.goto(`${base}/#devices`, { waitUntil: 'networkidle' });
    await waitIdle(vp, 2200);
    await vp.goto(`${base}/#devices/02:11:22:33:44:01`, { waitUntil: 'networkidle' });
    await waitIdle(vp, 2800);
    await vp.goto(`${base}/#tools/appblock`, { waitUntil: 'networkidle' });
    await waitIdle(vp, 2500);
    await vp.goto(`${base}/#network/topology`, { waitUntil: 'networkidle' });
    await waitIdle(vp, 2600);
    await vp.goto(`${base}/#tools/vpn`, { waitUntil: 'networkidle' });
    await waitIdle(vp, 2600);
    await vp.goto(`${base}/#overview`, { waitUntil: 'networkidle' });
    await waitIdle(vp, 1600);
    if (await vp.locator('#v2CustomizeBtn').count()) {
      await vp.locator('#v2CustomizeBtn').click();
      await waitIdle(vp, 1800);
      await vp.keyboard.press('Escape');
    }
    await vp.evaluate(() => {
      document.documentElement.dataset.preset = 'forest';
      document.documentElement.dataset.theme = 'dark';
    });
    await waitIdle(vp, 2200);
    await vp.goto(`${base}/v1.0.6/`, { waitUntil: 'networkidle' });
    await waitIdle(vp, 2000);
    await vp.goto(`${base}/`, { waitUntil: 'networkidle' });
    await waitIdle(vp, 1800);

    const videoPath = await vp.video().path();
    await vctx.close();

    // Encode <= 9.5 MB H.264 MP4 + short looping GIF preview <= 10 MB
    let crf = 28;
    for (let attempt = 0; attempt < 3; attempt++) {
      execFileSync('ffmpeg', [
        '-y', '-i', videoPath,
        '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart', '-an', MP4_OUT,
      ], { stdio: 'inherit' });
      if (fs.statSync(MP4_OUT).size <= 9.5 * 1024 * 1024) break;
      crf += 4;
    }
    const gifTries = [
      { dur: 14, fps: 8, width: 880, colors: 96 },
      { dur: 12, fps: 6, width: 760, colors: 72 },
      { dur: 10, fps: 5, width: 640, colors: 56 },
    ];
    for (const g of gifTries) {
      execFileSync('ffmpeg', [
        '-y', '-i', videoPath, '-t', String(g.dur),
        '-vf', `fps=${g.fps},scale=${g.width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=${g.colors}[p];[s1][p]paletteuse=dither=bayer`,
        GIF_OUT,
      ], { stdio: 'inherit' });
      if (fs.statSync(GIF_OUT).size <= 10 * 1024 * 1024) break;
    }

    const mp4Mb = fs.statSync(MP4_OUT).size / (1024 * 1024);
    const gifMb = fs.statSync(GIF_OUT).size / (1024 * 1024);
    console.log(`Captured 16 screenshots, MP4 (${mp4Mb.toFixed(2)} MB), GIF (${gifMb.toFixed(2)} MB)`);
    if (mp4Mb > 10 || gifMb > 10) throw new Error(`Media exceeds 10 MB cap: mp4=${mp4Mb.toFixed(2)}MB gif=${gifMb.toFixed(2)}MB`);
  } finally {
    await browser.close();
    srv.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
}

main().catch(err => { console.error(err); process.exit(1); });
