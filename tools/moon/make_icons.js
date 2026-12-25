// The Moon（moon/）のアイコンと SNS 用の画像を、アプリの描画から作る。
// リポジトリの一番上で `python3 -m http.server 8099` を動かしてから: node tools/moon/make_icons.js
const { chromium } = require('playwright');
const path = require('path');
const out = path.join(__dirname, '../../moon/icons/');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1000, height: 1000 } });
  await p.addInitScript(() => { localStorage.setItem('uniiqcode-moon-seeing', '"off"'); localStorage.setItem('uniiqcode-moon-color', '"gray"'); });
  await p.goto('http://localhost:8099/moon/?t=2026-12-16T18:00:00%2B09:00&lat=35.68&lon=139.77');
  await p.waitForFunction(() => document.getElementById('message').hidden);
  await p.waitForTimeout(1500);
  const moon = 'data:image/png;base64,' + (await p.screenshot()).toString('base64');
  const shot = async (name, w, h, html) => {
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(`<style>body{margin:0;background:#000;overflow:hidden}img{position:absolute}</style>${html}`);
    await p.waitForTimeout(200);
    await p.screenshot({ path: out + name });
  };
  // 月の直径は画像の 96%。fill = アイコンの辺に対する画像の大きさ
  const icon = (name, s, fill) => shot(name, s, s,
    `<img src="${moon}" style="width:${s * fill}px;left:${s * (1 - fill) / 2}px;top:${s * (1 - fill) / 2}px">`);
  await icon('icon-512.png', 512, 0.9);
  await icon('icon-192.png', 192, 0.9);
  await icon('apple-touch-icon.png', 180, 0.9);
  await icon('icon-maskable-512.png', 512, 0.78);
  await icon('favicon-32.png', 32, 1.04);
  await shot('og-image.png', 1200, 630, `<img src="${moon}" style="width:600px;left:560px;top:15px">
    <div style="position:absolute;left:84px;top:262px;color:#e4e4e4;font:300 76px Inter,Helvetica,Arial,sans-serif">The Moon</div>`);
  await b.close();
})();
