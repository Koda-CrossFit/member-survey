// Builds the two picture files the page links to:
//   assets/apple-touch-icon.png  180x180 home-screen icon (the KX mark on navy)
//   assets/og.png                1200x630 link-preview card for texts, email and social
// Run from anywhere: node tools/build_assets.js
// Uses the puppeteer already installed in the hyrox_pdf folder that sits beside this one.
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const puppeteer = require(path.resolve(ROOT, '..', 'hyrox_pdf', 'node_modules', 'puppeteer'));

// Official KX mark outline (viewBox 0 0 1961 1078). Never redraw it by hand.
const KX = 'M0 0h316l539 539-539 539H0l539-539zM566 0h316l381 381 382-381h316l-540 539 540 539h-316l-382-381-381 381H566l540-539z';
const NAVY = '#0C1A2B';
const GOLD = '#CFB987';

const icon = `<!doctype html><html><body style="margin:0;background:${NAVY}">
<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><rect width="180" height="180" fill="${NAVY}"/>
<path fill="#fff" transform="translate(32 59.3) scale(0.0592)" d="${KX}"/></svg></body></html>`;

const og = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Montserrat:wght@500;600;700&display=swap" rel="stylesheet">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { width: 1200px; height: 630px; overflow: hidden; position: relative; color: #fff; font-family: 'Montserrat', sans-serif;
         background: linear-gradient(135deg, ${NAVY} 0%, #14263B 55%, #33475C 100%); }
  .bg { position: absolute; right: -90px; bottom: -70px; width: 760px; opacity: .07; }
  .wrap { position: absolute; left: 80px; top: 72px; right: 80px; }
  .top { display: flex; align-items: center; gap: 18px; font-size: 22px; font-weight: 700; letter-spacing: .14em; }
  .top svg { width: 60px; }
  .kicker { margin-top: 74px; font-size: 24px; font-weight: 700; letter-spacing: .2em; text-transform: uppercase; color: ${GOLD}; }
  h1 { font-family: 'Bebas Neue', sans-serif; font-weight: 400; font-size: 168px; line-height: .92; letter-spacing: -.01em; margin-top: 10px; }
  .sub { margin-top: 22px; font-size: 30px; font-weight: 500; color: rgba(255,255,255,.86); white-space: nowrap; }
  .rule { position: absolute; left: 0; right: 0; bottom: 0; height: 12px; background: ${GOLD}; }
</style></head><body>
  <svg class="bg" viewBox="0 0 1961 1078"><path fill="#fff" d="${KX}"/></svg>
  <div class="wrap">
    <div class="top"><svg viewBox="0 0 1961 1078"><path fill="#fff" d="${KX}"/></svg>KODA CROSSFIT IRON VIEW</div>
    <div class="kicker">Year-end check-in</div>
    <h1>2026 Member Survey</h1>
    <div class="sub">Tell us what's working and what you want to see in 2027.</div>
  </div>
  <div class="rule"></div>
</body></html>`;

// Pages load from temp files (setContent stalls in this puppeteer build).
async function render(page, html, name, shot) {
  const tmp = path.join(os.tmpdir(), 'koda-member-survey-' + name);
  fs.writeFileSync(tmp, html);
  await page.goto('file:///' + tmp.replace(/\\/g, '/'), { waitUntil: 'networkidle0', timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot(shot);
  fs.unlinkSync(tmp);
}

(async () => {
  fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
  const browser = await puppeteer.launch({ headless: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: 180, height: 180 });
  await render(page, icon, 'icon.html', { path: path.join(ROOT, 'assets/apple-touch-icon.png'), clip: { x: 0, y: 0, width: 180, height: 180 } });
  await page.setViewport({ width: 1200, height: 630 });
  await render(page, og, 'og.html', { path: path.join(ROOT, 'assets/og.png'), clip: { x: 0, y: 0, width: 1200, height: 630 } });
  await browser.close();
  console.log('wrote assets/apple-touch-icon.png and assets/og.png');
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
