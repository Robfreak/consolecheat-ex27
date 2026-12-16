import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { copy, fill, initialLang, isLang } from "./messages.ts";

function shape(value: unknown, path = ""): string[] {
  if (typeof value === "string") return [path + ":" + [...value.matchAll(/\{([A-Za-z0-9]+)\}/g)].map((m) => m[1]).sort().join(",")];
  if (value && typeof value === "object") return Object.keys(value).sort().flatMap((key) => shape((value as Record<string, unknown>)[key], path + "." + key));
  return [path + ":?"];
}

test("German and English have the same keys and placeholders", () => {
  assert.deepEqual(shape(copy.de), shape(copy.en));
  for (const lang of ["de", "en"] as const) for (const line of shape(copy[lang])) assert.ok(!line.endsWith(":?"), line);
});

test("German is the default language", () => {
  assert.equal(initialLang(null), "de");
  assert.equal(initialLang("fr"), "de");
  assert.equal(initialLang("en"), "en");
  assert.ok(isLang("de"));
  assert.equal(fill("{a} und {b}", { a: 1 }), "1 und {b}");
});

test("errors, presets and storage note are complete", () => {
  for (const lang of ["de", "en"] as const) {
    assert.equal(Object.keys(copy[lang].errors).length, 5);
    assert.equal(Object.keys(copy[lang].cameraErrors).length, 5);
    assert.equal(new Set(Object.values(copy[lang].errors)).size, 5);
    assert.equal(Object.keys(copy[lang].presets).length, 6);
    assert.equal(Object.keys(copy[lang].effects).length, 6);
    assert.match(copy[lang].storageNote, /consolecheat-fotobox-v1/);
    assert.match(copy[lang].title === "Retro-Fotobox" ? "ok" : copy[lang].title, /ok|photo booth/);
  }
});

test("the photo booth wires a11y, camera stop and the pad poll as specified", () => {
  const ui = readFileSync(new URL("./FotoBox.tsx", import.meta.url), "utf8");
  assert.ok((ui.match(/aria-live="polite"/g) ?? []).length >= 1, "status live region");
  assert.match(ui, /role="alert"/);
  assert.match(ui, /installCameraStopTriggers\(session, document, window/);
  assert.match(ui, /pollPad\(pad, memory\)/);
  assert.match(ui, /shortcutFor\(e, e\.target/);
  assert.match(ui, /aria-label=\{text\.altAfter\}/);
  assert.match(ui, /aria-label=\{text\.altBefore\}/);
  assert.match(ui, /imageOrientation: "from-image"/);
  assert.doesNotMatch(ui, /getUserMedia/, "camera only through CameraSession on click");
});
