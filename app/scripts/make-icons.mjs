// 직접 그린 종 모양 아이콘을 PNG로 만든다. 그림을 바꿀 때만 실행한다: node scripts/make-icons.mjs
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

/** scale은 종의 크기다. maskable은 가장자리가 잘리므로 가운데 80% 안에 들어가게 줄인다 */
const bell = (scale) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%" style="display:block">
  <rect width="100" height="100" fill="#1d2642"/>
  <g transform="translate(50 50) scale(${scale}) translate(-50 -50)">
    <path d="M42 21a8 8 0 0 1 16 0" fill="none" stroke="#c4a463" stroke-width="5"/>
    <path d="M28 80c2-12 2-24 3-36 1-15 8-24 19-24s18 9 19 24c1 12 1 24 3 36z" fill="#c4a463"/>
    <path d="M25 80h50v6H25z" fill="#c4a463"/>
    <path d="M32 40h36M30.5 66h39" stroke="#1d2642" stroke-width="2.5"/>
    <circle cx="50" cy="53" r="6" fill="none" stroke="#1d2642" stroke-width="2.5"/>
  </g>
</svg>`;

const browser = await chromium.launch();
for (const [name, size, scale] of [
  ['icon-192', 192, 0.92],
  ['icon-512', 512, 0.92],
  ['maskable-512', 512, 0.72],
  ['apple-180', 180, 0.85],
]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0">${bell(scale)}</body>`);
  await page.screenshot({
    path: fileURLToPath(new URL(`../public/icons/${name}.png`, import.meta.url)),
  });
  await page.close();
}
await browser.close();
