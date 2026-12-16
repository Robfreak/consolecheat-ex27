import assert from "node:assert/strict";
import test from "node:test";
import { MAX_FILE_BYTES, checkDimensions, checkFileSize, exportScaleFor, exportSize, fitSize, safeFilename, sniffType, upscaleNearest } from "./image.ts";

const bytes = (...b: number[]) => new Uint8Array(b);

test("file type comes from the magic bytes", () => {
  assert.equal(sniffType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0)), "png");
  assert.equal(sniffType(bytes(0xff, 0xd8, 0xff, 0xe0)), "jpeg");
  assert.equal(sniffType(new TextEncoder().encode("GIF89a....")), "gif");
  assert.equal(sniffType(new TextEncoder().encode("GIF87a....")), "gif");
  assert.equal(sniffType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")), "webp");
  assert.equal(sniffType(new TextEncoder().encode("<svg xmlns=")), null);
  assert.equal(sniffType(new TextEncoder().encode("%PDF-1.7")), null);
  assert.equal(sniffType(bytes()), null);
});

test("size limits: 20 MB file, 40 MP decoded", () => {
  assert.equal(checkFileSize(0), "empty");
  assert.equal(checkFileSize(MAX_FILE_BYTES), null);
  assert.equal(checkFileSize(MAX_FILE_BYTES + 1), "tooLarge");
  assert.equal(checkDimensions(8000, 5000), null);
  assert.equal(checkDimensions(8000, 5001), "tooManyPixels");
  assert.equal(checkDimensions(0, 10), "corrupt");
});

test("downscale math: fit into 2048 px, keep aspect, never upscale", () => {
  assert.deepEqual(fitSize(800, 600), { width: 800, height: 600, scaled: false });
  assert.deepEqual(fitSize(4096, 2048), { width: 2048, height: 1024, scaled: true });
  assert.deepEqual(fitSize(1000, 5000), { width: 410, height: 2048, scaled: true });
  assert.deepEqual(fitSize(2048, 2048), { width: 2048, height: 2048, scaled: false });
});

test("export scale is capped so no side exceeds 4096 px", () => {
  assert.equal(exportScaleFor(800, 600, 4), 4);
  assert.equal(exportScaleFor(1024, 768, 4), 4);
  assert.equal(exportScaleFor(1025, 768, 4), 2);
  assert.equal(exportScaleFor(2048, 1000, 4), 2);
  assert.equal(exportScaleFor(2048, 1000, 2), 2);
  assert.equal(exportScaleFor(3000, 100, 2), 1);
  assert.equal(exportScaleFor(800, 600, 3), 1, "unknown scale falls back to 1");
  assert.deepEqual(exportSize(640, 480, 4), { width: 2560, height: 1920, scale: 4 });
  const img = { width: 2, height: 1, data: new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]) };
  const up = upscaleNearest(img, 2);
  assert.deepEqual([up.width, up.height], [4, 2]);
  assert.deepEqual([...up.data.slice(0, 16)], [1, 2, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8, 5, 6, 7, 8]);
  assert.deepEqual([...up.data.slice(16, 20)], [1, 2, 3, 4]);
});

test("filename sanitising", () => {
  assert.equal(safeFilename("Urlaub 2026.JPG"), "Urlaub-2026-fotobox.png");
  assert.equal(safeFilename("../../etc/passwd.png"), "passwd-fotobox.png");
  assert.equal(safeFilename("C:\\fotos\\Füße & Öl?.webp"), "Fusse-Ol-fotobox.png");
  assert.equal(safeFilename(""), "bild-fotobox.png");
  assert.equal(safeFilename(null), "bild-fotobox.png");
  assert.equal(safeFilename("..."), "bild-fotobox.png");
  assert.equal(safeFilename("con.png"), "bild-fotobox.png");
  assert.equal(safeFilename("<script>alert(1)<\/script>.gif"), "script-fotobox.png");
  assert.ok(safeFilename("a".repeat(300) + ".png").length <= 60 + "-fotobox.png".length);
  for (const n of ["a/b", "..\\x", "%%%", "日本.png"]) assert.match(safeFilename(n), /^[A-Za-z0-9_-]+-fotobox\.png$/);
});
