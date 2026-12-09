// 產生 PWA／favicon 圖示：node scripts/make-icons.mjs
import { writeFile } from "node:fs/promises";
import sharp from "sharp";

const shield = (scale, dx, dy) => `
  <g transform="translate(${dx} ${dy}) scale(${scale})">
    <path d="M16 2.5 4.5 7v8.2c0 7.1 4.9 12.6 11.5 14.3 6.6-1.7 11.5-7.2 11.5-14.3V7L16 2.5Z" fill="#fff"/>
    <path d="M10.5 16.2 14.4 20l7.1-8" fill="none" stroke="#0f3d57" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`;

// 一般圖示：圓角方塊
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#0f3d57"/>${shield(10.5, 88, 84)}
</svg>`;
// maskable：滿版底色，圖案縮在安全區內
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#0f3d57"/>${shield(8, 128, 124)}
</svg>`;

await writeFile("src/app/icon.svg", rounded);
for (const [file, svg, size] of [
  ["public/icon-192.png", rounded, 192],
  ["public/icon-512.png", rounded, 512],
  ["public/icon-maskable-512.png", maskable, 512],
  ["src/app/apple-icon.png", maskable, 180],
]) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(file);
  console.log("wrote", file);
}
