import assert from "node:assert/strict";
import test from "node:test";
import {
  FIXED_PALETTES,
  PALETTES,
  applyEffect,
  applyStack,
  bayerMatrix,
  defaultEffect,
  isValidStack,
  medianCut,
  moveEffect,
  mulberry32,
  sanitizeStack,
  type Effect,
  type Pixels,
  type RGB,
} from "./effects.ts";
import { BUILTIN_PRESETS, builtinStack } from "./presets.ts";

function synthetic(w = 32, h = 24, seed = 7): Pixels {
  const rand = mulberry32(seed);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = (y * w + x) * 4;
    data[i] = (x * 255) / (w - 1);
    data[i + 1] = (y * 255) / (h - 1);
    data[i + 2] = Math.floor(rand() * 256);
    data[i + 3] = 255;
  }
  return { width: w, height: h, data };
}

function colors(img: Pixels): Set<string> {
  const s = new Set<string>();
  for (let i = 0; i < img.data.length; i += 4) s.add(img.data[i] + "," + img.data[i + 1] + "," + img.data[i + 2]);
  return s;
}
const key = (c: RGB) => c.join(",");
const same = (a: Pixels, b: Pixels) => Buffer.from(a.data).equals(Buffer.from(b.data));
const withProps = (kind: Parameters<typeof defaultEffect>[0], props: Record<string, unknown>) => ({ ...defaultEffect(kind, "t"), ...props }) as Effect;

test("Game Boy palette: output uses only the four palette colours, for every variant", () => {
  const img = synthetic();
  for (const palette of Object.keys(PALETTES) as (keyof typeof PALETTES)[]) {
    const out = applyEffect(img, withProps("palette", { palette }));
    const allowed = new Set(PALETTES[palette].map(key));
    assert.equal(allowed.size, 4, palette);
    for (const c of colors(out)) assert.ok(allowed.has(c), palette + " " + c);
  }
  assert.deepEqual(PALETTES.gb.map(key), ["15,56,15", "48,98,48", "139,172,15", "155,188,15"]);
  // A black pixel becomes the darkest colour, a white one the lightest.
  const bw: Pixels = { width: 2, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]) };
  const out = applyEffect(bw, defaultEffect("palette", "p"));
  assert.deepEqual([...out.data.slice(0, 3)], [15, 56, 15]);
  assert.deepEqual([...out.data.slice(4, 7)], [155, 188, 15]);
});

test("strength 0 is the identity for every effect, and disabled effects are skipped", () => {
  const img = synthetic();
  const full: Record<string, Effect> = {
    palette: defaultEffect("palette"),
    pixel: defaultEffect("pixel"),
    dither: defaultEffect("dither"),
    reduce: withProps("reduce", { dither: "floyd" }),
    crt: withProps("crt", { mask: true }),
    vhs: defaultEffect("vhs"),
  };
  for (const [kind, e] of Object.entries(full)) {
    assert.ok(!same(applyEffect(img, e), img), kind + " changes the image at strength 100");
    assert.ok(same(applyEffect(img, { ...e, strength: 0 } as Effect), img), kind + " strength 0");
    assert.ok(same(applyEffect(img, { ...e, enabled: false } as Effect), img), kind + " disabled");
  }
  assert.ok(same(applyStack(img, []), img));
});

test("strength 50 lies between the original and the full effect", () => {
  const img = synthetic();
  const e = defaultEffect("palette");
  const full = applyEffect(img, e);
  const half = applyEffect(img, { ...e, strength: 50 });
  for (let i = 0; i < img.data.length; i += 1) {
    if (i % 4 === 3) continue;
    const lo = Math.min(img.data[i], full.data[i]) - 1;
    const hi = Math.max(img.data[i], full.data[i]) + 1;
    assert.ok(half.data[i] >= lo && half.data[i] <= hi);
  }
});

test("pixelate: every block is uniform and block size is clamped to 2–32", () => {
  const img = synthetic(30, 21);
  for (const block of [2, 5, 8, 32]) {
    const out = applyEffect(img, withProps("pixel", { block }));
    for (let by = 0; by < img.height; by += block) for (let bx = 0; bx < img.width; bx += block) {
      const first = (by * img.width + bx) * 4;
      for (let y = by; y < Math.min(img.height, by + block); y += 1) for (let x = bx; x < Math.min(img.width, bx + block); x += 1) {
        const i = (y * img.width + x) * 4;
        for (let k = 0; k < 4; k += 1) assert.equal(out.data[i + k], out.data[first + k], "block " + block);
      }
    }
  }
  assert.equal(sanitizeStack([{ kind: "pixel", block: 99 }])[0].kind === "pixel" && (sanitizeStack([{ kind: "pixel", block: 99 }])[0] as { block: number }).block, 32);
});

test("Bayer matrices follow the recursive definition", () => {
  assert.deepEqual(bayerMatrix(2), [[0, 2], [3, 1]]);
  assert.deepEqual(bayerMatrix(4), [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]);
  const m8 = bayerMatrix(8).flat();
  assert.deepEqual(m8.slice().sort((a, b) => a - b), Array.from({ length: 64 }, (_, i) => i));
});

test("ordered dithering produces the expected pattern on flat greys", () => {
  const flat = (v: number, w = 8, h = 8): Pixels => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
    return { width: w, height: h, data };
  };
  const gray = (method: string) => withProps("dither", { method, colors: 2, palette: "gray" });
  // Mid grey (128) with 2 levels: threshold decides black or white per Bayer cell.
  for (const [method, size] of [["bayer2", 2], ["bayer4", 4], ["bayer8", 8]] as const) {
    const out = applyEffect(flat(128), gray(method));
    const m = bayerMatrix(size);
    for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) {
      const t = (m[y % size][x % size] + 0.5) / (size * size) - 0.5;
      const expected = 128 + t * 255 >= 127.5 ? 255 : 0;
      assert.equal(out.data[(y * 8 + x) * 4], expected, method + " " + x + "," + y);
    }
  }
  // 2×2 on mid grey is a checkerboard: half black, half white.
  const b2 = applyEffect(flat(128), gray("bayer2"));
  let white = 0;
  for (let i = 0; i < b2.data.length; i += 4) if (b2.data[i] === 255) white += 1;
  assert.equal(white, 32);
  assert.equal(b2.data[0], 0);
  assert.equal(b2.data[4], 255);
  // Without dithering a flat mid grey is uniform.
  const none = colors(applyEffect(flat(100), gray("none")));
  assert.equal(none.size, 1);
});

test("Floyd–Steinberg keeps the average brightness and only uses palette colours", () => {
  const img = synthetic(64, 48);
  const out = applyEffect(img, withProps("dither", { method: "floyd", colors: 2, palette: "gray" }));
  for (const c of colors(out)) assert.ok(c === "0,0,0" || c === "255,255,255", c);
  const avg = (p: Pixels) => {
    let s = 0;
    for (let i = 0; i < p.data.length; i += 4) s += 0.299 * p.data[i] + 0.587 * p.data[i + 1] + 0.114 * p.data[i + 2];
    return s / (p.width * p.height);
  };
  assert.ok(Math.abs(avg(out) - avg(img)) < 12, avg(out) + " vs " + avg(img));
});

test("colour reduction: median cut returns at most N colours and the output stays within them", () => {
  const img = synthetic(64, 48);
  for (const n of [2, 3, 8, 16, 32, 64]) {
    const pal = medianCut(img, n);
    assert.ok(pal.length <= n && pal.length >= Math.min(n, 2), n + ": " + pal.length);
    const out = applyEffect(img, withProps("reduce", { colors: n, palette: "median" }));
    assert.ok(colors(out).size <= n, n + " output colours " + colors(out).size);
  }
  assert.equal(medianCut(img, 1).length, 1);
});

test("fixed palettes: NES-like, CGA and PICO-8 membership and sizes", () => {
  assert.equal(FIXED_PALETTES.cga.length, 16);
  assert.equal(FIXED_PALETTES.pico8.length, 16);
  assert.equal(FIXED_PALETTES.nes.length, 56);
  assert.equal(key(FIXED_PALETTES.pico8[8]), "255,0,77");
  assert.equal(key(FIXED_PALETTES.cga[11]), "85,255,255");
  const img = synthetic();
  for (const palette of ["nes", "cga", "pico8"] as const) for (const dither of ["none", "bayer4", "floyd"] as const) {
    const out = applyEffect(img, withProps("reduce", { palette, dither }));
    const allowed = new Set(FIXED_PALETTES[palette].map(key));
    for (const c of colors(out)) assert.ok(allowed.has(c), palette + " " + dither + " " + c);
  }
});

test("CRT darkens scanlines and corners (vignette); the mask tints columns", () => {
  const w = 30;
  const h = 30;
  const data = new Uint8ClampedArray(w * h * 4).fill(200);
  const img = { width: w, height: h, data };
  const out = applyEffect(img, withProps("crt", { scanlines: 2, vignette: 80, mask: false }));
  const at = (x: number, y: number, k = 0) => out.data[(y * w + x) * 4 + k];
  assert.ok(at(15, 16) > at(15, 14), "row 14 is a scanline, row 16 is not");
  assert.ok(at(0, 0) < at(15, 16), "corner darker than centre");
  const masked = applyEffect(img, withProps("crt", { scanlines: 2, vignette: 0, mask: true }));
  const m = (x: number, k: number) => masked.data[(14 * w + x) * 4 + k];
  assert.ok(m(0, 0) > m(0, 1), "column 0 is red");
  assert.ok(m(1, 1) > m(1, 0), "column 1 is green");
  assert.ok(m(2, 2) > m(2, 0), "column 2 is blue");
});

test("VHS is deterministic with the seed and changes with another seed", () => {
  const img = synthetic(80, 60);
  const a = applyEffect(img, withProps("vhs", { seed: 27, jitter: 60 }));
  const b = applyEffect(img, withProps("vhs", { seed: 27, jitter: 60 }));
  const c = applyEffect(img, withProps("vhs", { seed: 28, jitter: 60 }));
  assert.ok(same(a, b));
  assert.ok(!same(a, c));
  // Chroma shift separates red and blue on a vertical edge.
  const w = 20;
  const edge = new Uint8ClampedArray(w * 4 * 4);
  for (let y = 0; y < 4; y += 1) for (let x = 0; x < w; x += 1) {
    const i = (y * w + x) * 4;
    const v = x < 10 ? 0 : 255;
    edge[i] = v;
    edge[i + 1] = v;
    edge[i + 2] = v;
    edge[i + 3] = 255;
  }
  const shifted = applyEffect({ width: w, height: 4, data: edge }, withProps("vhs", { chroma: 3, jitter: 0 }));
  const row = (x: number, k: number) => shifted.data[(1 * w + x) * 4 + k];
  let diff = 0;
  for (let x = 0; x < w; x += 1) if (row(x, 0) !== row(x, 2)) diff += 1;
  assert.ok(diff > 0, "red and blue differ near the edge");
});

test("stack validation: strict for presets, tolerant for storage, reorder", () => {
  assert.equal(isValidStack([]), true);
  assert.equal(isValidStack([{ kind: "pixel", strength: 50, block: 4 }]), true);
  assert.equal(isValidStack([{ kind: "pixel", strength: 50, block: 40 }]), false);
  assert.equal(isValidStack([{ kind: "pixel", strength: 150, block: 4 }]), false);
  assert.equal(isValidStack([{ kind: "sparkle", strength: 50 }]), false);
  assert.equal(isValidStack([{ kind: "crt", strength: 50, scanlines: 2, vignette: 10 }]), false, "mask missing");
  assert.equal(isValidStack("x"), false);
  for (const id of BUILTIN_PRESETS) {
    const s = builtinStack(id);
    assert.equal(isValidStack(s.map(({ id: _i, ...rest }) => rest)), true, id);
  }
  assert.equal(builtinStack("gameboy").length, 2);
  const tolerant = sanitizeStack([{ kind: "vhs", strength: 300, chroma: -4, seed: 5 }, { kind: "nope" }, null, { kind: "reduce", colors: 1000 }]);
  assert.equal(tolerant.length, 2);
  assert.equal(tolerant[0].strength, 100);
  assert.deepEqual(moveEffect(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
});
