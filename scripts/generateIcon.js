// Generates media/icon.png (128x128) — a small bar-chart motif on a dark tile.
// Pure Node (zlib only); no image libraries. Run: node scripts/generateIcon.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const W = 128;
const H = 128;

// RGBA canvas
const px = Buffer.alloc(W * H * 4);
function set(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a;
}
function rect(x0, y0, x1, y1, r, g, b, a = 255) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, r, g, b, a);
}

// Background tile with subtle rounded corners.
const bg = [30, 30, 46];
const radius = 18;
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const inCorner =
      (x < radius && y < radius && (radius - x) ** 2 + (radius - y) ** 2 > radius ** 2) ||
      (x >= W - radius && y < radius && (x - (W - radius)) ** 2 + (radius - y) ** 2 > radius ** 2) ||
      (x < radius && y >= H - radius && (radius - x) ** 2 + (y - (H - radius)) ** 2 > radius ** 2) ||
      (x >= W - radius && y >= H - radius && (x - (W - radius)) ** 2 + (y - (H - radius)) ** 2 > radius ** 2);
    if (inCorner) set(x, y, 0, 0, 0, 0);
    else set(x, y, bg[0], bg[1], bg[2], 255);
  }
}

// Bar chart: four bars of increasing height in accent colors.
const bars = [
  { h: 34, c: [78, 121, 167] },
  { h: 52, c: [118, 183, 178] },
  { h: 70, c: [237, 201, 72] },
  { h: 92, c: [89, 161, 79] }
];
const baseY = 104;
const barW = 18;
const gap = 8;
let x = 22;
for (const b of bars) {
  rect(x, baseY - b.h, x + barW, baseY, b.c[0], b.c[1], b.c[2]);
  x += barW + gap;
}
// Baseline.
rect(20, baseY, 108, baseY + 3, 90, 90, 110);

// --- PNG encode -------------------------------------------------------------
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

// raw scanlines with filter byte 0
const raw = Buffer.alloc(H * (W * 4 + 1));
for (let y = 0; y < H; y++) {
  raw[y * (W * 4 + 1)] = 0;
  px.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4);
}
const idat = zlib.deflateSync(raw, { level: 9 });

const png = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);

const outDir = path.join(__dirname, '..', 'media');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'icon.png');
fs.writeFileSync(out, png);
console.log(`Wrote ${out} (${png.length} bytes)`);
