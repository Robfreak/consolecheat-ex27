import assert from "node:assert/strict";
import test from "node:test";
import { BUTTON_ACTIONS, cycle, edgeActions, isFormControl, moveIndex, pollPad, readButtons, shortcutFor, type PadLike, type PadMemory } from "./gamepad.ts";
import { commit, createHistory, redo, seal, undo } from "./history.ts";
import { defaultEffect } from "./effects.ts";

function pad(pressed: number[], extra: { id?: string; index?: number; axes?: number[] } = {}): PadLike {
  return {
    connected: true,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
    axes: extra.axes ?? [0, 0, 0, 0],
    ...({ id: extra.id ?? "Pad A", index: extra.index ?? 0 } as object),
  } as PadLike;
}

test("the mapping: × snapshot/export, ○ compare, D-pad selects and changes strength, L1/R1 switch presets", () => {
  assert.equal(BUTTON_ACTIONS[0], "primary");
  assert.equal(BUTTON_ACTIONS[1], "compare");
  assert.equal(BUTTON_ACTIONS[4], "prevPreset");
  assert.equal(BUTTON_ACTIONS[5], "nextPreset");
  assert.deepEqual([12, 13, 14, 15].map((i) => BUTTON_ACTIONS[i]), ["up", "down", "left", "right"]);
  assert.deepEqual(edgeActions(readButtons(pad([])), readButtons(pad([0, 15]))), ["primary", "right"]);
  assert.equal(readButtons(pad([], { axes: [-0.8, 0] }))[14], true);
  assert.equal(moveIndex(0, 3, -1), 0);
  assert.equal(moveIndex(-1, 3, -1), 2);
  assert.equal(cycle(6, 0, -1), 5);
  assert.equal(cycle(6, 5, 1), 0);
});

test("the first poll is inert: held buttons on load, reconnect or pad change do nothing", () => {
  let memory: PadMemory | null = null;
  let r = pollPad(pad([0]), memory);
  assert.deepEqual(r.actions, [], "× held on load");
  memory = r.memory;
  r = pollPad(pad([0]), memory);
  assert.deepEqual(r.actions, [], "still held");
  memory = r.memory;
  r = pollPad(pad([]), memory);
  memory = r.memory;
  r = pollPad(pad([0]), memory);
  assert.deepEqual(r.actions, ["primary"]);
  memory = r.memory;
  r = pollPad(null, memory);
  assert.equal(r.memory, null);
  r = pollPad(pad([0, 5]), r.memory);
  assert.deepEqual(r.actions, [], "first poll after reconnect");
  r = pollPad(pad([0, 5, 4], { id: "Pad B", index: 1 }), r.memory);
  assert.deepEqual(r.actions, [], "another pad starts inert");
  r = pollPad(pad([0, 5, 4, 1], { id: "Pad B", index: 1 }), r.memory);
  assert.deepEqual(r.actions, ["compare"]);
});

const body = { tagName: "BODY" };
const text = { tagName: "INPUT", type: "text" };
const number = { tagName: "INPUT", type: "number" };
const range = { tagName: "INPUT", type: "range" };
const select = { tagName: "SELECT" };
const area = { tagName: "TEXTAREA" };
const button = { tagName: "BUTTON" };
const file = { tagName: "INPUT", type: "file" };

test("keyboard shortcuts and their guards", () => {
  assert.equal(shortcutFor({ key: "s" }, body), "save");
  assert.equal(shortcutFor({ key: "C" }, body), "compare");
  assert.deepEqual(shortcutFor({ key: "3" }, body), { preset: 2 });
  assert.deepEqual(shortcutFor({ key: "Unidentified", code: "Digit9" }, body), { preset: 8 });
  assert.equal(shortcutFor({ key: "0" }, body), null);
  assert.equal(shortcutFor({ key: "z", ctrlKey: true }, body), "undo");
  assert.equal(shortcutFor({ key: "Z", metaKey: true, shiftKey: true }, body), "redo");
  assert.equal(shortcutFor({ key: "y", ctrlKey: true }, body), "redo");
  assert.equal(shortcutFor({ key: "s", ctrlKey: true }, body), null, "Ctrl+S stays with the browser");
  assert.equal(shortcutFor({ key: "s" }, button), "save");
  assert.equal(shortcutFor({ key: "s" }, file), "save");
  for (const el of [text, number, range, select, area]) {
    assert.equal(shortcutFor({ key: "s" }, el), null, el.tagName);
    assert.equal(shortcutFor({ key: "c" }, el), null, el.tagName);
    assert.equal(shortcutFor({ key: "2" }, el), null, el.tagName);
    assert.equal(isFormControl(el), true);
  }
  assert.equal(shortcutFor({ key: "z", ctrlKey: true }, text), null, "text fields keep the browser undo");
  assert.equal(shortcutFor({ key: "z", ctrlKey: true }, number), null);
  assert.equal(shortcutFor({ key: "z", ctrlKey: true }, area), null);
  assert.equal(shortcutFor({ key: "z", ctrlKey: true }, range), "undo", "undo allowed on sliders");
  assert.equal(shortcutFor({ key: "y", ctrlKey: true }, select), "redo");
  assert.equal(shortcutFor({ key: "s", altKey: true }, body), null);
});

test("undo/redo history merges slider drags into one step", () => {
  const a = [defaultEffect("pixel", "a")];
  let h = createHistory(a);
  h = commit(h, [{ ...a[0], strength: 90 }], "0:strength");
  h = commit(h, [{ ...a[0], strength: 80 }], "0:strength");
  assert.equal(h.past.length, 1);
  h = seal(h);
  h = commit(h, [{ ...a[0], strength: 70 }], "0:strength");
  assert.equal(h.past.length, 2);
  h = undo(h);
  assert.equal(h.present[0].strength, 80);
  h = undo(h);
  assert.equal(h.present[0].strength, 100);
  h = redo(h);
  assert.equal(h.present[0].strength, 80);
  assert.equal(undo(createHistory(a)).present[0].strength, 100);
});
