// Built-in presets. Own presets are stored separately (storage.ts).
import { sanitizeStack, type Effect } from "./effects.ts";

export type BuiltinPresetId = "original" | "gameboy" | "pocket" | "8bit" | "crt" | "vhs";
export const BUILTIN_PRESETS: readonly BuiltinPresetId[] = ["original", "gameboy", "pocket", "8bit", "crt", "vhs"];

const defs: Record<BuiltinPresetId, unknown[]> = {
  original: [],
  gameboy: [
    { id: "gb1", kind: "pixel", strength: 100, block: 4 },
    { id: "gb2", kind: "dither", strength: 100, method: "bayer4", colors: 4, palette: "gb" },
  ],
  pocket: [
    { id: "pk1", kind: "pixel", strength: 100, block: 4 },
    { id: "pk2", kind: "dither", strength: 100, method: "floyd", colors: 4, palette: "pocket" },
  ],
  "8bit": [
    { id: "b1", kind: "pixel", strength: 100, block: 5 },
    { id: "b2", kind: "reduce", strength: 100, colors: 16, palette: "nes", dither: "bayer4" },
  ],
  crt: [
    { id: "c1", kind: "reduce", strength: 60, colors: 32, palette: "median", dither: "none" },
    { id: "c2", kind: "crt", strength: 100, scanlines: 2, vignette: 45, mask: true },
  ],
  vhs: [
    { id: "v1", kind: "vhs", strength: 100, chroma: 5, jitter: 40, seed: 27 },
    { id: "v2", kind: "crt", strength: 70, scanlines: 2, vignette: 30, mask: false },
  ],
};

export function builtinStack(id: BuiltinPresetId): Effect[] {
  return sanitizeStack(defs[id]).map((e) => ({ ...e, id: id + "-" + e.id }));
}
