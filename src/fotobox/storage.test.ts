import assert from "node:assert/strict";
import test from "node:test";
import { MAX_PRESETS, STORE_KEY, loadState, parseState, resetStore, saveState, serializeState } from "./storage.ts";
import { builtinStack } from "./presets.ts";

class Mem {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

const preset = (i: number) => ({ id: "u" + i, name: "Preset " + i, stack: builtinStack("crt") });

test("settings and own presets are saved and loaded", () => {
  const m = new Mem();
  assert.equal(loadState(m).status, "empty");
  assert.equal(saveState(m, { presets: [preset(1)], exportScale: 4, compare: true }), true);
  const raw = JSON.parse(m.getItem(STORE_KEY) as string);
  assert.equal(raw.schema, "consolecheat-fotobox");
  assert.equal(raw.version, 1);
  const loaded = loadState(m);
  assert.equal(loaded.status, "ok");
  assert.equal(loaded.state.presets.length, 1);
  assert.equal(loaded.state.presets[0].name, "Preset 1");
  assert.equal(loaded.state.presets[0].stack.length, 2);
  assert.equal(loaded.state.exportScale, 4);
  assert.equal(loaded.state.compare, true);
});

test("corrupt data falls back to defaults", () => {
  for (const bad of ["{oops", "[]", "null", '{"schema":"x","version":1,"presets":[]}', '{"schema":"consolecheat-fotobox","version":2,"presets":[]}', '{"schema":"consolecheat-fotobox","version":1}']) {
    assert.equal(parseState(bad), null, bad);
    const m = new Mem();
    m.setItem(STORE_KEY, bad);
    const r = loadState(m);
    assert.equal(r.status, "corrupt");
    assert.deepEqual(r.state, { presets: [], exportScale: 1, compare: false });
    assert.equal(m.getItem(STORE_KEY), bad, "corrupt data is not overwritten on load");
  }
  assert.equal(loadState(null).status, "blocked");
});

test("preset validation: invalid presets are dropped, at most 30 kept", () => {
  const many = { schema: "consolecheat-fotobox", version: 1, presets: Array.from({ length: 40 }, (_, i) => preset(i)) };
  assert.equal(parseState(JSON.stringify(many))?.presets.length, MAX_PRESETS);
  const broken = {
    schema: "consolecheat-fotobox",
    version: 1,
    presets: [preset(1), { id: "b", name: "Bad", stack: [{ kind: "pixel", strength: 50, block: 99 }] }, { id: "c", name: "", stack: [] }, { id: "d", name: "Nope", stack: [{ kind: "alien", strength: 1 }] }, "x"],
    settings: { exportScale: 3, compare: "yes" },
  };
  const s = parseState(JSON.stringify(broken));
  assert.deepEqual(s?.presets.map((p) => p.name), ["Preset 1"]);
  assert.equal(s?.exportScale, 1);
  assert.equal(s?.compare, false);
});

test("no image data is written to storage", () => {
  const m = new Mem();
  const p = { ...preset(1), image: "data:image/png;base64,AAAA", stack: builtinStack("vhs").map((e) => ({ ...e, pixels: [1, 2, 3] })) } as never;
  saveState(m, { presets: [p], exportScale: 2, compare: false, photo: "data:image/png;base64,BBBB" } as never);
  const raw = m.getItem(STORE_KEY) as string;
  assert.doesNotMatch(raw, /data:image|pixels|photo|image/);
  const parsed = JSON.parse(raw);
  assert.deepEqual(Object.keys(parsed).sort(), ["presets", "schema", "settings", "version"]);
  assert.deepEqual(Object.keys(parsed.presets[0]).sort(), ["id", "name", "stack"]);
  assert.ok(serializeState({ presets: [], exportScale: 1, compare: false }).length < 200);
});

test("reset removes only consolecheat-fotobox-v1", () => {
  const m = new Mem();
  m.setItem(STORE_KEY, "{}");
  m.setItem("consolecheat-lang", "en");
  m.setItem("consolecheat-theme", "light");
  m.setItem("consolecheat-rumble-v1", "{}");
  assert.equal(resetStore(m), true);
  assert.equal(m.getItem(STORE_KEY), null);
  assert.deepEqual([...m.map.keys()].sort(), ["consolecheat-lang", "consolecheat-rumble-v1", "consolecheat-theme"]);
});
