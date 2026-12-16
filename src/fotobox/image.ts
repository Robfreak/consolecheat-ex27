// Input limits, file type sniffing, downscale and export math, filename sanitising. Pure and testable.
import type { Pixels } from "./effects.ts";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_PIXELS = 40_000_000;
export const MAX_SIDE = 2048;
export const EXPORT_MAX_SIDE = 4096;
export const EXPORT_SCALES = [1, 2, 4] as const;
export type ExportScale = (typeof EXPORT_SCALES)[number];

export type ImageType = "png" | "jpeg" | "webp" | "gif";

/** File type from the first bytes, not from the name or the declared MIME type. */
export function sniffType(bytes: Uint8Array): ImageType | null {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return "gif";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  return null;
}

export type CheckError = "empty" | "tooLarge" | "unsupported" | "corrupt" | "tooManyPixels";

export function checkFileSize(size: number): CheckError | null {
  if (!Number.isFinite(size) || size <= 0) return "empty";
  if (size > MAX_FILE_BYTES) return "tooLarge";
  return null;
}

export function checkDimensions(width: number, height: number): CheckError | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return "corrupt";
  if (width * height > MAX_PIXELS) return "tooManyPixels";
  return null;
}

/** Size that fits into maxSide on the longer side, keeping the aspect ratio. Never upscales. */
export function fitSize(width: number, height: number, maxSide = MAX_SIDE): { width: number; height: number; scaled: boolean } {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height, scaled: false };
  const f = maxSide / longest;
  return { width: Math.max(1, Math.round(width * f)), height: Math.max(1, Math.round(height * f)), scaled: true };
}

/** Largest allowed export scale ≤ requested, so no side exceeds EXPORT_MAX_SIDE. */
export function exportScaleFor(width: number, height: number, requested: number): ExportScale {
  const want = (EXPORT_SCALES as readonly number[]).includes(requested) ? requested : 1;
  const longest = Math.max(width, height);
  for (const s of [4, 2, 1] as const) if (s <= want && longest * s <= EXPORT_MAX_SIDE) return s;
  return 1;
}

export function exportSize(width: number, height: number, requested: number): { width: number; height: number; scale: ExportScale } {
  const scale = exportScaleFor(width, height, requested);
  return { width: width * scale, height: height * scale, scale };
}

/** Nearest-neighbour upscale by an integer factor. */
export function upscaleNearest(img: Pixels, factor: number): Pixels {
  const f = Math.max(1, Math.floor(factor));
  const w = img.width * f;
  const h = img.height * f;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const sy = Math.floor(y / f);
    for (let x = 0; x < w; x += 1) {
      const sx = Math.floor(x / f);
      const s = (sy * img.width + sx) * 4;
      const d = (y * w + x) * 4;
      data[d] = img.data[s];
      data[d + 1] = img.data[s + 1];
      data[d + 2] = img.data[s + 2];
      data[d + 3] = img.data[s + 3];
    }
  }
  return { width: w, height: h, data };
}

/** Safe download name: no paths, no reserved characters, ASCII-friendly, always ends in -fotobox.png. */
export function safeFilename(original: string | null | undefined, suffix = ""): string {
  let base = typeof original === "string" ? original : "";
  base = base.split(/[\\/]/).pop() ?? "";
  base = base.replace(/\.[A-Za-z0-9]{1,5}$/, "");
  base = base
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_.]+|[-_.]+$/g, "")
    .slice(0, 60)
    .replace(/[-_]+$/g, "");
  if (!base || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base = "bild";
  const extra = suffix ? "-" + suffix.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") : "";
  return base + "-fotobox" + (extra === "-" ? "" : extra) + ".png";
}
