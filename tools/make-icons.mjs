#!/usr/bin/env node
// Renders the placeholder app icons (a wrapped present under a crescent moon)
// with headless Chromium. Usage: node tools/make-icons.mjs

import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
await mkdir(join(root, 'icons'), { recursive: true });

const draw = (size, safe) => {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const s = size / 512;
  const grad = g.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#0b1630');
  grad.addColorStop(1, '#1d3263');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  g.save();
  // Maskable icons keep artwork inside the central 80 % safe zone.
  const k = safe ? 0.78 : 1;
  g.translate(size / 2, size / 2);
  g.scale(k * s, k * s);
  g.translate(-256, -256);
  // Stars
  g.fillStyle = '#ffffff';
  for (const [x, y, r] of [[80, 90, 5], [150, 50, 3], [420, 70, 4], [460, 160, 3], [60, 200, 3], [330, 40, 3]]) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // Crescent moon: disc minus an offset disc, cut on its own layer.
  const m = document.createElement('canvas');
  m.width = m.height = 512;
  const mg = m.getContext('2d');
  mg.fillStyle = '#fff3c4';
  mg.beginPath();
  mg.arc(390, 130, 58, 0, Math.PI * 2);
  mg.fill();
  mg.globalCompositeOperation = 'destination-out';
  mg.beginPath();
  mg.arc(366, 110, 52, 0, Math.PI * 2);
  mg.fill();
  g.drawImage(m, 0, 0);
  // Present
  g.fillStyle = '#c81d25';
  g.fillRect(126, 236, 260, 200);
  g.fillStyle = '#e0313a';
  g.fillRect(110, 196, 292, 60);
  g.fillStyle = '#ffc93c';
  g.fillRect(236, 196, 40, 240);
  g.fillRect(110, 212, 292, 26);
  // Bow
  g.lineWidth = 22;
  g.strokeStyle = '#ffc93c';
  g.beginPath();
  g.ellipse(214, 168, 46, 26, -0.5, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.ellipse(298, 168, 46, 26, 0.5, 0, Math.PI * 2);
  g.stroke();
  g.restore();
  return c.toDataURL('image/png').split(',')[1];
};

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, safe] of [['icon-192', 192, false], ['icon-512', 512, false], ['icon-maskable-512', 512, true], ['apple-touch-icon', 180, false]]) {
  const b64 = await page.evaluate(`(${draw})(${size}, ${safe})`);
  await writeFile(join(root, 'icons', `${name}.png`), Buffer.from(b64, 'base64'));
  console.log(`icons/${name}.png`);
}
await browser.close();
