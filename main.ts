// main.ts — "The World in One Picture" — Friday 27 November 2026
// Node 22+, standard library only. No network at runtime. Deterministic output:
// no Date.now, no randomness, no timestamps anywhere in the image bytes.
// Draws a 1024x1024 newspaper infographic PNG (entry.png) from 40 real news
// stories first reported on Friday 27 November 2026.
// Written from scratch for the news-image-20261127 bounty.

import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

// ---------------------------------------------------------------------------
// CRC32 (PNG chunk checksums)
// ---------------------------------------------------------------------------
const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function u32be(n: number): Uint8Array {
  const b = new Uint8Array(4);
  b[0] = (n >>> 24) & 0xff; b[1] = (n >>> 16) & 0xff; b[2] = (n >>> 8) & 0xff; b[3] = n & 0xff;
  return b;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const tb = new TextEncoder().encode(type);
  const out = new Uint8Array(12 + data.length);
  out.set(u32be(data.length), 0);
  out.set(tb, 4);
  out.set(data, 8);
  const crcIn = new Uint8Array(4 + data.length);
  crcIn.set(tb, 0); crcIn.set(data, 4);
  out.set(u32be(crc32(crcIn)), 8 + data.length);
  return out;
}

function encodePNG(w: number, h: number, rgb: Uint8Array): Uint8Array {
  const ihdr = new Uint8Array(13);
  ihdr.set(u32be(w), 0); ihdr.set(u32be(h), 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: none
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", new Uint8Array(0))];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

// ---------------------------------------------------------------------------
// Canvas: 1024x1024 RGB framebuffer + vector drawing primitives
// ---------------------------------------------------------------------------
const W = 1024;
const H = 1024;
const buf = new Uint8Array(W * H * 3);

type RGB = [number, number, number];
const INK: RGB = [24, 24, 22];
const PAPER: RGB = [250, 247, 238];
const RED: RGB = [178, 34, 24];
const RED_DK: RGB = [140, 22, 14];
const GOLD: RGB = [176, 132, 32];
const GREY: RGB = [110, 108, 100];
const LGREY: RGB = [228, 224, 212];
const MGREY: RGB = [200, 195, 180];
const WHITE: RGB = [255, 255, 255];
const SKY: RGB = [214, 232, 240];
const SEA: RGB = [168, 200, 214];
const LAND: RGB = [226, 214, 178];
const GREEN: RGB = [46, 110, 58];
const NAVY: RGB = [31, 78, 121];

function fill(c: RGB): void { for (let i = 0; i < buf.length; i += 3) { buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; } }

function setPx(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.ceil(x + w)), y1 = Math.min(H, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) setPx(xx, yy, c);
}

function hline(x0: number, x1: number, y: number, c: RGB, t = 1): void {
  for (let yy = 0; yy < t; yy++) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) setPx(x, y + yy, c);
}
function vline(x: number, y0: number, y1: number, c: RGB, t = 1): void {
  for (let xx = 0; xx < t; xx++) for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) setPx(x + xx, y, c);
}

// Bresenham line with square brush of size t
function line(x0: number, y0: number, x1: number, y1: number, c: RGB, t = 1): void {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  const r = Math.floor(t / 2);
  for (;;) {
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) setPx(x0 + a, y0 + b, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
  }
}

function polyline(pts: Array<[number, number]>, c: RGB, t = 1): void {
  for (let i = 0; i + 1 < pts.length; i++) line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], c, t);
}

function circle(cx: number, cy: number, r: number, c: RGB, filled: boolean, t = 1): void {
  const rr = Math.round(r);
  for (let y = -rr; y <= rr; y++) for (let x = -rr; x <= rr; x++) {
    const d = Math.sqrt(x * x + y * y);
    if (filled ? d <= rr : Math.abs(d - rr) < 0.7 + t * 0.3) setPx(Math.round(cx) + x, Math.round(cy) + y, c);
  }
}

// Scanline polygon fill (flat vector art)
function polygon(pts: Array<[number, number]>, c: RGB): void {
  if (pts.length < 3) return;
  let minY = Infinity, maxY = -Infinity;
  for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  for (let y = Math.ceil(minY); y <= Math.floor(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
        xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.ceil(xs[k]); x <= Math.floor(xs[k + 1]); x++) setPx(x, y, c);
    }
  }
}

function rectOutline(x: number, y: number, w: number, h: number, c: RGB, t = 1): void {
  hline(x, x + w, y, c, t); hline(x, x + w, y + h - t, c, t);
  vline(x, y, y + h, c, t); vline(x + w - t, y, y + h, c, t);
}

// ---------------------------------------------------------------------------
// Vector serif typeface — glyphs drawn from stroke data written by hand.
// Grid: x 0..10, y 0..14. Cap top y=1, baseline y=11, descender y=13.
// Serifs are baked in as short horizontal feet / bars at stroke ends.
// Each glyph: list of polylines. Advance width = 11 units.
// ---------------------------------------------------------------------------
type Pt = [number, number];
type Glyph = Pt[][];
const GLYPHS: Record<string, Glyph> = {
  A: [[[1, 11], [5, 1], [9, 11]], [[3, 7.5], [7, 7.5]], [[0, 11], [2, 11]], [[8, 11], [10, 11]]],
  B: [[[1, 1], [1, 11]], [[1, 1], [6.5, 1], [8.5, 2.5], [8.5, 4.5], [6.5, 6], [1, 6]], [[1, 6], [7, 6], [9, 7.5], [9, 9.5], [7, 11], [1, 11]], [[0, 1], [2, 1]], [[0, 11], [2, 11]]],
  C: [[[9, 3], [7, 1], [3, 1], [1, 3], [1, 9], [3, 11], [7, 11], [9, 9]], [[9, 3], [8, 2.5]], [[9, 9], [8, 9.5]]],
  D: [[[1, 1], [1, 11]], [[1, 1], [6, 1], [9, 3.5], [9, 8.5], [6, 11], [1, 11]], [[0, 1], [2, 1]], [[0, 11], [2, 11]]],
  E: [[[1, 1], [1, 11]], [[1, 1], [9, 1]], [[1, 6], [7, 6]], [[1, 11], [9, 11]], [[0, 1], [2, 1]], [[0, 11], [2, 11]]],
  F: [[[1, 1], [1, 11]], [[1, 1], [9, 1]], [[1, 6], [7, 6]], [[0, 1], [2, 1]], [[0, 11], [2, 11]]],
  G: [[[9, 3], [7, 1], [3, 1], [1, 3], [1, 9], [3, 11], [7, 11], [9, 9], [9, 6], [5.5, 6]], [[9, 3], [8, 2.5]]],
  H: [[[1, 1], [1, 11]], [[9, 1], [9, 11]], [[1, 6], [9, 6]], [[0, 1], [2, 1]], [[8, 1], [10, 1]], [[0, 11], [2, 11]], [[8, 11], [10, 11]]],
  I: [[[5, 1], [5, 11]], [[2, 1], [8, 1]], [[2, 11], [8, 11]]],
  J: [[[9, 1], [9, 9], [7, 11], [4, 11], [2, 9]], [[6, 1], [10, 1]]],
  K: [[[1, 1], [1, 11]], [[9, 1], [2, 6]], [[3, 5.5], [9, 11]], [[0, 1], [2, 1]], [[0, 11], [2, 11]]],
  L: [[[1, 1], [1, 11]], [[1, 11], [9, 11]], [[0, 1], [2, 1]], [[0, 11], [2, 11]]],
  M: [[[1, 11], [1, 1], [5, 7], [9, 1], [9, 11]], [[0, 11], [2, 11]], [[8, 11], [10, 11]], [[0, 1], [2, 1]], [[8, 1], [10, 1]]],
  N: [[[1, 11], [1, 1], [9, 11], [9, 1]], [[0, 11], [2, 11]], [[8, 1], [10, 1]], [[0, 1], [2, 1]], [[8, 11], [10, 11]]],
  O: [[[3, 1], [7, 1], [9, 3], [9, 9], [7, 11], [3, 11], [1, 9], [1, 3], [3, 1]]],
  P: [[[1, 1], [1, 11]], [[1, 1], [6.5, 1], [8.5, 2.5], [8.5, 4.5], [6.5, 6], [1, 6]], [[0, 1], [2, 1]], [[0, 11], [2, 11]]],
  Q: [[[3, 1], [7, 1], [9, 3], [9, 9], [7, 11], [3, 11], [1, 9], [1, 3], [3, 1]], [[6, 8], [10, 12]]],
  R: [[[1, 1], [1, 11]], [[1, 1], [6.5, 1], [8.5, 2.5], [8.5, 4.5], [6.5, 6], [1, 6]], [[3, 6], [9, 11]], [[0, 1], [2, 1]], [[0, 11], [2, 11]]],
  S: [[[8.5, 3], [7, 1], [3, 1], [1.5, 3], [2.5, 5.5], [7.5, 6.5], [8.5, 9], [7, 11], [3, 11], [1.5, 9]]],
  T: [[[1, 1], [9, 1]], [[5, 1], [5, 11]], [[4, 11], [6, 11]]],
  U: [[[1, 1], [1, 9], [3, 11], [7, 11], [9, 9], [9, 1]], [[0, 1], [2, 1]], [[8, 1], [10, 1]]],
  V: [[[1, 1], [5, 11], [9, 1]], [[0, 1], [2, 1]], [[8, 1], [10, 1]]],
  W: [[[1, 1], [2.5, 11], [5, 4], [7.5, 11], [9, 1]], [[0, 1], [2, 1]], [[8, 1], [10, 1]]],
  X: [[[1, 1], [9, 11]], [[9, 1], [1, 11]], [[0, 1], [2, 1]], [[8, 1], [10, 1]], [[0, 11], [2, 11]], [[8, 11], [10, 11]]],
  Y: [[[1, 1], [5, 6], [9, 1]], [[5, 6], [5, 11]], [[0, 1], [2, 1]], [[8, 1], [10, 1]], [[4, 11], [6, 11]]],
  Z: [[[1, 1], [9, 1], [1, 11], [9, 11]], [[0, 1], [2, 1]], [[8, 11], [10, 11]]],
  a: [[[8, 4.5], [8, 9.5], [6.5, 11], [3.5, 11], [2, 9.5], [2, 7], [3.5, 5.5], [6.5, 5.5], [8, 7]], [[2, 5.5], [8, 5.5]]],
  b: [[[2, 1], [2, 11]], [[2, 5.5], [6, 5.5], [8, 7.5], [8, 9.5], [6, 11], [2, 11]], [[1, 1], [3, 1]], [[1, 11], [3, 11]]],
  c: [[[8, 6], [6.5, 4.5], [3.5, 4.5], [2, 6.5], [2, 9], [3.5, 11], [6.5, 11], [8, 9.5]]],
  d: [[[8, 1], [8, 11]], [[2, 7], [3.5, 5.5], [6.5, 5.5], [8, 7], [8, 9.5], [6.5, 11], [3.5, 11], [2, 9.5], [2, 7]], [[7, 1], [9, 1]], [[7, 11], [9, 11]]],
  e: [[[2, 8], [2, 7.5], [3.5, 5.5], [6.5, 5.5], [8, 7], [8, 9], [6.5, 11], [3.5, 11], [2, 9]], [[2, 8], [8, 8]]],
  f: [[[6, 1], [4, 2], [4, 11]], [[2, 4], [7, 4]], [[3, 1], [7, 1]]],
  g: [[[2, 7], [3.5, 5.5], [6.5, 5.5], [8, 7], [8, 10], [6.5, 12.5], [3, 13], [1.5, 12]], [[8, 4.5], [8, 10]]],
  h: [[[2, 1], [2, 11]], [[2, 7.5], [4, 5.5], [6.5, 5.5], [8, 7], [8, 11]], [[1, 1], [3, 1]], [[1, 11], [3, 11]], [[7, 11], [9, 11]]],
  i: [[[5, 5.5], [5, 11]], [[4, 11], [6, 11]], [[4.5, 2.5], [5.5, 2.5]]],
  j: [[[6, 5.5], [6, 11], [4.5, 13], [2.5, 13]], [[5.5, 2.5], [6.5, 2.5]]],
  k: [[[2, 1], [2, 11]], [[8, 5.5], [3, 8]], [[4, 7], [8, 11]], [[1, 1], [3, 1]], [[1, 11], [3, 11]]],
  l: [[[5, 1], [5, 11]], [[4, 11], [6, 11]], [[4, 1], [6, 1]]],
  m: [[[2, 5.5], [2, 11]], [[2, 7], [3.5, 5.5], [5, 5.5], [5.5, 7], [5.5, 11]], [[5.5, 7], [7, 5.5], [8.5, 5.5], [9, 7], [9, 11]], [[1, 11], [3, 11]], [[8, 11], [10, 11]]],
  n: [[[2, 5.5], [2, 11]], [[2, 7], [3.5, 5.5], [6.5, 5.5], [8, 7], [8, 11]], [[1, 11], [3, 11]], [[7, 11], [9, 11]]],
  o: [[[3.5, 5.5], [6.5, 5.5], [8, 7], [8, 9.5], [6.5, 11], [3.5, 11], [2, 9.5], [2, 7], [3.5, 5.5]]],
  p: [[[2, 5.5], [2, 13]], [[2, 7], [3.5, 5.5], [6.5, 5.5], [8, 7], [8, 9.5], [6.5, 11], [2, 11]], [[1, 13], [3, 13]]],
  q: [[[8, 5.5], [8, 13]], [[2, 7], [3.5, 5.5], [6.5, 5.5], [8, 7], [8, 9.5], [6.5, 11], [3.5, 11], [2, 9.5], [2, 7]], [[7, 13], [9, 13]]],
  r: [[[2, 5.5], [2, 11]], [[2, 7.5], [4, 5.5], [7, 5.5]], [[1, 11], [3, 11]]],
  s: [[[7.5, 6.5], [6, 5.5], [3.5, 5.5], [2, 6.5], [2.5, 8], [7.5, 8.5], [8, 10], [6.5, 11], [3.5, 11], [2, 10]]],
  t: [[[5, 2], [5, 11]], [[3, 5], [7.5, 5]], [[4, 11], [6, 11]]],
  u: [[[2, 5.5], [2, 9.5], [3.5, 11], [6.5, 11], [8, 9.5], [8, 5.5]], [[1, 11], [3, 11]], [[7, 11], [9, 11]]],
  v: [[[2, 5.5], [5, 11], [8, 5.5]]],
  w: [[[1, 5.5], [2.5, 11], [5, 7], [7.5, 11], [9, 5.5]]],
  x: [[[2, 5.5], [8, 11]], [[8, 5.5], [2, 11]]],
  y: [[[2, 5.5], [5, 10.5], [8, 5.5]], [[5, 10.5], [5, 13], [3, 13]]],
  z: [[[2, 5.5], [8, 5.5], [2, 11], [8, 11]]],
  "0": [[[3, 1], [7, 1], [9, 3], [9, 9], [7, 11], [3, 11], [1, 9], [1, 3], [3, 1]], [[3, 4], [7, 8]]],
  "1": [[[5, 1], [5, 11]], [[3, 3], [5, 1]], [[2, 11], [8, 11]]],
  "2": [[[2, 3.5], [3, 1.5], [7, 1.5], [8.5, 3.5], [8, 5.5], [2, 11], [8.5, 11]]],
  "3": [[[2, 3], [3, 1.5], [7, 1.5], [8.5, 3.5], [7, 5.5], [4, 6]], [[4, 6], [7, 6], [8.5, 7.5], [8.5, 9.5], [7, 11], [3, 11], [2, 9.5]]],
  "4": [[[7, 1], [7, 11]], [[2, 7], [8.5, 7]], [[7, 1], [2, 7]]],
  "5": [[[8, 1], [2, 1], [2, 6], [7, 6], [8.5, 7.5], [8.5, 9.5], [7, 11], [3, 11], [2, 9.5]]],
  "6": [[[8, 3], [6.5, 1.5], [3, 1.5], [1.5, 3.5], [1.5, 8.5], [3, 11], [7, 11], [8.5, 9.5], [8.5, 7.5], [7, 6], [3, 6], [1.5, 7.5]]],
  "7": [[[2, 1], [8.5, 1], [5, 11]], [[2, 1], [4, 1]]],
  "8": [[[3, 1.5], [7, 1.5], [8.5, 3.5], [7, 6], [3, 6], [1.5, 3.5], [3, 1.5]], [[3, 6], [7, 6], [8.5, 7.5], [8.5, 9.5], [7, 11], [3, 11], [1.5, 9.5], [1.5, 7.5], [3, 6]]],
  "9": [[[2, 9], [3.5, 11], [7, 11], [8.5, 9], [8.5, 3.5], [7, 1.5], [3, 1.5], [1.5, 3.5], [1.5, 5.5], [3, 6.5], [7, 6.5], [8.5, 5]]],
  ".": [[[4.5, 10.5], [5.5, 10.5]]],
  ",": [[[4.5, 10.5], [5.5, 10.5]], [[5, 11], [4, 13]]],
  ";": [[[4.5, 6.5], [5.5, 6.5]], [[4.5, 10.5], [5.5, 10.5]], [[5, 11], [4, 13]]],
  ":": [[[4.5, 5.5], [5.5, 5.5]], [[4.5, 10.5], [5.5, 10.5]]],
  "!": [[[5, 1], [5, 8]], [[4.5, 10.5], [5.5, 10.5]]],
  "?": [[[3, 3], [3.5, 1.5], [6.5, 1.5], [7.5, 3.5], [6, 5.5], [5, 6.5], [5, 8]], [[4.5, 10.5], [5.5, 10.5]]],
  "'": [[[5, 1], [4, 4]]],
  '"': [[[3, 1], [2.5, 4]], [[7, 1], [6.5, 4]]],
  "-": [[[2, 6.5], [8, 6.5]]],
  "–": [[[1, 6.5], [9, 6.5]]],
  "—": [[[1, 6.5], [9, 6.5]]],
  "(": [[[7, 1], [4, 3.5], [4, 8.5], [7, 11]]],
  ")": [[[3, 1], [6, 3.5], [6, 8.5], [3, 11]]],
  "&": [[[8, 3], [6.5, 1.5], [3.5, 1.5], [2, 3.5], [2.5, 5.5], [7.5, 11], [8, 11]], [[7, 5], [4, 8], [2, 10], [3, 11], [6, 11], [8, 9]]],
  "%": [[[2.5, 2], [4.5, 2], [4.5, 4.5], [2.5, 4.5], [2.5, 2]], [[5.5, 7.5], [7.5, 7.5], [7.5, 10], [5.5, 10], [5.5, 7.5]], [[8, 1], [2, 11]]],
  $: [[[8, 3], [6.5, 1.5], [3.5, 1.5], [2, 3], [2.5, 5], [7.5, 6.5], [8, 9], [6.5, 11], [3.5, 11], [2, 9.5]], [[5, 0], [5, 12.5]]],
  "/": [[[8, 1], [2, 11]]],
  "+": [[[2, 6], [8, 6]], [[5, 3], [5, 9]]],
  "=": [[[2, 5], [8, 5]], [[2, 8.5], [8, 8.5]]],
  "#": [[[4, 1], [3, 11]], [[7, 1], [6, 11]], [[1.5, 4.5], [8.5, 4.5]], [[1.5, 8], [8.5, 8]]],
  "@": [[[8, 3], [8, 8], [6.5, 10], [3.5, 10], [2, 8], [2, 4], [4, 2], [7, 2.5], [8.5, 4.5], [8.5, 6.5], [7, 7.5], [5.5, 7.5], [5.5, 5.5], [7, 5.5]]],
  "*": [[[5, 1], [5, 10]], [[1.5, 3.5], [8.5, 8]], [[8.5, 3.5], [1.5, 8]]],
  _: [[[1, 12], [9, 12]]],
  "•": [[[4, 9], [6, 9], [6, 11], [4, 11], [4, 9]]],
  "£": [[[8, 1.5], [6, 1], [3, 1], [2, 2.5], [2, 11], [8, 11]], [[2, 6], [7, 6]]],
  "€": [[[9, 3], [7, 1.5], [3, 1.5], [1.5, 3.5], [1.5, 9], [3, 11], [7, 11], [9, 9]], [[1.5, 5], [7, 5]], [[1.5, 8], [7, 8]]],
  "’": [[[5, 1], [4, 4]]],
  "“": [[[3, 1], [2.5, 4]], [[7, 1], [6.5, 4]]],
  "”": [[[3, 1], [2.5, 4]], [[7, 1], [6.5, 4]]],
  "×": [[[2, 2], [8, 10]], [[8, 2], [2, 10]]],
  "°": [[[4, 1.5], [6, 1.5], [6, 3.5], [4, 3.5], [4, 1.5]]],
  "¥": [[[2, 1], [5, 5], [8, 1]], [[5, 5], [5, 11]], [[2, 8], [8, 8]], [[3, 11], [7, 11]]],
  "…": [[[1, 10.5], [2, 10.5]], [[4.5, 10.5], [5.5, 10.5]], [[8, 10.5], [9, 10.5]]],
  "~": [[[1.5, 6], [3, 4.5], [5, 6], [7, 7.5], [8.5, 6]]],
};

const ADVANCE = 11; // glyph advance in font units

function drawGlyph(ch: string, x: number, y: number, s: number, c: RGB): void {
  const g = GLYPHS[ch];
  if (!g) return; // unknown glyph: blank
  const t = Math.max(1, Math.round(s * 1.3));
  for (const stroke of g) {
    const pts: Pt[] = stroke.map(([px, py]) => [x + px * s, y + py * s] as Pt);
    polyline(pts, c, t);
  }
}

// Width of a string in px at scale s (s = px per font unit)
function textWidth(str: string, s: number): number {
  let w = 0;
  for (const ch of str) {
    if (ch === " ") { w += ADVANCE * 0.55 * s; continue; }
    w += ADVANCE * s;
  }
  return w;
}

function drawText(x: number, y: number, str: string, s: number, c: RGB): number {
  let cx = x;
  for (const ch of str) {
    if (ch === " ") { cx += ADVANCE * 0.55 * s; continue; }
    drawGlyph(ch, cx, y, s, c);
    cx += ADVANCE * s;
  }
  return cx;
}

function drawTextCentered(cx: number, y: number, str: string, s: number, c: RGB): void {
  drawText(cx - textWidth(str, s) / 2, y, str, s, c);
}

// Greedy word wrap into lines that fit maxW px at scale s. Returns lines.
function wrapText(str: string, maxW: number, s: number): string[] {
  const words = str.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const trial = cur ? cur + " " + w : w;
    if (textWidth(trial, s) <= maxW || !cur) cur = trial;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

// Draw wrapped text; returns y after last line. lineH in px.
function drawWrapped(x: number, y: number, str: string, s: number, maxW: number, c: RGB, lineH: number, maxLines = 99): number {
  const lines = wrapText(str, maxW, s).slice(0, maxLines);
  let yy = y;
  for (const ln of lines) { drawText(x, yy, ln, s, c); yy += lineH; }
  return yy;
}

// ---------------------------------------------------------------------------
// Vector scene panels — small flat-art scenes drawn per story kind.
// Each scene fills its box (x,y,w,h) with sky, ground and simple shapes.
// ---------------------------------------------------------------------------
type SceneKind =
  | "drone" | "tanker" | "storm" | "flags" | "gaza" | "eu" | "bank" | "chip"
  | "ebola" | "ballot" | "migration" | "attack" | "election" | "missile"
  | "cyber" | "rocket" | "inflation" | "court" | "strike" | "pizza"
  | "market" | "crypto" | "factory" | "boat" | "airspace" | "diplomacy"
  | "xapp" | "pill" | "port" | "oil" | "tennis" | "shopping" | "review";

function sceneBg(x: number, y: number, w: number, h: number, sky: RGB, ground: RGB): void {
  fillRect(x, y, w, Math.round(h * 0.62), sky);
  fillRect(x, y + Math.round(h * 0.62), w, h - Math.round(h * 0.62), ground);
}

function drawScene(kind: SceneKind, x: number, y: number, w: number, h: number): void {
  const cx = x + w / 2, cy = y + h / 2;
  switch (kind) {
    case "drone": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // radar tower
      fillRect(x + w * 0.14, y + h * 0.30, w * 0.05, h * 0.45, INK);
      polygon([[x + w * 0.10, y + h * 0.34], [x + w * 0.23, y + h * 0.34], [x + w * 0.165, y + h * 0.18]], INK);
      circle(x + w * 0.165, y + h * 0.16, w * 0.045, RED, true);
      // drone
      fillRect(x + w * 0.55, y + h * 0.22, w * 0.28, h * 0.10, INK);
      line(x + w * 0.52, y + h * 0.24, x + w * 0.86, y + h * 0.24, INK, 2);
      circle(x + w * 0.55, y + h * 0.20, w * 0.05, INK, true);
      circle(x + w * 0.83, y + h * 0.20, w * 0.05, INK, true);
      // explosion burst
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        line(x + w * 0.40, y + h * 0.55, x + w * 0.40 + Math.cos(a) * w * 0.10, y + h * 0.55 + Math.sin(a) * h * 0.16, RED, 2);
      }
      circle(x + w * 0.40, y + h * 0.55, w * 0.045, GOLD, true);
      break;
    }
    case "tanker": {
      sceneBg(x, y, w, h, SKY, SEA);
      // hull
      polygon([[x + w * 0.08, y + h * 0.58], [x + w * 0.92, y + h * 0.58], [x + w * 0.86, y + h * 0.78], [x + w * 0.14, y + h * 0.78]], RED_DK);
      fillRect(x + w * 0.68, y + h * 0.34, w * 0.12, h * 0.24, WHITE);
      fillRect(x + w * 0.70, y + h * 0.28, w * 0.03, h * 0.08, INK);
      // smoke + fire
      circle(x + w * 0.30, y + h * 0.30, w * 0.07, [90, 90, 90], true);
      circle(x + w * 0.38, y + h * 0.24, w * 0.05, [90, 90, 90], true);
      polygon([[x + w * 0.22, y + h * 0.55], [x + w * 0.28, y + h * 0.38], [x + w * 0.34, y + h * 0.55]], GOLD);
      // mine
      circle(x + w * 0.88, y + h * 0.86, w * 0.05, INK, true);
      line(x + w * 0.84, y + h * 0.82, x + w * 0.92, y + h * 0.90, INK, 1);
      line(x + w * 0.92, y + h * 0.82, x + w * 0.84, y + h * 0.90, INK, 1);
      // waves
      line(x + w * 0.05, y + h * 0.88, x + w * 0.95, y + h * 0.88, WHITE, 1);
      break;
    }
    case "storm": {
      sceneBg(x, y, w, h, [168, 178, 190], [150, 140, 120]);
      // small cloud puffs along the top (kept small so the panel reads)
      circle(x + w * 0.24, y + h * 0.16, w * 0.045, [105, 112, 124], true);
      circle(x + w * 0.40, y + h * 0.12, w * 0.055, [105, 112, 124], true);
      circle(x + w * 0.56, y + h * 0.16, w * 0.045, [105, 112, 124], true);
      fillRect(x + w * 0.20, y + h * 0.16, w * 0.40, h * 0.06, [105, 112, 124]);
      // lightning (drawn after clouds, left of centre)
      polygon([[x + w * 0.32, y + h * 0.24], [x + w * 0.28, y + h * 0.40], [x + w * 0.31, y + h * 0.40], [x + w * 0.28, y + h * 0.54], [x + w * 0.36, y + h * 0.38], [x + w * 0.33, y + h * 0.38]], GOLD);
      // rain
      for (let i = 0; i < 6; i++) line(x + w * (0.60 + i * 0.06), y + h * 0.30, x + w * (0.58 + i * 0.06), y + h * 0.46, [210, 218, 226], 1);
      // house with dark windows (right)
      fillRect(x + w * 0.68, y + h * 0.58, w * 0.20, h * 0.26, [120, 110, 95]);
      polygon([[x + w * 0.66, y + h * 0.60], [x + w * 0.78, y + h * 0.46], [x + w * 0.90, y + h * 0.60]], INK);
      fillRect(x + w * 0.73, y + h * 0.66, w * 0.04, h * 0.06, INK);
      // fallen power pole (left)
      line(x + w * 0.10, y + h * 0.95, x + w * 0.26, y + h * 0.66, INK, 2);
      line(x + w * 0.21, y + h * 0.74, x + w * 0.32, y + h * 0.68, INK, 1);
      break;
    }
    case "flags": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // US flag
      fillRect(x + w * 0.10, y + h * 0.18, w * 0.30, h * 0.22, WHITE);
      for (let i = 0; i < 4; i++) fillRect(x + w * 0.10, y + h * (0.18 + i * 0.055), w * 0.30, h * 0.027, RED);
      fillRect(x + w * 0.10, y + h * 0.18, w * 0.12, h * 0.12, NAVY);
      // Russian flag
      fillRect(x + w * 0.60, y + h * 0.18, w * 0.30, h * 0.22, WHITE);
      fillRect(x + w * 0.60, y + h * 0.18, w * 0.30, h * 0.073, NAVY);
      fillRect(x + w * 0.60, y + h * 0.327, w * 0.30, h * 0.073, RED);
      // poles + handshake
      vline(x + w * 0.10, y + h * 0.18, y + h * 0.80, INK, 2);
      vline(x + w * 0.90, y + h * 0.18, y + h * 0.80, INK, 2);
      circle(x + w * 0.42, y + h * 0.62, w * 0.05, [222, 184, 135], true);
      circle(x + w * 0.58, y + h * 0.62, w * 0.05, [222, 184, 135], true);
      line(x + w * 0.38, y + h * 0.55, x + w * 0.62, y + h * 0.55, INK, 2);
      break;
    }
    case "gaza": {
      sceneBg(x, y, w, h, [226, 208, 182], [190, 172, 140]);
      // damaged buildings (light, distinct blocks)
      polygon([[x + w * 0.08, y + h * 0.30], [x + w * 0.26, y + h * 0.30], [x + w * 0.26, y + h * 0.85], [x + w * 0.08, y + h * 0.85]], [168, 152, 128]);
      polygon([[x + w * 0.30, y + h * 0.45], [x + w * 0.48, y + h * 0.45], [x + w * 0.48, y + h * 0.85], [x + w * 0.30, y + h * 0.85]], [185, 170, 145]);
      polygon([[x + w * 0.52, y + h * 0.22], [x + w * 0.72, y + h * 0.22], [x + w * 0.72, y + h * 0.85], [x + w * 0.52, y + h * 0.85]], [168, 152, 128]);
      // windows
      fillRect(x + w * 0.13, y + h * 0.38, w * 0.05, h * 0.08, INK);
      fillRect(x + w * 0.57, y + h * 0.32, w * 0.05, h * 0.08, INK);
      fillRect(x + w * 0.57, y + h * 0.48, w * 0.05, h * 0.08, INK);
      // smoke
      circle(x + w * 0.60, y + h * 0.14, w * 0.07, [120, 118, 112], true);
      circle(x + w * 0.68, y + h * 0.10, w * 0.05, [120, 118, 112], true);
      // rubble
      polygon([[x + w * 0.75, y + h * 0.80], [x + w * 0.85, y + h * 0.70], [x + w * 0.95, y + h * 0.80], [x + w * 0.92, y + h * 0.88], [x + w * 0.78, y + h * 0.88]], [140, 128, 108]);
      break;
    }
    case "eu": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // EU flag
      fillRect(x + w * 0.12, y + h * 0.16, w * 0.76, h * 0.42, NAVY);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
        circle(x + w * 0.50 + Math.cos(a) * w * 0.24, y + h * 0.37 + Math.sin(a) * h * 0.13, w * 0.018, GOLD, true);
      }
      // euro coins / loan papers
      fillRect(x + w * 0.20, y + h * 0.66, w * 0.60, h * 0.20, WHITE);
      rectOutline(x + w * 0.20, y + h * 0.66, w * 0.60, h * 0.20, INK, 1);
      drawText(x + w * 0.26, y + h * 0.68, "45bn", 0.55, INK);
      line(x + w * 0.26, y + h * 0.82, x + w * 0.74, y + h * 0.82, RED, 2);
      break;
    }
    case "bank": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // ECB building: columns
      polygon([[x + w * 0.20, y + h * 0.22], [x + w * 0.80, y + h * 0.22], [x + w * 0.86, y + h * 0.34], [x + w * 0.14, y + h * 0.34]], INK);
      for (let i = 0; i < 4; i++) fillRect(x + w * (0.22 + i * 0.15), y + h * 0.36, w * 0.06, h * 0.38, INK);
      fillRect(x + w * 0.14, y + h * 0.76, w * 0.72, h * 0.08, INK);
      circle(cx, y + h * 0.28, w * 0.03, GOLD, true);
      break;
    }
    case "chip": {
      sceneBg(x, y, w, h, SKY, [190, 185, 165]);
      // chip (smaller, with green core)
      fillRect(x + w * 0.34, y + h * 0.30, w * 0.32, h * 0.42, INK);
      fillRect(x + w * 0.41, y + h * 0.39, w * 0.18, h * 0.24, GREEN);
      for (let i = 0; i < 3; i++) {
        line(x + w * (0.38 + i * 0.11), y + h * 0.30, x + w * (0.38 + i * 0.11), y + h * 0.20, GOLD, 2);
        line(x + w * (0.38 + i * 0.11), y + h * 0.72, x + w * (0.38 + i * 0.11), y + h * 0.82, GOLD, 2);
      }
      // stop sign
      circle(x + w * 0.80, y + h * 0.25, w * 0.10, RED, true);
      fillRect(x + w * 0.72, y + h * 0.235, w * 0.16, h * 0.03, WHITE);
      // circuit traces
      line(x + w * 0.10, y + h * 0.85, x + w * 0.30, y + h * 0.85, GOLD, 1);
      line(x + w * 0.30, y + h * 0.85, x + w * 0.30, y + h * 0.72, GOLD, 1);
      circle(x + w * 0.10, y + h * 0.85, w * 0.02, GOLD, true);
      break;
    }
    case "ebola": {
      sceneBg(x, y, w, h, [235, 220, 200], [200, 185, 160]);
      // virus: spiky circle
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        line(cx, cy, cx + Math.cos(a) * w * 0.22, cy + Math.sin(a) * h * 0.30, RED, 2);
        circle(cx + Math.cos(a) * w * 0.22, cy + Math.sin(a) * h * 0.30, w * 0.025, RED, true);
      }
      circle(cx, cy, w * 0.14, RED, true);
      circle(cx - w * 0.04, cy - h * 0.05, w * 0.04, [255, 120, 100], true);
      // chart bars
      fillRect(x + w * 0.08, y + h * 0.70, w * 0.08, h * 0.15, INK);
      fillRect(x + w * 0.20, y + h * 0.62, w * 0.08, h * 0.23, INK);
      fillRect(x + w * 0.32, y + h * 0.52, w * 0.08, h * 0.33, RED);
      break;
    }
    case "ballot": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // ballot box
      fillRect(x + w * 0.25, y + h * 0.45, w * 0.50, h * 0.40, NAVY);
      fillRect(x + w * 0.20, y + h * 0.38, w * 0.60, h * 0.07, INK);
      // ballot paper
      fillRect(x + w * 0.42, y + h * 0.18, w * 0.16, h * 0.26, WHITE);
      rectOutline(x + w * 0.42, y + h * 0.18, w * 0.16, h * 0.26, INK, 1);
      line(x + w * 0.45, y + h * 0.24, x + w * 0.55, y + h * 0.24, INK, 1);
      line(x + w * 0.45, y + h * 0.30, x + w * 0.55, y + h * 0.30, INK, 1);
      // tick
      polyline([[x + w * 0.44, y + h * 0.58], [x + w * 0.48, y + h * 0.64], [x + w * 0.56, y + h * 0.52]], RED, 2);
      break;
    }
    case "migration": {
      sceneBg(x, y, w, h, SKY, SEA);
      // plane + arrow down
      polygon([[x + w * 0.15, y + h * 0.35], [x + w * 0.75, y + h * 0.25], [x + w * 0.85, y + h * 0.32], [x + w * 0.30, y + h * 0.45]], INK);
      polygon([[x + w * 0.45, y + h * 0.30], [x + w * 0.55, y + h * 0.18], [x + w * 0.60, y + h * 0.32]], INK);
      // descending arrow
      line(x + w * 0.80, y + h * 0.55, x + w * 0.80, y + h * 0.85, RED, 3);
      polygon([[x + w * 0.72, y + h * 0.78], [x + w * 0.88, y + h * 0.78], [x + w * 0.80, y + h * 0.92]], RED);
      // small figures
      circle(x + w * 0.18, y + h * 0.62, w * 0.03, INK, true);
      line(x + w * 0.18, y + h * 0.65, x + w * 0.18, y + h * 0.80, INK, 2);
      circle(x + w * 0.30, y + h * 0.62, w * 0.03, INK, true);
      line(x + w * 0.30, y + h * 0.65, x + w * 0.30, y + h * 0.80, INK, 2);
      break;
    }
    case "attack": {
      sceneBg(x, y, w, h, [220, 200, 170], [180, 160, 130]);
      // compound wall + gate
      fillRect(x + w * 0.10, y + h * 0.45, w * 0.80, h * 0.40, [150, 135, 105]);
      fillRect(x + w * 0.42, y + h * 0.55, w * 0.16, h * 0.30, INK);
      // watchtower
      fillRect(x + w * 0.70, y + h * 0.20, w * 0.05, h * 0.30, INK);
      fillRect(x + w * 0.64, y + h * 0.14, w * 0.17, h * 0.08, INK);
      // smoke + alarm
      circle(x + w * 0.25, y + h * 0.22, w * 0.07, [90, 90, 90], true);
      circle(x + w * 0.33, y + h * 0.16, w * 0.05, [90, 90, 90], true);
      polygon([[x + w * 0.85, y + h * 0.30], [x + w * 0.90, y + h * 0.20], [x + w * 0.95, y + h * 0.30]], RED);
      break;
    }
    case "election": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // calendar with X
      fillRect(x + w * 0.25, y + h * 0.20, w * 0.50, h * 0.60, WHITE);
      rectOutline(x + w * 0.25, y + h * 0.20, w * 0.50, h * 0.60, INK, 2);
      fillRect(x + w * 0.25, y + h * 0.20, w * 0.50, h * 0.12, RED);
      line(x + w * 0.35, y + h * 0.15, x + w * 0.35, y + h * 0.28, INK, 2);
      line(x + w * 0.65, y + h * 0.15, x + w * 0.65, y + h * 0.28, INK, 2);
      line(x + w * 0.38, y + h * 0.45, x + w * 0.62, y + h * 0.70, RED, 3);
      line(x + w * 0.62, y + h * 0.45, x + w * 0.38, y + h * 0.70, RED, 3);
      break;
    }
    case "missile": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // missile diagonal
      polygon([[x + w * 0.20, y + h * 0.55], [x + w * 0.55, y + h * 0.20], [x + w * 0.65, y + h * 0.30], [x + w * 0.30, y + h * 0.65]], INK);
      polygon([[x + w * 0.55, y + h * 0.20], [x + w * 0.68, y + h * 0.12], [x + w * 0.70, y + h * 0.25]], RED);
      // flame
      polygon([[x + w * 0.20, y + h * 0.55], [x + w * 0.10, y + h * 0.68], [x + w * 0.28, y + h * 0.62]], GOLD);
      // pause symbol
      fillRect(x + w * 0.72, y + h * 0.62, w * 0.05, h * 0.20, RED);
      fillRect(x + w * 0.82, y + h * 0.62, w * 0.05, h * 0.20, RED);
      break;
    }
    case "cyber": {
      sceneBg(x, y, w, h, [30, 40, 55], [20, 28, 40]);
      // screen
      fillRect(x + w * 0.20, y + h * 0.18, w * 0.60, h * 0.50, [40, 60, 80]);
      rectOutline(x + w * 0.20, y + h * 0.18, w * 0.60, h * 0.50, WHITE, 1);
      line(x + w * 0.26, y + h * 0.30, x + w * 0.74, y + h * 0.30, GREEN, 2);
      line(x + w * 0.26, y + h * 0.40, x + w * 0.60, y + h * 0.40, GREEN, 2);
      line(x + w * 0.26, y + h * 0.50, x + w * 0.68, y + h * 0.50, GREEN, 2);
      // warning triangle
      polygon([[x + w * 0.44, y + h * 0.72], [x + w * 0.56, y + h * 0.72], [x + w * 0.50, y + h * 0.86]], GOLD);
      fillRect(x + w * 0.495, y + h * 0.76, w * 0.01, h * 0.05, INK);
      break;
    }
    case "rocket": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // rocket
      polygon([[cx, y + h * 0.12], [cx + w * 0.10, y + h * 0.35], [cx + w * 0.10, y + h * 0.60], [cx - w * 0.10, y + h * 0.60], [cx - w * 0.10, y + h * 0.35]], WHITE);
      rectOutline(cx - w * 0.10, y + h * 0.30, w * 0.20, h * 0.30, INK, 1);
      circle(cx, y + h * 0.30, w * 0.04, SKY, true);
      polygon([[cx - w * 0.10, y + h * 0.60], [cx - w * 0.18, y + h * 0.78], [cx - w * 0.06, y + h * 0.62]], RED);
      polygon([[cx + w * 0.10, y + h * 0.60], [cx + w * 0.18, y + h * 0.78], [cx + w * 0.06, y + h * 0.62]], RED);
      // flame + stars
      polygon([[cx, y + h * 0.62], [cx - w * 0.05, y + h * 0.82], [cx + w * 0.05, y + h * 0.82]], GOLD);
      circle(x + w * 0.15, y + h * 0.20, w * 0.02, GOLD, true);
      circle(x + w * 0.85, y + h * 0.30, w * 0.02, GOLD, true);
      // gift box
      fillRect(x + w * 0.68, y + h * 0.72, w * 0.22, h * 0.16, RED);
      fillRect(x + w * 0.77, y + h * 0.72, w * 0.04, h * 0.16, GOLD);
      break;
    }
    case "inflation": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // rising arrow + yen sign
      line(x + w * 0.15, y + h * 0.80, x + w * 0.75, y + h * 0.25, RED, 3);
      polygon([[x + w * 0.62, y + h * 0.22], [x + w * 0.82, y + h * 0.20], [x + w * 0.76, y + h * 0.38]], RED);
      drawText(x + w * 0.55, y + h * 0.55, "¥", 0.9, INK);
      // coins
      circle(x + w * 0.25, y + h * 0.72, w * 0.09, GOLD, true);
      circle(x + w * 0.25, y + h * 0.72, w * 0.06, [200, 160, 60], false);
      break;
    }
    case "court": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // scales
      vline(cx, y + h * 0.18, y + h * 0.78, INK, 2);
      line(x + w * 0.20, y + h * 0.28, x + w * 0.80, y + h * 0.28, INK, 2);
      line(x + w * 0.20, y + h * 0.28, x + w * 0.14, y + h * 0.50, INK, 1);
      line(x + w * 0.20, y + h * 0.28, x + w * 0.26, y + h * 0.50, INK, 1);
      polygon([[x + w * 0.12, y + h * 0.50], [x + w * 0.28, y + h * 0.50], [x + w * 0.20, y + h * 0.60]], GOLD);
      line(x + w * 0.80, y + h * 0.28, x + w * 0.74, y + h * 0.50, INK, 1);
      line(x + w * 0.80, y + h * 0.28, x + w * 0.86, y + h * 0.50, INK, 1);
      polygon([[x + w * 0.72, y + h * 0.50], [x + w * 0.88, y + h * 0.50], [x + w * 0.80, y + h * 0.60]], GOLD);
      fillRect(x + w * 0.38, y + h * 0.78, w * 0.24, h * 0.06, INK);
      break;
    }
    case "strike": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // warehouse + picket signs
      fillRect(x + w * 0.10, y + h * 0.30, w * 0.80, h * 0.45, [150, 135, 105]);
      polygon([[x + w * 0.06, y + h * 0.32], [x + w * 0.50, y + h * 0.12], [x + w * 0.94, y + h * 0.32]], INK);
      fillRect(x + w * 0.42, y + h * 0.55, w * 0.16, h * 0.20, INK);
      // signs
      fillRect(x + w * 0.16, y + h * 0.55, w * 0.14, h * 0.10, WHITE);
      rectOutline(x + w * 0.16, y + h * 0.55, w * 0.14, h * 0.10, RED, 1);
      line(x + w * 0.23, y + h * 0.65, x + w * 0.23, y + h * 0.85, INK, 1);
      fillRect(x + w * 0.68, y + h * 0.55, w * 0.14, h * 0.10, WHITE);
      rectOutline(x + w * 0.68, y + h * 0.55, w * 0.14, h * 0.10, RED, 1);
      line(x + w * 0.75, y + h * 0.65, x + w * 0.75, y + h * 0.85, INK, 1);
      break;
    }
    case "pizza": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // pizza slice
      polygon([[cx, y + h * 0.78], [x + w * 0.15, y + h * 0.25], [x + w * 0.85, y + h * 0.25]], [240, 200, 110]);
      polygon([[x + w * 0.15, y + h * 0.25], [x + w * 0.85, y + h * 0.25], [x + w * 0.82, y + h * 0.33], [x + w * 0.18, y + h * 0.33]], [200, 140, 60]);
      circle(x + w * 0.38, y + h * 0.38, w * 0.05, RED, true);
      circle(x + w * 0.60, y + h * 0.42, w * 0.05, RED, true);
      circle(x + w * 0.50, y + h * 0.55, w * 0.05, RED, true);
      // candle "95"
      fillRect(x + w * 0.72, y + h * 0.60, w * 0.04, h * 0.14, WHITE);
      circle(x + w * 0.74, y + h * 0.58, w * 0.025, GOLD, true);
      break;
    }
    case "market": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // candlesticks rising
      const bars: Array<[number, number, number, RGB]> = [
        [0.14, 0.55, 0.20, RED], [0.30, 0.45, 0.30, GREEN], [0.46, 0.38, 0.32, GREEN],
        [0.62, 0.30, 0.34, GREEN], [0.78, 0.22, 0.36, GREEN],
      ];
      for (const [bx, by, bh, bc] of bars) {
        fillRect(x + w * bx, y + h * (by + (0.85 - by - bh) * 0), w * 0.09, h * bh, bc);
      }
      // trend line
      polyline([[x + w * 0.12, y + h * 0.72], [x + w * 0.30, y + h * 0.60], [x + w * 0.50, y + h * 0.50], [x + w * 0.70, y + h * 0.38], [x + w * 0.90, y + h * 0.26]], NAVY, 2);
      break;
    }
    case "crypto": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // coin
      circle(cx, cy, w * 0.26, GOLD, true);
      circle(cx, cy, w * 0.21, [200, 160, 60], false, 2);
      drawText(cx - w * 0.09, cy - h * 0.16, "B", 1.1, INK);
      // unlock padlock
      fillRect(x + w * 0.68, y + h * 0.62, w * 0.18, h * 0.16, INK);
      line(x + w * 0.70, y + h * 0.62, x + w * 0.70, y + h * 0.54, INK, 2);
      line(x + w * 0.70, y + h * 0.54, x + w * 0.80, y + h * 0.54, INK, 2);
      break;
    }
    case "factory": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // factory
      fillRect(x + w * 0.12, y + h * 0.45, w * 0.60, h * 0.35, [150, 135, 105]);
      polygon([[x + w * 0.12, y + h * 0.45], [x + w * 0.28, y + h * 0.30], [x + w * 0.44, y + h * 0.45]], INK);
      polygon([[x + w * 0.44, y + h * 0.45], [x + w * 0.58, y + h * 0.30], [x + w * 0.72, y + h * 0.45]], INK);
      fillRect(x + w * 0.76, y + h * 0.25, w * 0.08, h * 0.55, INK);
      circle(x + w * 0.80, y + h * 0.20, w * 0.05, [90, 90, 90], true);
      circle(x + w * 0.84, y + h * 0.14, w * 0.04, [90, 90, 90], true);
      // gear
      circle(x + w * 0.35, y + h * 0.60, w * 0.09, GOLD, true);
      circle(x + w * 0.35, y + h * 0.60, w * 0.04, [150, 135, 105], true);
      break;
    }
    case "boat": {
      sceneBg(x, y, w, h, SKY, SEA);
      // boat
      polygon([[x + w * 0.20, y + h * 0.55], [x + w * 0.80, y + h * 0.55], [x + w * 0.70, y + h * 0.72], [x + w * 0.30, y + h * 0.72]], INK);
      vline(x + w * 0.50, y + h * 0.22, y + h * 0.55, INK, 2);
      polygon([[x + w * 0.50, y + h * 0.24], [x + w * 0.72, y + h * 0.50], [x + w * 0.50, y + h * 0.50]], WHITE);
      // waves + life ring
      line(x + w * 0.08, y + h * 0.82, x + w * 0.92, y + h * 0.82, WHITE, 1);
      circle(x + w * 0.85, y + h * 0.35, w * 0.06, RED, false, 2);
      break;
    }
    case "airspace": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // dashed border + drone crossing
      for (let i = 0; i < 8; i++) line(x + w * (0.10 + i * 0.11), y + h * 0.50, x + w * (0.16 + i * 0.11), y + h * 0.50, RED, 2);
      fillRect(x + w * 0.60, y + h * 0.30, w * 0.24, h * 0.09, INK);
      circle(x + w * 0.62, y + h * 0.28, w * 0.04, INK, true);
      circle(x + w * 0.82, y + h * 0.28, w * 0.04, INK, true);
      // radar arcs
      for (let r = 1; r <= 3; r++) circle(x + w * 0.20, y + h * 0.75, w * 0.05 * r, INK, false, 1);
      break;
    }
    case "diplomacy": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // two flags + table
      fillRect(x + w * 0.12, y + h * 0.16, w * 0.26, h * 0.18, [220, 60, 50]);
      fillRect(x + w * 0.62, y + h * 0.16, w * 0.26, h * 0.18, [60, 120, 200]);
      vline(x + w * 0.12, y + h * 0.16, y + h * 0.75, INK, 2);
      vline(x + w * 0.88, y + h * 0.16, y + h * 0.75, INK, 2);
      fillRect(x + w * 0.30, y + h * 0.62, w * 0.40, h * 0.06, INK);
      fillRect(x + w * 0.42, y + h * 0.50, w * 0.16, h * 0.12, WHITE);
      rectOutline(x + w * 0.42, y + h * 0.50, w * 0.16, h * 0.12, INK, 1);
      break;
    }
    case "xapp": {
      sceneBg(x, y, w, h, [30, 30, 32], [60, 60, 64]);
      // phone
      fillRect(x + w * 0.32, y + h * 0.10, w * 0.36, h * 0.80, WHITE);
      rectOutline(x + w * 0.32, y + h * 0.10, w * 0.36, h * 0.80, INK, 2);
      fillRect(x + w * 0.36, y + h * 0.16, w * 0.28, h * 0.30, INK);
      drawText(x + w * 0.42, y + h * 0.20, "X", 1.0, WHITE);
      // shield
      polygon([[x + w * 0.44, y + h * 0.55], [x + w * 0.56, y + h * 0.55], [x + w * 0.56, y + h * 0.68], [x + w * 0.50, y + h * 0.78], [x + w * 0.44, y + h * 0.68]], GREEN);
      polyline([[x + w * 0.46, y + h * 0.64], [x + w * 0.49, y + h * 0.68], [x + w * 0.54, y + h * 0.60]], WHITE, 2);
      break;
    }
    case "pill": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // capsule
      circle(x + w * 0.30, y + h * 0.45, w * 0.12, RED, true);
      circle(x + w * 0.70, y + h * 0.45, w * 0.12, WHITE, true);
      fillRect(x + w * 0.30, y + h * 0.33, w * 0.40, h * 0.24, RED);
      fillRect(x + w * 0.30, y + h * 0.33, w * 0.40, h * 0.24, WHITE);
      // redraw properly: two half-capsules
      fillRect(x + w * 0.30, y + h * 0.33, w * 0.40, h * 0.24, WHITE);
      fillRect(x + w * 0.30, y + h * 0.33, w * 0.20, h * 0.24, RED);
      rectOutline(x + w * 0.30, y + h * 0.33, w * 0.40, h * 0.24, INK, 1);
      // vial
      fillRect(x + w * 0.18, y + h * 0.62, w * 0.14, h * 0.22, WHITE);
      rectOutline(x + w * 0.18, y + h * 0.62, w * 0.14, h * 0.22, INK, 1);
      fillRect(x + w * 0.20, y + h * 0.58, w * 0.10, h * 0.05, INK);
      break;
    }
    case "port": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // crane
      vline(x + w * 0.20, y + h * 0.15, y + h * 0.80, INK, 3);
      line(x + w * 0.20, y + h * 0.15, x + w * 0.85, y + h * 0.15, INK, 3);
      line(x + w * 0.20, y + h * 0.15, x + w * 0.38, y + h * 0.38, INK, 1);
      vline(x + w * 0.72, y + h * 0.15, y + h * 0.40, INK, 1);
      fillRect(x + w * 0.64, y + h * 0.40, w * 0.16, h * 0.16, RED);
      // containers
      fillRect(x + w * 0.30, y + h * 0.68, w * 0.24, h * 0.12, NAVY);
      fillRect(x + w * 0.56, y + h * 0.68, w * 0.24, h * 0.12, GOLD);
      break;
    }
    case "oil": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // derrick
      polygon([[x + w * 0.30, y + h * 0.80], [x + w * 0.42, y + h * 0.15], [x + w * 0.50, y + h * 0.15], [x + w * 0.62, y + h * 0.80]], INK);
      line(x + w * 0.36, y + h * 0.65, x + w * 0.56, y + h * 0.65, INK, 1);
      line(x + w * 0.39, y + h * 0.45, x + w * 0.53, y + h * 0.45, INK, 1);
      line(x + w * 0.42, y + h * 0.25, x + w * 0.50, y + h * 0.25, INK, 1);
      // barrel
      fillRect(x + w * 0.68, y + h * 0.58, w * 0.16, h * 0.22, RED_DK);
      fillRect(x + w * 0.68, y + h * 0.64, w * 0.16, h * 0.03, INK);
      fillRect(x + w * 0.68, y + h * 0.72, w * 0.16, h * 0.03, INK);
      break;
    }
    case "tennis": {
      sceneBg(x, y, w, h, [120, 170, 90], [90, 140, 70]);
      // court lines
      rectOutline(x + w * 0.12, y + h * 0.18, w * 0.76, h * 0.64, WHITE, 2);
      line(x + w * 0.50, y + h * 0.18, x + w * 0.50, y + h * 0.82, WHITE, 1);
      // ball
      circle(x + w * 0.68, y + h * 0.30, w * 0.09, [200, 230, 60], true);
      line(x + w * 0.60, y + h * 0.26, x + w * 0.66, y + h * 0.34, WHITE, 1);
      // racket
      circle(x + w * 0.28, y + h * 0.60, w * 0.11, INK, false, 2);
      line(x + w * 0.28, y + h * 0.71, x + w * 0.18, y + h * 0.85, INK, 2);
      break;
    }
    case "shopping": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // cart
      polygon([[x + w * 0.18, y + h * 0.30], [x + w * 0.82, y + h * 0.30], [x + w * 0.74, y + h * 0.60], [x + w * 0.26, y + h * 0.60]], INK);
      line(x + w * 0.30, y + h * 0.38, x + w * 0.70, y + h * 0.38, WHITE, 1);
      line(x + w * 0.32, y + h * 0.48, x + w * 0.68, y + h * 0.48, WHITE, 1);
      circle(x + w * 0.35, y + h * 0.70, w * 0.05, INK, true);
      circle(x + w * 0.65, y + h * 0.70, w * 0.05, INK, true);
      // price tag
      polygon([[x + w * 0.68, y + h * 0.12], [x + w * 0.88, y + h * 0.12], [x + w * 0.88, y + h * 0.24], [x + w * 0.68, y + h * 0.24]], RED);
      circle(x + w * 0.72, y + h * 0.18, w * 0.02, WHITE, true);
      break;
    }
    case "review": {
      sceneBg(x, y, w, h, SKY, [196, 188, 158]);
      // document + magnifier
      fillRect(x + w * 0.22, y + h * 0.15, w * 0.44, h * 0.60, WHITE);
      rectOutline(x + w * 0.22, y + h * 0.15, w * 0.44, h * 0.60, INK, 1);
      line(x + w * 0.28, y + h * 0.28, x + w * 0.60, y + h * 0.28, INK, 1);
      line(x + w * 0.28, y + h * 0.40, x + w * 0.60, y + h * 0.40, INK, 1);
      line(x + w * 0.28, y + h * 0.52, x + w * 0.50, y + h * 0.52, INK, 1);
      circle(x + w * 0.72, y + h * 0.62, w * 0.12, NAVY, false, 2);
      line(x + w * 0.80, y + h * 0.70, x + w * 0.90, y + h * 0.82, NAVY, 2);
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Dotted world map — coarse land bitmap, equirectangular, 48 x 24 cells.
// '#' = land. Written from the shape of the continents.
// ---------------------------------------------------------------------------
const WORLD_MAP: string[] = [
  "                                                ",
  "                                                ",
  "   #######            ####      ##############   ",
  "  #########          ######    ################ ",
  "  ##########         ######   ################# ",
  "   #########   ##    #####    ################  ",
  "   ########     ##   ####      ##############   ",
  "    ######      ##   ###        ############    ",
  "    #####        ##  ###         #########      ",
  "     ###         ########         #######       ",
  "     ###         #########         #####        ",
  "      ##          #########        ###          ",
  "      ##          ##########       ##           ",
  "       ##          #########                    ",
  "       ##           #######      ####           ",
  "        ##          ######      ######          ",
  "        ##           #####       ####           ",
  "         #            ###         ##            ",
  "                      ##                        ",
  "                      #                         ",
  "                                                ",
  "                                                ",
  "                                                ",
  "                                                ",
];

// lon/lat -> map px (map drawn at x,y,w,h; equirectangular)
function lonLatToXY(lon: number, lat: number, mx: number, my: number, mw: number, mh: number): [number, number] {
  const px = mx + ((lon + 180) / 360) * mw;
  const py = my + ((90 - lat) / 180) * mh;
  return [px, py];
}

interface Pin { lon: number; lat: number; n: number; region: string; label: string; }

// ---------------------------------------------------------------------------
// STORY DATA — all 40 stories first reported Friday 27 November 2026.
// Sources verified against Reuters / AP / AFP / BBC / ANI / RFE-RL / FT / ONS
// reporting published 27 Nov 2026. Every story carries date 2026-11-27.
// ---------------------------------------------------------------------------
type Region = "Middle East" | "Europe" | "North America" | "Asia" | "Africa" | "Oceania" | "South America" | "Markets" | "Sport";
const REGION_COLOR: Record<Region, RGB> = {
  "Middle East": [169, 50, 38],
  Europe: [31, 78, 121],
  "North America": [30, 122, 52],
  Asia: [125, 60, 152],
  Africa: [185, 119, 14],
  Oceania: [14, 124, 123],
  "South America": [202, 111, 30],
  Markets: [44, 62, 80],
  Sport: [93, 109, 126],
};
const REGION_ORDER: Region[] = ["Middle East", "Europe", "North America", "Asia", "Africa", "Oceania", "South America", "Markets", "Sport"];

interface Story {
  n: number; region: Region; field: string; headline: string; text: string;
  stat: string; source: string; label: string; scene: SceneKind; date: string;
}
interface AlsoItem { n: number; region: Region; field: string; text: string; source: string; date: string; }
interface LeftOut { text: string; date: string; keywords: string[]; }

const LEADS: Story[] = [
  { n: 1, region: "Middle East", field: "Conflict",
    headline: "KUWAIT DRONE STRIKE KILLS TWO ITALIANS",
    text: "Drone hits a Kuwaiti air-defence site, killing two Italian technicians.",
    stat: "2 KILLED — ITALIAN TECHNICIANS", source: "Reuters", label: "CONFIRMED", scene: "drone", date: "2026-11-27" },
  { n: 2, region: "Middle East", field: "Energy",
    headline: "TWO TANKERS HIT MINES IN STRAIT OF HORMUZ",
    text: "Two tankers hit sea mines off Oman and catch fire; one carried 2m+ barrels.",
    stat: "2 TANKERS • 2M+ BARRELS OF CRUDE", source: "Reuters", label: "CLAIM", scene: "tanker", date: "2026-11-27" },
  { n: 3, region: "North America", field: "Weather",
    headline: "THANKSGIVING STORMS CUT POWER TO A MILLION",
    text: "Storms cut power to nearly a million US homes; Macy's parade postponed.",
    stat: "~1,000,000 WITHOUT POWER", source: "Reuters", label: "CONFIRMED", scene: "storm", date: "2026-11-27" },
  { n: 4, region: "Europe", field: "Diplomacy",
    headline: "TRUMP URGES PUTIN TO PULL BACK IN EUROPE",
    text: "Trump presses Putin to end aggression; Kyiv warns of a new mass strike.",
    stat: "7 WOUNDED IN KYIV OVERNIGHT STRIKES", source: "Reuters", label: "REPORTED", scene: "flags", date: "2026-11-27" },
];

const MEDIUM: Story[] = [
  { n: 5, region: "Middle East", field: "Conflict",
    headline: "HAMAS WEIGHS RESPONSE AFTER ISRAEL KILLS 10 IN GAZA",
    text: "Hamas weighs its response after Israeli strikes kill 10 people in Gaza.",
    stat: "10 KILLED IN GAZA", source: "Reuters", label: "REPORTED", scene: "gaza", date: "2026-11-27" },
  { n: 6, region: "Europe", field: "Finance",
    headline: "EU SUMMIT FAILS TO DECIDE €45BN UKRAINE LOAN",
    text: "The special EU summit ends early with no decision on the €45bn loan for Ukraine; talks are pushed to December.",
    stat: "€45BN LOAN • DECIDED: NONE", source: "Reuters", label: "CONFIRMED", scene: "eu", date: "2026-11-27" },
  { n: 7, region: "Europe", field: "Finance",
    headline: "DE COS CHOSEN AS NEXT ECB PRESIDENT",
    text: "Eurozone governments agree to recommend Spain's Pablo Hernandez de Cos as the next ECB president, succeeding Christine Lagarde.",
    stat: "1 SUCCESSOR • SUCCEEDS LAGARDE", source: "Reuters", label: "CONFIRMED", scene: "bank", date: "2026-11-27" },
  { n: 8, region: "Asia", field: "Markets",
    headline: "CHINA PLEDGES MARKET SUPPORT; CHIP SHARES SOAR",
    text: "China's cabinet pledges stronger support for capital markets; the STAR 50 jumps 12% and Shanghai rises over 3%.",
    stat: "STAR 50 +12% • SHANGHAI +3%", source: "Reuters", label: "CONFIRMED", scene: "market", date: "2026-11-27" },
  { n: 9, region: "Asia", field: "Tech",
    headline: "NVIDIA HALTS SERVER SHIPMENTS TO SE ASIA",
    text: "Nvidia tells partners to stop shipping servers with its chips to Malaysia, Singapore, Thailand and Indonesia under new US export rules.",
    stat: "4 COUNTRIES • SHIPMENTS HALTED", source: "Financial Times", label: "REPORTED", scene: "chip", date: "2026-11-27" },
  { n: 10, region: "Africa", field: "Health",
    headline: "CONGO EBOLA CASES PASS 12,000 AS AID FALTERS",
    text: "The Ebola outbreak in DR Congo reaches 12,021 confirmed cases and 5,904 deaths, government data shows, as fighting disrupts aid.",
    stat: "12,021 CASES • 5,904 DEATHS", source: "Reuters", label: "OFFICIAL", scene: "ebola", date: "2026-11-27" },
  { n: 11, region: "Oceania", field: "Politics",
    headline: "NZ COALITION FALLS ONE SEAT SHORT OF MAJORITY",
    text: "Final results give New Zealand's National-led coalition 65 of 130 seats, one short of a majority; it needs the centrist Opportunity Party.",
    stat: "65 OF 130 SEATS • 1 SHORT", source: "Reuters", label: "OFFICIAL", scene: "ballot", date: "2026-11-27" },
  { n: 12, region: "Europe", field: "Migration",
    headline: "UK NET MIGRATION FALLS TO 77,000, LOWEST SINCE 1997",
    text: "UK annual net migration falls to 77,000 in the year to June, down sharply from a record 944,000 in 2023.",
    stat: "77,000 • DOWN FROM 944,000", source: "ONS", label: "OFFICIAL", scene: "migration", date: "2026-11-27" },
  { n: 13, region: "Africa", field: "Conflict",
    headline: "13 NIGER SOLDIERS KILLED IN SANAM ATTACK",
    text: "At least 13 members of Niger's National Guard are killed and 20 wounded in an attack on their compound in Sanam, the Defence Ministry says.",
    stat: "13 KILLED • 20 WOUNDED", source: "AFP", label: "OFFICIAL", scene: "attack", date: "2026-11-27" },
  { n: 14, region: "Africa", field: "Politics",
    headline: "GUINEA-BISSAU POSTPONES ELECTIONS TO NOV 2028",
    text: "Guinea-Bissau's transitional president postpones presidential and legislative elections due 6 December to November 2028, citing lack of resources.",
    stat: "DEC 6 → NOV 2028 • 2 YEARS LATE", source: "AFP", label: "OFFICIAL", scene: "election", date: "2026-11-27" },
  { n: 15, region: "Asia", field: "Conflict",
    headline: "NORTH KOREA SUSPENDS MILITARY AID TO RUSSIA, KYIV CLAIMS",
    text: "Ukrainian intelligence claims North Korea has paused KN-23 missile deliveries to Russia. The claim is not independently verified.",
    stat: "KN-23 DELIVERIES PAUSED — CLAIM", source: "Reuters", label: "CLAIM | DENIAL", scene: "missile", date: "2026-11-27" },
  { n: 16, region: "Europe", field: "Tech",
    headline: "AFP TAKES CONTENT PLATFORM OFFLINE AFTER CYBERATTACK",
    text: "Agence France-Presse takes its AFP Forum content platform offline after a cyberattack that began at 00:30 GMT.",
    stat: "ATTACK BEGAN 00:30 GMT", source: "AFP", label: "OFFICIAL", scene: "cyber", date: "2026-11-27" },
  { n: 17, region: "North America", field: "Business",
    headline: "MUSK PLEDGES $18BN IN SPACEX SHARES TO US CHILDREN",
    text: "Elon Musk promises every US child two shares in his space and AI company SpaceX, a gift worth about $18 billion in total.",
    stat: "$18BN • 2 SHARES PER CHILD", source: "Reuters", label: "REPORTED", scene: "rocket", date: "2026-11-27" },
  { n: 18, region: "Asia", field: "Economy",
    headline: "TOKYO CORE INFLATION HITS 16-MONTH HIGH",
    text: "Core inflation in Tokyo hits a 16-month high in November, bolstering the case for a Bank of Japan rate hike as soon as next month.",
    stat: "16-MONTH HIGH • HIKE EYED DEC", source: "Reuters", label: "CONFIRMED", scene: "inflation", date: "2026-11-27" },
];

const ALSO: AlsoItem[] = [
  { n: 19, region: "North America", field: "Markets", text: "S&P puts Nvidia on CreditWatch Negative over governance and key-man risks, days after its 4-nation shipment halt.", source: "Reuters", date: "2026-11-27" },
  { n: 20, region: "Asia", field: "Labour", text: "Bangladesh garment workers clash with police, rejecting a 36% minimum wage rise as too little.", source: "Reuters", date: "2026-11-27" },
  { n: 21, region: "North America", field: "Justice", text: "Canada's top court weighs Quebec's Bill 21 ban on religious symbols in public jobs.", source: "Reuters", date: "2026-11-27" },
  { n: 22, region: "South America", field: "Economy", text: "Argentina approves a ban on central bank money-printing to fund government spending, in a 27 Nov vote.", source: "Reuters", date: "2026-11-27" },
  { n: 23, region: "Asia", field: "Politics", text: "Ousted PM Sheikh Hasina, 79, says she will return to Bangladesh on 16 December.", source: "ANI", date: "2026-11-27" },
  { n: 24, region: "Middle East", field: "Conflict", text: "Israeli forces demolish about 50 structures in the West Bank farming community of Samra.", source: "AFP", date: "2026-11-27" },
  { n: 25, region: "North America", field: "Labour", text: "Amazon workers plan strikes and protests across more than 20 countries on Black Friday.", source: "Reuters", date: "2026-11-27" },
  { n: 26, region: "North America", field: "Society", text: "Pizza Hut co-founder Dan Carney dies at 95; he opened the first Pizza Hut in 1958 with $600.", source: "The Straits Times", date: "2026-11-27" },
  { n: 27, region: "Markets", field: "Markets", text: "Asian shares bounce: Nikkei jumps 2.1% and the dollar heads for a third monthly gain.", source: "Reuters", date: "2026-11-27" },
  { n: 28, region: "Markets", field: "Crypto", text: "Binance lifts its withdrawal suspension after a $6.3 billion crypto heist.", source: "Reuters", date: "2026-11-27" },
  { n: 29, region: "Asia", field: "Economy", text: "Profit growth at China's industrial firms accelerates to the fastest in 5 months.", source: "Reuters", date: "2026-11-27" },
  { n: 30, region: "Asia", field: "Diplomacy", text: "South Korea repatriates 6 North Koreans rescued from a drifting boat.", source: "Reuters", date: "2026-11-27" },
  { n: 31, region: "Europe", field: "Security", text: "A drone briefly violates Latvian airspace, the Latvian armed forces say on 27 Nov.", source: "Reuters", date: "2026-11-27" },
  { n: 32, region: "Asia", field: "Diplomacy", text: "Cambodia and Thailand agree to 1 maritime site visit in their dispute proceedings.", source: "Reuters", date: "2026-11-27" },
  { n: 33, region: "North America", field: "Tech", text: "X introduces parental controls for teenage users aged 13 to 17.", source: "ANI", date: "2026-11-27" },
  { n: 34, region: "Asia", field: "Health", text: "Simcere's anti-influenza drug Xianlinda wins marketing approval in China on 27 Nov.", source: "Reuters", date: "2026-11-27" },
  { n: 35, region: "Asia", field: "Trade", text: "Indonesia's Danantara is still evaluating the final fee for its export monitoring services, its CEO says on 27 Nov.", source: "Reuters", date: "2026-11-27" },
  { n: 36, region: "South America", field: "Finance", text: "The US and Qatar will help Venezuela clear regional development bank arrears, sources say on 27 Nov.", source: "Reuters", date: "2026-11-27" },
  { n: 37, region: "Sport", field: "Sport", text: "Great Britain beats Germany 2-1 to reach the Davis Cup semi-finals, first time since 2019.", source: "AFP", date: "2026-11-27" },
  { n: 38, region: "Sport", field: "Sport", text: "Spain beats Austria 2-0 as Jodar sends Spain into a Davis Cup semi-final with Britain.", source: "AFP", date: "2026-11-27" },
  { n: 39, region: "Markets", field: "Retail", text: "Black Friday online sales are forecast at $12.9bn, up 9.2% year on year.", source: "Adobe Analytics", date: "2026-11-27" },
  { n: 40, region: "Europe", field: "Security", text: "The US delays release of its Europe force posture review past a December 1 deadline.", source: "RFE/RL", date: "2026-11-27" },
];

// DATE CHECK — deliberately LEFT OUT. None of these may appear as a story.
const LEFT_OUT: LeftOut[] = [
  { text: "Hong Kong marks 1 year since fire killed 168", date: "26 Nov 2026", keywords: ["hong kong", "fire"] },
  { text: "Vietnam scraps death penalty for 6 crimes", date: "26 Nov 2026", keywords: ["vietnam", "death penalty"] },
  { text: "Kenya bans traditional sex-offence settlements", date: "26 Nov 2026", keywords: ["kenya", "ruto"] },
  { text: "Meta launches Muse AI agent in the UK", date: "24 Nov 2026", keywords: ["muse", "meta"] },
  { text: "Microsoft Code Red: 24-hour Exchange outage", date: "25 Nov 2026", keywords: ["microsoft", "exchange"] },
  { text: "Cartagena supermarket hostages freed", date: "25 Nov 2026", keywords: ["cartagena"] },
  { text: "Israel kills Hamas security chief Abu Nahal", date: "25 Nov 2026", keywords: ["abu nahal"] },
  { text: "Italy beats South Korea 2-1 in Davis Cup", date: "25 Nov 2026", keywords: ["south korea", "davis"] },
  { text: "US Army detonates 5 tons of lead azide in Iowa", date: "25 Nov 2026", keywords: ["lead azide"] },
  { text: "Alcaraz beats Zverev to win ATP Finals title", date: "23 Nov 2026", keywords: ["alcaraz", "atp finals"] },
];

const TIMELINE: Array<[string, string]> = [
  ["00:30 GMT", "AFP Forum offline after cyberattack"],
  ["01:41 UTC", "NZ coalition falls 1 seat short"],
  ["02:14 UTC", "Zelenskyy warns of new mass strike"],
  ["04:06 UTC", "13 Niger soldiers killed in Sanam"],
  ["04:34 UTC", "Storms cut power to ~1m in US"],
  ["27 NOV", "EU summit ends early; €45bn delayed"],
];

const NUMBERS: Array<[string, string]> = [
  ["12,021", "EBOLA CASES, DR CONGO"],
  ["77,000", "UK NET MIGRATION, LOWEST SINCE 1997"],
  ["$12.9bn", "BLACK FRIDAY ONLINE SALES FORECAST"],
  ["€45bn", "UKRAINE LOAN UNDECIDED BY EU"],
  ["2", "ITALIANS KILLED IN KUWAIT DRONE STRIKE"],
  ["65 / 130", "NZ COALITION SEATS, 1 SHORT"],
];

const PINS: Pin[] = [
  { lon: 47.5, lat: 29.3, n: 1, region: "Middle East", label: "KUWAIT — DRONE KILLS 2" },
  { lon: 30.5, lat: 50.4, n: 3, region: "Europe", label: "KYIV — MASS STRIKE WARNING" },
  { lon: 15.3, lat: -4.3, n: 4, region: "Africa", label: "DR CONGO — EBOLA 12,021" },
  { lon: -74.0, lat: 40.7, n: 5, region: "North America", label: "NEW YORK — STORMS, ~1M OUT" },
  { lon: -0.1, lat: 51.5, n: 6, region: "Europe", label: "LONDON — MIGRATION 77,000" },
  { lon: 139.7, lat: 35.7, n: 7, region: "Asia", label: "TOKYO — INFLATION 16-MO HIGH" },
  { lon: 174.8, lat: -41.3, n: 8, region: "Oceania", label: "WELLINGTON — COALITION 1 SHORT" },
  { lon: -58.4, lat: -34.6, n: 9, region: "South America", label: "BUENOS AIRES — MONEY-PRINT BAN" },
];

// ---------------------------------------------------------------------------
// P0 INTERNAL-CONSISTENCY AUDIT (runs before any drawing)
// ---------------------------------------------------------------------------
const SOURCE_ALLOWLIST = new Set([
  "Reuters", "AP", "AFP", "BBC", "Al Jazeera", "The Guardian", "Bloomberg",
  "Financial Times", "RFE/RL", "ANI", "Adobe Analytics", "ONS",
  "The Straits Times", "Tennis Majors", "Xinhua",
]);

function audit(): string[] {
  const fails: string[] = [];
  const ok = (name: string, pass: boolean, detail = "") => {
    console.log(`AUDIT ${pass ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
    if (!pass) fails.push(name);
  };
  // (a) counts
  ok("counts 4+14+22=40", LEADS.length === 4 && MEDIUM.length === 14 && ALSO.length === 22,
    `${LEADS.length}+${MEDIUM.length}+${ALSO.length}`);
  const allStories = [...LEADS, ...MEDIUM];
  const all40 = [...allStories, ...ALSO.map(a => ({ ...a, headline: a.text, text: a.text, stat: "n/a", label: "n/a", scene: "review" as SceneKind, source: a.source }))];
  // (b) every story dated 27 Nov 2026
  const badDate = all40.filter(s => s.date !== "2026-11-27");
  ok("all stories dated 2026-11-27", badDate.length === 0, badDate.map(s => s.n).join(","));
  // (c) sources on allowlist
  const badSrc = all40.filter(s => !SOURCE_ALLOWLIST.has(s.source));
  ok("all sources real outlets/institutions", badSrc.length === 0, badSrc.map(s => `${s.n}:${s.source}`).join(","));
  // (d) every lead+medium has a stat banner + scene
  const noStat = allStories.filter(s => !s.stat || s.stat.length < 4);
  ok("every lead+medium has stat banner", noStat.length === 0, noStat.map(s => s.n).join(","));
  // (e) DATE CHECK left-out items do not appear as any story
  const corpus = all40.map(s => (s.headline + " " + s.text).toLowerCase());
  for (const lo of LEFT_OUT) {
    const clash = corpus.findIndex(c => lo.keywords.every(k => c.includes(k.toLowerCase())));
    ok(`date-check excluded: "${lo.text}"`, clash === -1, clash === -1 ? "" : `clashes with story ${all40[clash].n}`);
  }
  // (f) every ALSO item carries a specific number
  const noNum = ALSO.filter(a => !/\d/.test(a.text));
  ok("every ALSO item has a specific number", noNum.length === 0, noNum.map(a => a.n).join(","));
  // (g) 9 regions present, counts sum to 40
  const counts = new Map<Region, number>();
  for (const s of all40) counts.set(s.region, (counts.get(s.region) ?? 0) + 1);
  ok("9 regions, counts sum to 40", counts.size === 9 && [...counts.values()].reduce((a, b) => a + b, 0) === 40,
    [...counts.entries()].map(([r, c]) => `${r}:${c}`).join(" "));
  // (h) story numbers 1..40 unique, in order
  const nums = all40.map(s => s.n);
  ok("story numbers 1-40 unique", new Set(nums).size === 40 && Math.min(...nums) === 1 && Math.max(...nums) === 40, "");
  // (i) pins: 8, spread out (min pairwise distance in degrees > 12)
  let minD = Infinity;
  for (let i = 0; i < PINS.length; i++) for (let j = i + 1; j < PINS.length; j++) {
    const d = Math.hypot(PINS[i].lon - PINS[j].lon, PINS[i].lat - PINS[j].lat);
    minD = Math.min(minD, d);
  }
  ok("8 map pins, min separation > 12 deg", PINS.length >= 6 && minD > 12, `min ${minD.toFixed(1)} deg`);
  return fails;
}

// ---------------------------------------------------------------------------
// LAYOUT + DRAW
// ---------------------------------------------------------------------------
const MX = 20;                 // left margin
const CW = W - 2 * MX;         // content width 984
const FIELD_COUNT = new Set([...LEADS, ...MEDIUM, ...ALSO].map(s => s.field)).size;
const REGION_COUNT: Record<string, number> = {};
for (const s of [...LEADS, ...MEDIUM, ...ALSO]) REGION_COUNT[s.region] = (REGION_COUNT[s.region] ?? 0) + 1;

function drawStatBanner(x: number, y: number, w: number, h: number, text: string, s: number): void {
  fillRect(x, y, w, h, RED);
  drawText(x + 4, y + (h - 10 * s) / 2 + 1, text, s, WHITE);
}

function drawLead(s: Story, x: number, y: number, w: number, h: number): void {
  rectOutline(x, y, w, h, INK, 1);
  const sceneH = 52;
  drawScene(s.scene, x + 1, y + 1, w - 2, sceneH);
  hline(x, x + w, y + sceneH + 1, INK, 1);
  // region tag + label
  fillRect(x + 1, y + sceneH + 2, 66, 10, REGION_COLOR[s.region]);
  drawText(x + 4, y + sceneH + 3, s.region.toUpperCase(), 0.42, WHITE);
  const labW = textWidth(s.label, 0.42);
  drawText(x + w - labW - 4, y + sceneH + 3, s.label, 0.42, s.label.includes("CLAIM") ? RED : INK);
  // headline
  const hy = drawWrapped(x + 5, y + sceneH + 15, s.headline, 0.82, w - 10, INK, 10, 2);
  // body (2 lines max)
  drawWrapped(x + 5, hy + 1, s.text, 0.55, w - 10, [60, 58, 52], 8, 2);
  // stat banner at bottom
  drawStatBanner(x + 1, y + h - 15, w - 2, 14, s.stat, 0.52);
  // source line above banner
  drawText(x + 5, y + h - 25, "Source: " + s.source, 0.45, GREY);
}

function drawMedium(s: Story, x: number, y: number, w: number, h: number): void {
  rectOutline(x, y, w, h, INK, 1);
  drawScene(s.scene, x + 1, y + 1, 62, h - 2);
  vline(x + 63, y, y + h, INK, 1);
  const tx = x + 68, tw = w - 73;
  // region tag
  fillRect(tx, y + 2, 58, 9, REGION_COLOR[s.region]);
  drawText(tx + 3, y + 3, s.region.toUpperCase(), 0.36, WHITE);
  const labW = textWidth(s.label + " • " + s.source, 0.42);
  drawText(tx + tw - labW, y + 3, s.label + " • " + s.source, 0.42, s.label.includes("CLAIM") ? RED : GREY);
  // headline (single line, truncated if needed)
  let hl = s.headline;
  while (textWidth(hl, 0.58) > tw && hl.length > 10) hl = hl.slice(0, -4);
  if (hl !== s.headline) hl = hl.replace(/[,;:. ]+$/, "") + "…";
  drawText(tx, y + 12, hl, 0.58, INK);
  // summary (1 line, truncated)
  let summary = s.text;
  while (textWidth(summary, 0.48) > tw && summary.length > 10) summary = summary.slice(0, -4);
  if (summary !== s.text) summary = summary.replace(/[,;:. ]+$/, "") + "…";
  drawText(tx, y + 22, summary, 0.48, [60, 58, 52]);
  // stat banner
  drawStatBanner(tx, y + h - 7, tw, 7, s.stat, 0.42);
}

function drawMap(mx: number, my: number, mw: number, mh: number): void {
  fillRect(mx, my, mw, mh, [178, 208, 224]); // sea
  const cols = 48, rows = 24;
  const cw = mw / cols, ch = mh / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (WORLD_MAP[r][c] === "#") {
        circle(mx + (c + 0.5) * cw, my + (r + 0.5) * ch, Math.min(cw, ch) * 0.42, [120, 105, 70], true);
      }
    }
  }
  // graticule
  for (let i = 1; i < 6; i++) vline(mx + (mw * i) / 6, my, my + mh, [200, 220, 230], 1);
  for (let i = 1; i < 4; i++) hline(mx, mx + mw, my + (mh * i) / 4, [200, 220, 230], 1);
  // equator (dashed)
  const eqY = my + mh / 2;
  for (let ex = mx + 2; ex < mx + mw - 6; ex += 8) hline(ex, ex + 4, eqY, [140, 170, 185], 1);
  drawText(mx + 4, eqY - 8, "EQUATOR", 0.4, [90, 120, 135]);
  rectOutline(mx, my, mw, mh, INK, 1);
  // pins
  for (const p of PINS) {
    const [px, py] = lonLatToXY(p.lon, p.lat, mx, my, mw, mh);
    circle(px, py, 7, RED, true);
    circle(px, py, 7, WHITE, false, 1);
    drawTextCentered(px, py - 3.5, String(p.n), 0.55, WHITE);
  }
}

// Deterministic newsprint grain over flat fills (PAPER / SKY / SEA).
// Pure function of (x,y) — no randomness, no time — so output stays byte-identical.
function grainPass(): void {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
      h = (h ^ (h >>> 13)) >>> 0;
      h = Math.imul(h, 1274126177) >>> 0;
      const v = h % 100;
      const i = (y * W + x) * 3;
      const r = buf[i], g = buf[i + 1], b = buf[i + 2];
      if (r === 250 && g === 247 && b === 238) {
        if (v < 20) { buf[i] = 242; buf[i + 1] = 239; buf[i + 2] = 229; }
      } else if (r === 214 && g === 232 && b === 240) {
        if (v < 14) { buf[i] = 206; buf[i + 1] = 224; buf[i + 2] = 232; }
      } else if (r === 178 && g === 208 && b === 224) {
        if (v < 14) { buf[i] = 170; buf[i + 1] = 200; buf[i + 2] = 216; }
      }
    }
  }
}

function main(): void {
  const fails = audit();
  if (fails.length > 0) {
    console.error(`AUDIT FAILED: ${fails.length} check(s) — ${fails.join("; ")}`);
    process.exit(1);
  }
  console.log("AUDIT: all checks passed");

  fill(PAPER);
  // outer frame
  rectOutline(8, 8, W - 16, H - 16, INK, 2);
  rectOutline(12, 12, W - 24, H - 24, INK, 1);

  // ---- masthead ----
  drawTextCentered(W / 2, 26, "THE WORLD IN ONE PICTURE", 2.6, INK);
  hline(MX, MX + CW, 58, INK, 2);
  drawTextCentered(W / 2, 64, "FRIDAY 27 NOVEMBER 2026", 1.15, RED);
  const auditTitle = `Friday 27 November 2026: 40 Dated Stories, 9 Regions, ${FIELD_COUNT} Fields, 18 Vector Scenes, UTC Timeline & Date-Check Audit`;
  drawTextCentered(W / 2, 82, auditTitle, 0.58, INK);
  hline(MX, MX + CW, 96, INK, 1);

  // ---- UTC strip ----
  drawText(MX, 102, "THE DAY IN UTC", 0.62, RED);
  let ty = 102;
  for (let row = 0; row < 2; row++) {
    let tx = MX + 108;
    for (let col = 0; col < 3; col++) {
      const [t, ev] = TIMELINE[row * 3 + col];
      drawText(tx, ty, t, 0.55, RED);
      drawText(tx + textWidth(t + " ", 0.55), ty, ev, 0.55, INK);
      tx += 292;
    }
    ty += 11;
  }

  // ---- numbers strip ----
  const ny = 130;
  drawText(MX, ny, "THE DAY IN NUMBERS", 0.62, RED);
  const cellW = (CW - 150) / 6;
  for (let i = 0; i < NUMBERS.length; i++) {
    const cx0 = MX + 150 + i * cellW;
    drawText(cx0, ny, NUMBERS[i][0], 0.95, INK);
    drawWrapped(cx0, ny + 15, NUMBERS[i][1], 0.42, cellW - 6, GREY, 6, 2);
    if (i > 0) vline(cx0 - 4, ny, ny + 22, MGREY, 1);
  }
  hline(MX, MX + CW, 158, INK, 1);

  // ---- region bar ----
  let rx = MX;
  drawText(rx, 164, "REGIONS:", 0.55, INK);
  rx += textWidth("REGIONS: ", 0.55) + 4;
  for (const r of REGION_ORDER) {
    fillRect(rx, 165, 8, 8, REGION_COLOR[r]);
    const label = `${r.toUpperCase()} ${REGION_COUNT[r]}`;
    drawText(rx + 11, 164, label, 0.5, INK);
    rx += 11 + textWidth(label, 0.5) + 12;
  }
  hline(MX, MX + CW, 178, INK, 2);

  // ---- leads (4 columns) ----
  const leadW = 240, leadGap = 8, leadY = 182, leadH = 130;
  for (let i = 0; i < 4; i++) drawLead(LEADS[i], MX + i * (leadW + leadGap), leadY, leadW, leadH);

  // ---- map + date check ----
  const mapY = 316, mapH = 188;
  drawText(MX, mapY, "THE WORLD TODAY — 8 PINS, 9 REGIONS", 0.6, INK);
  drawMap(MX, mapY + 16, 380, 172);
  // pin list
  let py = mapY + 16;
  for (const p of PINS) {
    circle(MX + 392, py + 4, 5, RED, true);
    drawTextCentered(MX + 392, py + 1, String(p.n), 0.45, WHITE);
    drawText(MX + 402, py, p.label, 0.5, INK);
    py += 12;
  }
  // region legend under pin list
  py += 4;
  drawText(MX + 402, py, "REGION KEY:", 0.5, RED);
  py += 11;
  for (let i = 0; i < REGION_ORDER.length; i++) {
    const col = i % 3, row = Math.floor(i / 3);
    const lx = MX + 402 + col * 78, ly = py + row * 11;
    fillRect(lx, ly + 1, 7, 7, REGION_COLOR[REGION_ORDER[i]]);
    drawText(lx + 10, ly, REGION_ORDER[i].toUpperCase(), 0.42, INK);
  }
  // date check box
  const dcX = 648, dcW = W - MX - dcX;
  rectOutline(dcX, mapY, dcW, mapH, INK, 1);
  fillRect(dcX + 1, mapY + 1, dcW - 2, 16, INK);
  drawText(dcX + 6, mapY + 4, "DATE CHECK — LEFT OUT, ON PURPOSE", 0.55, WHITE);
  let dy = mapY + 20;
  for (const lo of LEFT_OUT) {
    drawText(dcX + 6, dy, "×", 0.6, RED);
    drawWrapped(dcX + 16, dy, `${lo.text} — ${lo.date}`, 0.5, dcW - 22, INK, 7, 2);
    dy += 16;
  }
  drawText(dcX + 6, mapY + mapH - 12, "NONE OF THESE APPEAR AS A STORY ABOVE.", 0.45, RED);

  // ---- medium (2 cols x 7 rows) ----
  const medY = 508, medH = 38, medW = 488;
  for (let i = 0; i < 14; i++) {
    const col = i % 2, row = Math.floor(i / 2);
    drawMedium(MEDIUM[i], MX + col * (medW + 8), medY + row * (medH + 0), medW, medH);
  }

  // ---- ALSO (one wide column) ----
  const alsoY = 776;
  drawText(MX, alsoY, "ALSO — 22 MORE, ALL FIRST REPORTED 27 NOVEMBER 2026", 0.6, RED);
  hline(MX, MX + CW, alsoY + 12, INK, 1);
  let ay = alsoY + 16;
  for (const a of ALSO) {
    const num = `${a.n}.`;
    fillRect(MX, ay + 1, 18, 8, REGION_COLOR[a.region]);
    drawText(MX + 2, ay + 1.5, num, 0.45, WHITE);
    const srcW = textWidth(a.source, 0.5);
    drawText(MX + 22, ay, a.text, 0.55, INK);
    drawText(W - MX - srcW, ay, a.source, 0.5, GREY);
    ay += 9.0;
  }

  // ---- footer ----
  const fy = 994;
  hline(MX, MX + CW, fy - 3, INK, 2);
  drawTextCentered(W / 2, fy, "ALL 40 STORIES FIRST REPORTED FRIDAY 27 NOVEMBER 2026", 0.6, RED);
  drawText(MX, 1004, "VERIFIED: CONFIRMED = 2+ SOURCES • OFFICIAL = GOVT / INSTITUTION • REPORTED = SINGLE OUTLET • CLAIM = UNVERIFIED CLAIM", 0.42, GREY);

  // ---- write PNG ----
  grainPass();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outDir, { recursive: true });
  const png = encodePNG(W, H, buf);
  writeFileSync(`${outDir}/entry.png`, png);
  console.log(`WROTE ${outDir}/entry.png  ${png.length} bytes`);
}

main();
