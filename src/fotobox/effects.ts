// Pure image effects for the Retro-Fotobox. They work on a minimal ImageData-like
// object ({ width, height, data }) so they run in node tests, in a Web Worker and on the main thread.
// Every effect returns a new image and blends the result with its input by "strength" (0–100 %).
// Strength 0 is the identity.

export type Pixels = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };
export type RGB = readonly [number, number, number];

export type PaletteId = "gb" | "pocket" | "gameboy-light" | "amber" | "neon" | "ice";
export type FixedPaletteId = "nes" | "cga" | "pico8";
export type ReducePalette = "median" | FixedPaletteId;
export type DitherMethod = "none" | "bayer2" | "bayer4" | "bayer8" | "floyd";

export type Effect =
  | { id: string; kind: "palette"; enabled: boolean; strength: number; palette: PaletteId }
  | { id: string; kind: "pixel"; enabled: boolean; strength: number; block: number }
  | { id: string; kind: "dither"; enabled: boolean; strength: number; method: DitherMethod; colors: number; palette: PaletteId | "gray" }
  | { id: string; kind: "reduce"; enabled: boolean; strength: number; colors: number; palette: ReducePalette; dither: DitherMethod }
  | { id: string; kind: "crt"; enabled: boolean; strength: number; scanlines: number; vignette: number; mask: boolean }
  | { id: string; kind: "vhs"; enabled: boolean; strength: number; chroma: number; jitter: number; seed: number };

export type EffectKind = Effect["kind"];
export const EFFECT_KINDS: readonly EffectKind[] = ["palette", "pixel", "dither", "reduce", "crt", "vhs"];

export const LIMITS = {
  block: [2, 32],
  colors: [2, 64],
  ditherColors: [2, 8],
  scanlines: [1, 8],
  vignette: [0, 100],
  chroma: [0, 20],
  jitter: [0, 100],
  seed: [0, 999999],
} as const;

export const PALETTE_IDS: readonly PaletteId[] = ["gb", "pocket", "gameboy-light", "amber", "neon", "ice"];
export const DITHER_METHODS: readonly DitherMethod[] = ["none", "bayer2", "bayer4", "bayer8", "floyd"];
export const REDUCE_PALETTES: readonly ReducePalette[] = ["median", "nes", "cga", "pico8"];

const hex = (list: string[]): RGB[] =>
  list.map((h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)] as RGB);

/** Four-colour palettes, darkest first. */
export const PALETTES: Record<PaletteId, RGB[]> = {
  // The original Game Boy DMG greens, as commonly documented.
  gb: hex(["0f380f", "306230", "8bac0f", "9bbc0f"]),
  // Game Boy Pocket in grayscale mode, as commonly documented.
  pocket: hex(["000000", "545454", "a9a9a9", "ffffff"]),
  // The three below are this tool's own palettes, not hardware palettes.
  "gameboy-light": hex(["00303b", "005a6e", "4c9ba8", "8bd3d6"]),
  amber: hex(["1a0f00", "6b3a00", "c77b1a", "ffd27a"]),
  neon: hex(["12002b", "6a0572", "ff2e88", "ffe66d"]),
  ice: hex(["0b1d3a", "1f4e79", "6fa8dc", "e8f4ff"]),
};

/** Own palettes are labelled as such in the UI. */
export const OWN_PALETTES: readonly PaletteId[] = ["gameboy-light", "amber", "neon", "ice"];

/**
 * Fixed palettes for colour reduction.
 * - nes: the 2C02 palette, the widely published values.
 * - cga: the 16-colour RGBI palette of the IBM CGA.
 * - pico8: the 16 colours of PICO-8, as published by Lexaloffle.
 */
export const FIXED_PALETTES: Record<FixedPaletteId, RGB[]> = {
  nes: hex([
    "7c7c7c", "0000fc", "0000bc", "4428bc", "940084", "a80020", "a81000", "881400", "503000", "007800", "006800", "005800", "004058", "000000",
    "bcbcbc", "0078f8", "0058f8", "6844fc", "d800cc", "e40058", "f83800", "e45c10", "ac7c00", "00b800", "00a800", "00a844", "008888", "000000",
    "f8f8f8", "3cbcfc", "6888fc", "9878f8", "f878f8", "f85898", "f87858", "fca044", "f8b800", "b8f818", "58d854", "58f898", "00e8d8", "787878",
    "fcfcfc", "a4e4fc", "b8b8f8", "d8b8f8", "f8b8f8", "f8a4c0", "f0d0b0", "fce0a8", "f8d878", "d8f878", "b8f8b8", "b8f8d8", "00fcfc", "f8d8f8",
  ]),
  cga: hex([
    "000000", "0000aa", "00aa00", "00aaaa", "aa0000", "aa00aa", "aa5500", "aaaaaa",
    "555555", "5555ff", "55ff55", "55ffff", "ff5555", "ff55ff", "ffff55", "ffffff",
  ]),
  pico8: hex([
    "000000", "1d2b53", "7e2553", "008751", "ab5236", "5f574f", "c2c3c7", "fff1e8",
    "ff004d", "ffa300", "ffec27", "00e436", "29adff", "83769c", "ff77a8", "ffccaa",
  ]),
};

// ---------- helpers ----------

export function clonePixels(img: Pixels): Pixels {
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Blends "after" into "before" by strength (0–100). Alpha stays as in "before". */
export function blend(before: Pixels, after: Pixels, strength: number): Pixels {
  const s = Math.min(100, Math.max(0, strength)) / 100;
  if (s >= 1) {
    const out = clonePixels(after);
    for (let i = 3; i < out.data.length; i += 4) out.data[i] = before.data[i];
    return out;
  }
  const out = clonePixels(before);
  if (s <= 0) return out;
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = before.data[i] + (after.data[i] - before.data[i]) * s;
    out.data[i + 1] = before.data[i + 1] + (after.data[i + 1] - before.data[i + 1]) * s;
    out.data[i + 2] = before.data[i + 2] + (after.data[i + 2] - before.data[i + 2]) * s;
  }
  return out;
}

function nearest(palette: readonly RGB[], r: number, g: number, b: number): RGB {
  let best = palette[0];
  let bestD = Infinity;
  for (const c of palette) {
    const dr = c[0] - r;
    const dg = c[1] - g;
    const db = c[2] - b;
    // Weighted distance that follows perception a little better than plain RGB.
    const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

function grayRamp(n: number): RGB[] {
  const out: RGB[] = [];
  for (let i = 0; i < n; i += 1) {
    const v = Math.round((i * 255) / (n - 1));
    out.push([v, v, v]);
  }
  return out;
}

// ---------- ordered (Bayer) matrices ----------

export function bayerMatrix(size: 2 | 4 | 8): number[][] {
  let m = [[0, 2], [3, 1]];
  while (m.length < size) {
    const n = m.length;
    const next: number[][] = Array.from({ length: n * 2 }, () => new Array<number>(n * 2).fill(0));
    for (let y = 0; y < n; y += 1) {
      for (let x = 0; x < n; x += 1) {
        const v = m[y][x];
        next[y][x] = 4 * v;
        next[y][x + n] = 4 * v + 2;
        next[y + n][x] = 4 * v + 3;
        next[y + n][x + n] = 4 * v + 1;
      }
    }
    m = next;
  }
  return m;
}

/** Threshold offset in (-0.5, 0.5) for pixel (x, y). */
export function bayerOffset(size: 2 | 4 | 8, x: number, y: number): number {
  const m = bayerCache[size] ?? (bayerCache[size] = bayerMatrix(size));
  const n = m.length;
  return (m[y % n][x % n] + 0.5) / (n * n) - 0.5;
}
const bayerCache: Record<number, number[][]> = {};

// ---------- mapping to a palette, with optional dithering ----------

type Mapper = (x: number, y: number, r: number, g: number, b: number) => RGB;

function paletteMapper(palette: readonly RGB[], method: DitherMethod, spread: number): { map: Mapper; diffuse: boolean } {
  const size = method === "bayer2" ? 2 : method === "bayer4" ? 4 : method === "bayer8" ? 8 : 0;
  const map: Mapper = (x, y, r, g, b) => {
    if (!size) return nearest(palette, r, g, b);
    const t = bayerOffset(size as 2 | 4 | 8, x, y) * spread;
    return nearest(palette, r + t, g + t, b + t);
  };
  return { map, diffuse: method === "floyd" };
}

/**
 * Maps every pixel to the nearest palette colour. Floyd–Steinberg spreads the
 * quantisation error to the right and below. Transparent pixels stay transparent.
 */
export function mapToPalette(img: Pixels, palette: readonly RGB[], method: DitherMethod = "none", spread = 64): Pixels {
  const { width: w, height: h } = img;
  const out = clonePixels(img);
  const { map, diffuse } = paletteMapper(palette, method, spread);
  if (!diffuse) {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        const c = map(x, y, img.data[i], img.data[i + 1], img.data[i + 2]);
        out.data[i] = c[0];
        out.data[i + 1] = c[1];
        out.data[i + 2] = c[2];
      }
    }
    return out;
  }
  const buf = new Float32Array(w * h * 3);
  for (let p = 0; p < w * h; p += 1) {
    buf[p * 3] = img.data[p * 4];
    buf[p * 3 + 1] = img.data[p * 4 + 1];
    buf[p * 3 + 2] = img.data[p * 4 + 2];
  }
  const add = (x: number, y: number, er: number, eg: number, eb: number, f: number) => {
    if (x < 0 || x >= w || y >= h) return;
    const j = (y * w + x) * 3;
    buf[j] += er * f;
    buf[j + 1] += eg * f;
    buf[j + 2] += eb * f;
  };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const j = (y * w + x) * 3;
      const r = buf[j];
      const g = buf[j + 1];
      const b = buf[j + 2];
      const c = nearest(palette, r, g, b);
      const i = (y * w + x) * 4;
      out.data[i] = c[0];
      out.data[i + 1] = c[1];
      out.data[i + 2] = c[2];
      const er = r - c[0];
      const eg = g - c[1];
      const eb = b - c[2];
      add(x + 1, y, er, eg, eb, 7 / 16);
      add(x - 1, y + 1, er, eg, eb, 3 / 16);
      add(x, y + 1, er, eg, eb, 5 / 16);
      add(x + 1, y + 1, er, eg, eb, 1 / 16);
    }
  }
  return out;
}

// ---------- median cut ----------

/** Deterministic median-cut quantiser. Returns at most "colors" palette entries. */
export function medianCut(img: Pixels, colors: number): RGB[] {
  const target = Math.min(256, Math.max(1, Math.round(colors)));
  const total = img.width * img.height;
  // Sample evenly when the image is large, so the palette search stays fast.
  const step = Math.max(1, Math.floor(total / 65536));
  const pixels: RGB[] = [];
  for (let p = 0; p < total; p += step) {
    if (img.data[p * 4 + 3] === 0) continue;
    pixels.push([img.data[p * 4], img.data[p * 4 + 1], img.data[p * 4 + 2]]);
  }
  if (!pixels.length) return [[0, 0, 0]];
  type Box = { list: RGB[] };
  const boxes: Box[] = [{ list: pixels }];
  const range = (box: Box) => {
    const lo = [255, 255, 255];
    const hi = [0, 0, 0];
    for (const c of box.list) for (let k = 0; k < 3; k += 1) {
      if (c[k] < lo[k]) lo[k] = c[k];
      if (c[k] > hi[k]) hi[k] = c[k];
    }
    let ch = 0;
    for (let k = 1; k < 3; k += 1) if (hi[k] - lo[k] > hi[ch] - lo[ch]) ch = k;
    return { ch, span: hi[ch] - lo[ch] };
  };
  while (boxes.length < target) {
    let pick = -1;
    let pickScore = -1;
    for (let i = 0; i < boxes.length; i += 1) {
      if (boxes[i].list.length < 2) continue;
      const { span } = range(boxes[i]);
      const score = span * Math.log2(boxes[i].list.length + 1);
      if (score > pickScore) {
        pickScore = score;
        pick = i;
      }
    }
    if (pick < 0 || pickScore <= 0) break;
    const box = boxes[pick];
    const { ch } = range(box);
    const sorted = box.list.slice().sort((a, b) => a[ch] - b[ch] || a[(ch + 1) % 3] - b[(ch + 1) % 3] || a[(ch + 2) % 3] - b[(ch + 2) % 3]);
    const mid = Math.floor(sorted.length / 2);
    boxes.splice(pick, 1, { list: sorted.slice(0, mid) }, { list: sorted.slice(mid) });
  }
  return boxes
    .filter((b) => b.list.length)
    .map((b) => {
      const sum = [0, 0, 0];
      for (const c of b.list) for (let k = 0; k < 3; k += 1) sum[k] += c[k];
      return [Math.round(sum[0] / b.list.length), Math.round(sum[1] / b.list.length), Math.round(sum[2] / b.list.length)] as RGB;
    });
}

// ---------- seeded random ----------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- effects ----------

function applyPalette(img: Pixels, e: Extract<Effect, { kind: "palette" }>): Pixels {
  const palette = PALETTES[e.palette] ?? PALETTES.gb;
  const out = clonePixels(img);
  for (let i = 0; i < out.data.length; i += 4) {
    const l = luma(img.data[i], img.data[i + 1], img.data[i + 2]);
    const idx = Math.min(3, Math.floor((l / 256) * 4));
    out.data[i] = palette[idx][0];
    out.data[i + 1] = palette[idx][1];
    out.data[i + 2] = palette[idx][2];
  }
  return blend(img, out, e.strength);
}

function applyPixel(img: Pixels, e: Extract<Effect, { kind: "pixel" }>): Pixels {
  const block = clampInt(e.block, 2, 32, 8);
  const { width: w, height: h } = img;
  const out = clonePixels(img);
  for (let by = 0; by < h; by += block) {
    for (let bx = 0; bx < w; bx += block) {
      const x1 = Math.min(w, bx + block);
      const y1 = Math.min(h, by + block);
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let y = by; y < y1; y += 1) for (let x = bx; x < x1; x += 1) {
        const i = (y * w + x) * 4;
        r += img.data[i];
        g += img.data[i + 1];
        b += img.data[i + 2];
        a += img.data[i + 3];
        n += 1;
      }
      r = Math.round(r / n);
      g = Math.round(g / n);
      b = Math.round(b / n);
      a = Math.round(a / n);
      for (let y = by; y < y1; y += 1) for (let x = bx; x < x1; x += 1) {
        const i = (y * w + x) * 4;
        out.data[i] = r;
        out.data[i + 1] = g;
        out.data[i + 2] = b;
        out.data[i + 3] = a;
      }
    }
  }
  return blend(img, out, e.strength);
}

function applyDither(img: Pixels, e: Extract<Effect, { kind: "dither" }>): Pixels {
  const palette = e.palette === "gray" ? grayRamp(clampInt(e.colors, 2, 8, 4)) : (PALETTES[e.palette] ?? PALETTES.gb);
  return blend(img, mapToPalette(img, palette, e.method, 255 / Math.max(1, palette.length - 1)), e.strength);
}

export function reducePaletteFor(img: Pixels, e: Extract<Effect, { kind: "reduce" }>): RGB[] {
  return e.palette === "median" ? medianCut(img, clampInt(e.colors, 2, 64, 16)) : FIXED_PALETTES[e.palette] ?? medianCut(img, 16);
}

function applyReduce(img: Pixels, e: Extract<Effect, { kind: "reduce" }>): Pixels {
  const palette = reducePaletteFor(img, e);
  const spread = e.palette === "median" ? Math.max(16, 256 / Math.cbrt(Math.max(2, palette.length))) : 48;
  return blend(img, mapToPalette(img, palette, e.dither, spread), e.strength);
}

function applyCrt(img: Pixels, e: Extract<Effect, { kind: "crt" }>): Pixels {
  const { width: w, height: h } = img;
  const lines = clampInt(e.scanlines, 1, 8, 3);
  const vig = clampInt(e.vignette, 0, 100, 40) / 100;
  const out = clonePixels(img);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const maxD = Math.hypot(cx, cy) || 1;
  for (let y = 0; y < h; y += 1) {
    const dark = y % (lines * 2) >= lines;
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      let f = dark ? 0.62 : 1;
      if (vig > 0) {
        const d = Math.hypot(x - cx, y - cy) / maxD;
        f *= 1 - vig * 0.85 * d * d * d;
      }
      const ch = e.mask ? x % 3 : -1;
      for (let k = 0; k < 3; k += 1) {
        let v = img.data[i + k] * f;
        if (ch >= 0) v *= k === ch ? 1.12 : 0.78;
        out.data[i + k] = v;
      }
    }
  }
  return blend(img, out, e.strength);
}

function applyVhs(img: Pixels, e: Extract<Effect, { kind: "vhs" }>): Pixels {
  const { width: w, height: h } = img;
  const chroma = clampInt(e.chroma, 0, 20, 4);
  const jitter = clampInt(e.jitter, 0, 100, 30) / 100;
  const rand = mulberry32(clampInt(e.seed, 0, 999999, 27) + 1);
  const offsets = new Int32Array(h);
  const maxShift = Math.max(1, Math.round(jitter * 12));
  // A few torn bands, chosen from the seed.
  const bands = Math.round(jitter * 6);
  for (let b = 0; b < bands; b += 1) {
    const start = Math.floor(rand() * h);
    const len = 1 + Math.floor(rand() * Math.max(1, h / 20));
    const shift = Math.round((rand() * 2 - 1) * maxShift * 2);
    for (let y = start; y < Math.min(h, start + len); y += 1) offsets[y] = shift;
  }
  for (let y = 0; y < h; y += 1) {
    if (rand() < jitter * 0.35) offsets[y] += Math.round((rand() * 2 - 1) * maxShift);
  }
  const out = clonePixels(img);
  const at = (x: number, y: number, k: number) => img.data[(y * w + Math.min(w - 1, Math.max(0, x))) * 4 + k];
  for (let y = 0; y < h; y += 1) {
    const o = offsets[y];
    const band = Math.abs(o) > maxShift ? 1.15 : 1;
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const sx = x - o;
      out.data[i] = at(sx - chroma, y, 0) * band;
      out.data[i + 1] = at(sx, y, 1) * band;
      out.data[i + 2] = at(sx + chroma, y, 2) * band;
    }
  }
  // Slight colour bleed: soften chroma horizontally with a 3-tap average.
  if (chroma > 0) {
    const tmp = new Uint8ClampedArray(out.data);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      for (const k of [0, 2]) {
        const l = (y * w + Math.max(0, x - 1)) * 4 + k;
        const r = (y * w + Math.min(w - 1, x + 1)) * 4 + k;
        out.data[i + k] = (tmp[l] + 2 * tmp[i + k] + tmp[r]) / 4;
      }
    }
  }
  return blend(img, out, e.strength);
}

export function applyEffect(img: Pixels, e: Effect): Pixels {
  if (!e.enabled || e.strength <= 0) return clonePixels(img);
  switch (e.kind) {
    case "palette":
      return applyPalette(img, e);
    case "pixel":
      return applyPixel(img, e);
    case "dither":
      return applyDither(img, e);
    case "reduce":
      return applyReduce(img, e);
    case "crt":
      return applyCrt(img, e);
    case "vhs":
      return applyVhs(img, e);
  }
}

export function applyStack(img: Pixels, stack: readonly Effect[]): Pixels {
  let cur = clonePixels(img);
  for (const e of stack) cur = applyEffect(cur, e);
  return cur;
}

// ---------- stack helpers and validation ----------

let counter = 0;
export function newEffectId(): string {
  counter += 1;
  return "e" + Date.now().toString(36) + counter.toString(36);
}

export function defaultEffect(kind: EffectKind, id = newEffectId()): Effect {
  switch (kind) {
    case "palette":
      return { id, kind, enabled: true, strength: 100, palette: "gb" };
    case "pixel":
      return { id, kind, enabled: true, strength: 100, block: 6 };
    case "dither":
      return { id, kind, enabled: true, strength: 100, method: "bayer4", colors: 4, palette: "gb" };
    case "reduce":
      return { id, kind, enabled: true, strength: 100, colors: 16, palette: "median", dither: "none" };
    case "crt":
      return { id, kind, enabled: true, strength: 100, scanlines: 3, vignette: 40, mask: false };
    case "vhs":
      return { id, kind, enabled: true, strength: 100, chroma: 4, jitter: 30, seed: 27 };
  }
}

export const STACK_MAX = 12;

function plain(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function pick<T extends string>(v: unknown, list: readonly T[], fallback: T): T {
  return typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** Tolerant: drops unknown kinds, clamps numbers, fills defaults. Used for storage. */
export function sanitizeStack(value: unknown): Effect[] {
  if (!Array.isArray(value)) return [];
  const out: Effect[] = [];
  const ids = new Set<string>();
  for (const raw of value) {
    if (out.length >= STACK_MAX) break;
    if (!plain(raw) || typeof raw.kind !== "string" || !(EFFECT_KINDS as readonly string[]).includes(raw.kind)) continue;
    let id = typeof raw.id === "string" && /^[A-Za-z0-9-]{1,40}$/.test(raw.id) ? raw.id : "s" + out.length;
    while (ids.has(id)) id += "x";
    ids.add(id);
    const base = defaultEffect(raw.kind as EffectKind, id);
    const e = { ...base, enabled: raw.enabled !== false, strength: clampInt(raw.strength, 0, 100, 100) } as Record<string, unknown>;
    if (base.kind === "palette") e.palette = pick(raw.palette, PALETTE_IDS, "gb");
    if (base.kind === "pixel") e.block = clampInt(raw.block, 2, 32, 6);
    if (base.kind === "dither") {
      e.method = pick(raw.method, DITHER_METHODS, "bayer4");
      e.colors = clampInt(raw.colors, 2, 8, 4);
      e.palette = pick(raw.palette, ["gray", ...PALETTE_IDS] as const, "gb");
    }
    if (base.kind === "reduce") {
      e.colors = clampInt(raw.colors, 2, 64, 16);
      e.palette = pick(raw.palette, REDUCE_PALETTES, "median");
      e.dither = pick(raw.dither, DITHER_METHODS, "none");
    }
    if (base.kind === "crt") {
      e.scanlines = clampInt(raw.scanlines, 1, 8, 3);
      e.vignette = clampInt(raw.vignette, 0, 100, 40);
      e.mask = raw.mask === true;
    }
    if (base.kind === "vhs") {
      e.chroma = clampInt(raw.chroma, 0, 20, 4);
      e.jitter = clampInt(raw.jitter, 0, 100, 30);
      e.seed = clampInt(raw.seed, 0, 999999, 27);
    }
    out.push(e as unknown as Effect);
  }
  return out;
}

/** Strict check for presets: true only if every entry is a known kind with in-range values. */
export function isValidStack(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > STACK_MAX) return false;
  const inRange = (v: unknown, [lo, hi]: readonly [number, number]) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
  for (const raw of value) {
    if (!plain(raw) || typeof raw.kind !== "string" || !(EFFECT_KINDS as readonly string[]).includes(raw.kind)) return false;
    if (!inRange(raw.strength, [0, 100])) return false;
    if (raw.enabled !== undefined && typeof raw.enabled !== "boolean") return false;
    switch (raw.kind) {
      case "palette":
        if (!(PALETTE_IDS as readonly unknown[]).includes(raw.palette)) return false;
        break;
      case "pixel":
        if (!inRange(raw.block, LIMITS.block)) return false;
        break;
      case "dither":
        if (!(DITHER_METHODS as readonly unknown[]).includes(raw.method) || !inRange(raw.colors, LIMITS.ditherColors)) return false;
        if (raw.palette !== "gray" && !(PALETTE_IDS as readonly unknown[]).includes(raw.palette)) return false;
        break;
      case "reduce":
        if (!inRange(raw.colors, LIMITS.colors) || !(REDUCE_PALETTES as readonly unknown[]).includes(raw.palette)) return false;
        if (!(DITHER_METHODS as readonly unknown[]).includes(raw.dither)) return false;
        break;
      case "crt":
        if (!inRange(raw.scanlines, LIMITS.scanlines) || !inRange(raw.vignette, LIMITS.vignette) || typeof raw.mask !== "boolean") return false;
        break;
      case "vhs":
        if (!inRange(raw.chroma, LIMITS.chroma) || !inRange(raw.jitter, LIMITS.jitter) || !inRange(raw.seed, LIMITS.seed)) return false;
        break;
    }
  }
  return true;
}

export function moveEffect(stack: readonly Effect[], from: number, to: number): Effect[] {
  const out = stack.slice();
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}
