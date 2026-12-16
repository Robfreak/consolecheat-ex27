# Retro-Fotobox · consolecheat-ex27

Fotos im Browser in Retro-Looks verwandeln: Game-Boy-Palette, Pixelraster, Dithering, Farbreduktion, CRT-Scanlines und VHS-Glitch. Nichts wird hochgeladen.

**Live:** https://robfreak.github.io/consolecheat-ex27/ (nachdem GitHub Pages eingeschaltet ist, siehe unten)

## Funktionen

- **Bild laden:** Dateiauswahl, Drag & Drop oder Einfügen (Strg+V). PNG, JPEG, WebP und GIF (erstes Bild); höchstens **20 MB** und **40 Megapixel**. Der Typ wird an den ersten Bytes erkannt; nicht unterstützte oder beschädigte Dateien bekommen eine klare Meldung. Größere Bilder werden für die Bearbeitung auf **2048 px** lange Seite verkleinert.
- Das Bild wird dekodiert (`createImageBitmap` mit `imageOrientation: "from-image"`) und auf ein Canvas gezeichnet. Dadurch wird die EXIF-Ausrichtung angewendet und EXIF-Daten (z. B. GPS) werden entfernt.
- **Kamera (optional):** nur nach Klick auf „Kamera starten“, mit Live-Vorschau samt Effekten, „Foto aufnehmen“ und „Kamera stoppen“. Stoppen, verstecktes Tab, Verlassen der Seite und Unmount beenden alle Spuren. Ohne Kamera oder bei verweigerter Erlaubnis erscheint ein Hinweis, ohne Konsolenfehler.
- **Effekte** (`src/fotobox/effects.ts`, reine Funktionen auf ImageData):
  - Game-Boy-Palette mit 4 Farben: Game Boy (DMG-Grün), Pocket (Grau) sowie die eigenen Paletten Game-Boy-Light-Blau, Bernstein, Neon und Eis.
  - Pixelraster mit Blockgröße 2–32.
  - Dithering: geordnet mit Bayer 2×2, 4×4 oder 8×8, oder Floyd–Steinberg; auf Graustufen (2–8) oder eine 4-Farben-Palette.
  - Farbreduktion auf 2–64 Farben per Median-Cut oder feste Palette: NES-ähnlich (2C02), CGA (16 Farben), PICO-8 (16 Farben), optional mit Dithering.
  - CRT: Scanlines, Vignette, optionale RGB-Subpixel-Maske.
  - VHS-Glitch: Farbversatz und Zeilenflattern mit festem Seed (gleicher Seed = gleiches Ergebnis).
  - Die Effekte bilden einen geordneten Stapel (höchstens 12) mit Stärke 0–100 %, Ein/Aus, Duplizieren, Löschen und Umsortieren. Stärke 0 ist die Identität. Rückgängig/Wiederholen.
- **Vorschau:** Vorher/Nachher-Vergleich mit Schieberegler.
- **Presets:** Original, Game Boy, Pocket, 8-Bit, CRT, VHS sowie eigene Presets (höchstens 30).
- **Berechnung:** im selben Origin in einem Web Worker (`effects.worker.ts`); ohne Worker Effekt für Effekt im Hauptthread mit Pausen. Regleränderungen werden 90 ms entprellt.
- **Export:** PNG mit 1×, 2× oder 4× (nächster Nachbar), höchstens 4096 px pro Seite; die Skalierung wird bei Bedarf reduziert. Kopieren in die Zwischenablage, sonst Download. Der Dateiname wird bereinigt (`name-fotobox.png`).
- **Speicher:** nur Einstellungen und eigene Presets, nie Bilder, unter `consolecheat-fotobox-v1`: `{ schema: "consolecheat-fotobox", version: 1, settings: { exportScale, compare }, presets: [{ id, name, stack }] }`. Unlesbares fällt auf die Standardwerte zurück. Der Löschknopf unter Datenschutz entfernt nur diesen Schlüssel.
- **Tastatur:** S speichert das PNG, C schaltet den Vergleich um, 1–9 wählen Presets, Strg+Z / Strg+Y (oder Strg+Umschalt+Z) machen rückgängig/wiederholen. In Textfeldern und Auswahllisten greifen keine Kürzel; auf Schiebereglern nur Rückgängig/Wiederholen.
- **Controller:** × macht ein Foto (bei laufender Kamera) oder speichert das PNG, ○ schaltet den Vergleich um, L1/R1 wechseln Presets, Steuerkreuz hoch/runter wählt einen Effekt, links/rechts ändert seine Stärke um 5 %. Der erste Abruf eines Controllers (beim Laden, nach Reconnect oder bei einem anderen Controller) löst nichts aus (`pollPad` wie in consolecheat-ex15).

## Offline

Keine Anfragen an Dritte: Schriften kommen per `@fontsource` (nur woff2) vom selben Host, der Worker ist same-origin. `scripts/check-dist.mjs` prüft den Build.

## Entwickeln

```
npm ci
npm test        # node --experimental-strip-types --test src/fotobox/*.test.ts
npm run build   # tsc, vite build, check-dist
npm run preview # http://localhost:4270/consolecheat-ex27/
```

Code in `src/fotobox/`. Base-Pfad `/consolecheat-ex27/`.

## GitHub Pages

Der Workflow `.github/workflows/pages.yml` testet, baut und veröffentlicht `dist/` auf den Branch `gh-pages`. Einmalig in den Repo-Einstellungen: **Settings → Pages → Deploy from a branch → `gh-pages` / `(root)`**.
