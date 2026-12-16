// Own localStorage key for the Retro-Fotobox. It holds settings and own presets only, never image data.
import { isValidStack, sanitizeStack, type Effect } from "./effects.ts";
import { EXPORT_SCALES, type ExportScale } from "./image.ts";

export const STORE_KEY = "consolecheat-fotobox-v1";
export const STORE_SCHEMA = "consolecheat-fotobox";
export const STORE_VERSION = 1;
export const LANG_KEY = "consolecheat-lang";
export const THEME_KEY = "consolecheat-theme";
export const MAX_PRESETS = 30;
export const NAME_MAX = 40;

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type OwnPreset = { id: string; name: string; stack: Effect[] };
export type StoreState = { presets: OwnPreset[]; exportScale: ExportScale; compare: boolean };

export type LoadStatus = "ok" | "empty" | "corrupt" | "blocked";

export function emptyState(): StoreState {
  return { presets: [], exportScale: 1, compare: false };
}

function plain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function cleanName(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
}

/** Parses stored state. Strict on schema, version and each preset; null means corrupt. */
export function parseState(raw: string): StoreState | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!plain(data) || data.schema !== STORE_SCHEMA || data.version !== STORE_VERSION || !Array.isArray(data.presets)) return null;
  const ids = new Set<string>();
  const presets: OwnPreset[] = [];
  for (const p of data.presets) {
    if (presets.length >= MAX_PRESETS) break;
    if (!plain(p) || !isValidStack(p.stack)) continue;
    let id = typeof p.id === "string" && /^[A-Za-z0-9-]{1,40}$/.test(p.id) ? p.id : "u" + presets.length;
    while (ids.has(id)) id += "x";
    ids.add(id);
    const name = cleanName(p.name);
    if (!name) continue;
    presets.push({ id, name, stack: sanitizeStack(p.stack) });
  }
  const settings = plain(data.settings) ? data.settings : {};
  const exportScale = (EXPORT_SCALES as readonly unknown[]).includes(settings.exportScale) ? (settings.exportScale as ExportScale) : 1;
  return { presets, exportScale, compare: settings.compare === true };
}

/** Writes only known fields, so no image data can slip in. */
const EFFECT_FIELDS = ["kind", "enabled", "strength", "palette", "block", "method", "colors", "dither", "scanlines", "vignette", "mask", "chroma", "jitter", "seed"];

/** Only known effect fields, so nothing else (and never image data) is stored. */
function cleanEffect(e: Effect): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of EFFECT_FIELDS) if (k in e) out[k] = (e as unknown as Record<string, unknown>)[k];
  return out;
}

export function serializeState(state: StoreState): string {
  return JSON.stringify({
    schema: STORE_SCHEMA,
    version: STORE_VERSION,
    settings: { exportScale: state.exportScale, compare: state.compare === true },
    presets: state.presets.slice(0, MAX_PRESETS).map((p) => ({
      id: p.id,
      name: cleanName(p.name),
      stack: p.stack.map(cleanEffect),
    })),
  });
}

export function loadState(storage: Pick<Storage, "getItem"> | null): { state: StoreState; status: LoadStatus } {
  if (!storage) return { state: emptyState(), status: "blocked" };
  let raw: string | null;
  try {
    raw = storage.getItem(STORE_KEY);
  } catch {
    return { state: emptyState(), status: "blocked" };
  }
  if (raw === null) return { state: emptyState(), status: "empty" };
  const state = parseState(raw);
  return state ? { state, status: "ok" } : { state: emptyState(), status: "corrupt" };
}

export function saveState(storage: Pick<Storage, "setItem"> | null, state: StoreState): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORE_KEY, serializeState(state));
    return true;
  } catch {
    return false;
  }
}

/** Removes only consolecheat-fotobox-v1. */
export function resetStore(storage: Pick<Storage, "removeItem">): boolean {
  try {
    storage.removeItem(STORE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function newId(): string {
  return "u" + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
}
