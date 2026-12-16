import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import {
  DITHER_METHODS,
  EFFECT_KINDS,
  PALETTE_IDS,
  REDUCE_PALETTES,
  STACK_MAX,
  defaultEffect,
  moveEffect,
  newEffectId,
  type DitherMethod,
  type Effect,
  type EffectKind,
  type Pixels,
} from "./effects.ts";
import { fill, type Copy, type Lang } from "./messages.ts";
import { BUILTIN_PRESETS, builtinStack, type BuiltinPresetId } from "./presets.ts";
import {
  EXPORT_SCALES,
  checkDimensions,
  checkFileSize,
  exportScaleFor,
  fitSize,
  safeFilename,
  sniffType,
  upscaleNearest,
  type CheckError,
  type ExportScale,
} from "./image.ts";
import { CameraSession, cameraSupported, installCameraStopTriggers, type CameraError } from "./camera.ts";
import { commit, createHistory, redo as redoHistory, seal, undo as undoHistory, type History } from "./history.ts";
import { cycle, firstPad, isFormControl, moveIndex, pollPad, shortcutFor, type PadAction, type PadLike, type PadMemory } from "./gamepad.ts";
import { Processor } from "./processor.ts";
import { MAX_PRESETS, STORE_KEY, cleanName, loadState, newId, saveState, type OwnPreset, type StorageLike } from "./storage.ts";


function browserStorage(): StorageLike | null {
  try {
    localStorage.getItem(STORE_KEY);
    return localStorage;
  } catch {
    return null;
  }
}

type Notice = { text: string; kind: "ok" | "bad" };
type Source = { image: Pixels; name: string; original: { width: number; height: number }; scaled: boolean };
type PresetRef = { kind: "builtin"; id: BuiltinPresetId } | { kind: "own"; id: string };

const CAM_W = 480;

function canvasOf(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  return c.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
}

function toImageData(img: Pixels): ImageData {
  return new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
}

function drawTo(canvas: HTMLCanvasElement | null, img: Pixels | null) {
  if (!canvas) return;
  if (!img) {
    canvas.width = 1;
    canvas.height = 1;
    return;
  }
  if (canvas.width !== img.width || canvas.height !== img.height) {
    canvas.width = img.width;
    canvas.height = img.height;
  }
  ctx2d(canvas).putImageData(toImageData(img), 0, 0);
}

/** Downscales a decoded source to fit 2048 px, with high-quality smoothing done in halves to avoid aliasing. */
function readScaled(src: CanvasImageSource, width: number, height: number): Source["image"] {
  const fit = fitSize(width, height);
  let cur = canvasOf(width, height);
  ctx2d(cur).drawImage(src, 0, 0);
  let cw = width;
  let ch = height;
  while (cw / 2 >= fit.width && ch / 2 >= fit.height && cw > 1 && ch > 1) {
    const next = canvasOf(Math.round(cw / 2), Math.round(ch / 2));
    const c = ctx2d(next);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.drawImage(cur, 0, 0, next.width, next.height);
    cur = next;
    cw = next.width;
    ch = next.height;
  }
  if (cw !== fit.width || ch !== fit.height) {
    const next = canvasOf(fit.width, fit.height);
    const c = ctx2d(next);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.drawImage(cur, 0, 0, fit.width, fit.height);
    cur = next;
  }
  const data = ctx2d(cur).getImageData(0, 0, fit.width, fit.height);
  return { width: data.width, height: data.height, data: data.data };
}

/** A generated sample picture: sky gradient, sun, hills and a checker band. */
function sampleImage(): Pixels {
  const w = 480;
  const h = 320;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      let r = 90 + (y / h) * 140;
      let g = 140 + (y / h) * 80;
      let b = 230 - (y / h) * 60;
      const sun = Math.hypot(x - 350, y - 80);
      if (sun < 45) {
        r = 255;
        g = 220 - sun;
        b = 90;
      }
      const hill1 = 200 + 40 * Math.sin(x / 70);
      const hill2 = 240 + 30 * Math.sin(x / 45 + 2);
      if (y > hill1) {
        r = 60 + (y - hill1) * 0.4;
        g = 140 - (y - hill1) * 0.3;
        b = 70;
      }
      if (y > hill2) {
        r = 30;
        g = 90 + ((Math.floor(x / 16) + Math.floor(y / 16)) % 2) * 40;
        b = 50;
      }
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

export function FotoBox({ text, lang, generation }: { text: Copy; lang: Lang; generation: number }) {
  void lang;
  const store = useRef<StorageLike | null>(null);
  if (store.current === null) store.current = browserStorage();
  const initial = useRef(loadState(store.current));

  const [source, setSource] = useState<Source | null>(null);
  const [result, setResult] = useState<Pixels | null>(null);
  const [history, setHistory] = useState<History>(() => createHistory(builtinStack("gameboy")));
  const stack = history.present;
  const [selected, setSelected] = useState(0);
  const [presetIndex, setPresetIndex] = useState(1);
  const [ownPresets, setOwnPresets] = useState<OwnPreset[]>(initial.current.state.presets);
  const [exportScale, setExportScale] = useState<ExportScale>(initial.current.state.exportScale);
  const [compare, setCompare] = useState(initial.current.state.compare);
  const [comparePos, setComparePos] = useState(50);
  const [presetName, setPresetName] = useState("");
  const [addKind, setAddKind] = useState<EffectKind>("pixel");
  const [status, setStatus] = useState<Notice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<CameraError | null>(null);
  const [padName, setPadName] = useState<string | null>(null);

  const beforeRef = useRef<HTMLCanvasElement>(null);
  const afterRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const processor = useRef<Processor | null>(null);
  const camera = useRef<CameraSession | null>(null);
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const resultRef = useRef(result);
  resultRef.current = result;
  const cameraOnRef = useRef(cameraOn);
  cameraOnRef.current = cameraOn;
  const loadToken = useRef(0);

  const say = useCallback((t: string, kind: "ok" | "bad" = "ok") => {
    setStatus({ text: t, kind });
    if (kind === "ok") setError(null);
  }, []);
  const fail = useCallback((t: string) => {
    setError(t);
    setStatus({ text: t, kind: "bad" });
  }, []);

  // Storage notice on load, and reload after the Datenschutz reset (generation changes).
  useEffect(() => {
    const loaded = loadState(store.current);
    setOwnPresets(loaded.state.presets);
    setExportScale(loaded.state.exportScale);
    setCompare(loaded.state.compare);
    if (loaded.status === "corrupt") say(text.storeCorrupt, "bad");
    if (loaded.status === "blocked") say(text.storeBlocked, "bad");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generation]);

  const persist = useCallback(
    (presets: OwnPreset[], scale: ExportScale, cmp: boolean) => {
      if (!saveState(store.current, { presets, exportScale: scale, compare: cmp }) && store.current) say(text.saveFailed, "bad");
    },
    [say, text],
  );

  // ---------- processing ----------
  useEffect(() => {
    processor.current = new Processor();
    return () => {
      processor.current?.dispose();
      processor.current = null;
    };
  }, []);

  useEffect(() => {
    if (!source) {
      setResult(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const p = processor.current;
      if (!p) return;
      const started = performance.now();
      setBusy(true);
      p.process(source.image, stack).then((res) => {
        if (cancelled || !res) return;
        setResult(res.image);
        setBusy(false);
        setStatus((s) =>
          s && s.kind === "bad"
            ? s
            : { text: fill(text.processed, { ms: Math.round(performance.now() - started), where: res.where === "worker" ? text.whereWorker : text.whereMain }), kind: "ok" },
        );
      });
    }, 90);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [source, stack, text]);

  useEffect(() => {
    drawTo(beforeRef.current, source?.image ?? null);
  }, [source]);
  useEffect(() => {
    drawTo(afterRef.current, result ?? source?.image ?? null);
  }, [result, source]);

  // ---------- loading images ----------
  const loadBlob = useCallback(
    async (blob: Blob, name: string) => {
      const token = ++loadToken.current;
      const sizeError = checkFileSize(blob.size);
      if (sizeError) return fail(text.errors[sizeError]);
      const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
      const type = sniffType(head);
      if (!type) return fail(text.errors.unsupported);
      let bitmap: ImageBitmap;
      try {
        // Decoding and drawing to a canvas re-encodes the pixels, which drops EXIF data.
        // "from-image" applies the EXIF orientation, so the photo is shown upright.
        bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
      } catch {
        try {
          bitmap = await createImageBitmap(blob);
        } catch {
          return fail(text.errors.corrupt);
        }
      }
      if (token !== loadToken.current) {
        bitmap.close();
        return;
      }
      const dimError: CheckError | null = checkDimensions(bitmap.width, bitmap.height);
      if (dimError) {
        bitmap.close();
        return fail(text.errors[dimError]);
      }
      const ow = bitmap.width;
      const oh = bitmap.height;
      let image: Pixels;
      try {
        image = readScaled(bitmap, ow, oh);
      } catch {
        bitmap.close();
        return fail(text.errors.corrupt);
      }
      bitmap.close();
      const scaled = image.width !== ow || image.height !== oh;
      setSource({ image, name, original: { width: ow, height: oh }, scaled });
      say(scaled ? fill(text.loadedScaled, { w: image.width, h: image.height, ow, oh }) : fill(text.loaded, { w: image.width, h: image.height }));
    },
    [fail, say, text],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) {
            e.preventDefault();
            void loadBlob(f, f.name || "paste");
            return;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [loadBlob]);

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) void loadBlob(f, f.name);
  }

  function useSample() {
    setSource({ image: sampleImage(), name: "testbild", original: { width: 480, height: 320 }, scaled: false });
    say(text.sampleLoaded);
  }

  // ---------- camera ----------
  const stopCamera = useCallback(
    (reason?: "hidden" | "pagehide") => {
      const had = camera.current?.stop() ?? false;
      if (videoRef.current) videoRef.current.srcObject = null;
      if (had || cameraOnRef.current) {
        setCameraOn(false);
        if (reason === "hidden") say(text.cameraHidden);
        else if (!reason) say(text.cameraStopped);
      }
    },
    [say, text],
  );

  useEffect(() => {
    const session = new CameraSession(typeof navigator !== "undefined" ? navigator.mediaDevices : null);
    camera.current = session;
    const cleanup = installCameraStopTriggers(session, document, window, (reason) => {
      if (videoRef.current) videoRef.current.srcObject = null;
      setCameraOn(false);
      if (reason === "hidden") setStatus({ text: text.cameraHidden, kind: "ok" });
    });
    return () => {
      cleanup();
      camera.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startCamera() {
    setCameraError(null);
    const media = typeof navigator !== "undefined" ? navigator.mediaDevices : null;
    const session = camera.current;
    if (!session) return;
    if (!cameraSupported(media, window.isSecureContext)) {
      setCameraError("unsupported");
      setStatus({ text: text.cameraErrors.unsupported, kind: "bad" });
      return;
    }
    const res = await session.start();
    if (!res.ok) {
      if (res.cancelled) return;
      setCameraError(res.error);
      setStatus({ text: text.cameraErrors[res.error], kind: "bad" });
      return;
    }
    const video = videoRef.current;
    if (video) {
      video.srcObject = res.stream;
      try {
        await video.play();
      } catch {
        // Autoplay of a muted stream can still be refused; frames arrive once it plays.
      }
    }
    setCameraOn(true);
    say(text.cameraStarted);
  }

  // Live preview with effects, throttled.
  useEffect(() => {
    if (!cameraOn) return;
    let stopped = false;
    let timer = 0;
    const p = new Processor();
    const tick = async () => {
      if (stopped) return;
      const video = videoRef.current;
      if (video && video.videoWidth > 0) {
        const w = CAM_W;
        const h = Math.max(1, Math.round((video.videoHeight / video.videoWidth) * w));
        const c = canvasOf(w, h);
        const cx = ctx2d(c);
        cx.translate(w, 0);
        cx.scale(-1, 1);
        cx.drawImage(video, 0, 0, w, h);
        const frame = cx.getImageData(0, 0, w, h);
        const res = await p.process({ width: w, height: h, data: frame.data }, stackRef.current);
        if (!stopped && res) drawTo(liveRef.current, res.image);
      }
      if (!stopped) timer = window.setTimeout(() => void tick(), 80);
    };
    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      p.dispose();
    };
  }, [cameraOn]);

  const takeSnapshot = useCallback(() => {
    const video = videoRef.current;
    if (!cameraOnRef.current || !video || video.videoWidth === 0) return false;
    const fit = fitSize(video.videoWidth, video.videoHeight);
    const c = canvasOf(fit.width, fit.height);
    const cx = ctx2d(c);
    cx.translate(fit.width, 0);
    cx.scale(-1, 1);
    cx.drawImage(video, 0, 0, fit.width, fit.height);
    const d = cx.getImageData(0, 0, fit.width, fit.height);
    setSource({ image: { width: d.width, height: d.height, data: d.data }, name: "kamera", original: { width: video.videoWidth, height: video.videoHeight }, scaled: d.width !== video.videoWidth });
    say(fill(text.snapshotTaken, { w: d.width, h: d.height }));
    return true;
  }, [say, text]);

  // ---------- stack editing ----------
  const edit = useCallback((next: Effect[], key: string | null = null) => setHistory((h) => commit(h, next, key)), []);

  function updateEffect(index: number, patch: Partial<Effect>, key: string | null = null) {
    const next = stack.map((e, i) => (i === index ? ({ ...e, ...patch } as Effect) : e));
    edit(next, key ? index + ":" + key : null);
  }

  function addEffect() {
    if (stack.length >= STACK_MAX) return say(text.stackFull, "bad");
    const next = [...stack, defaultEffect(addKind)];
    edit(next);
    setSelected(next.length - 1);
    say(fill(text.added, { name: text.effects[addKind] }));
  }

  function removeEffect(index: number) {
    const e = stack[index];
    if (!e) return;
    edit(stack.filter((_, i) => i !== index));
    setSelected((s) => Math.max(0, Math.min(s, stack.length - 2)));
    say(fill(text.removed, { name: text.effects[e.kind] }));
  }

  function duplicateEffect(index: number) {
    if (stack.length >= STACK_MAX) return say(text.stackFull, "bad");
    const e = stack[index];
    if (!e) return;
    const next = stack.slice();
    next.splice(index + 1, 0, { ...e, id: newEffectId() });
    edit(next);
    setSelected(index + 1);
  }

  function move(index: number, delta: number) {
    const to = index + delta;
    if (to < 0 || to >= stack.length) return;
    edit(moveEffect(stack, index, to));
    setSelected(to);
    say(fill(text.moved, { n: to + 1 }));
  }

  const doUndo = useCallback(() => {
    setHistory((h) => {
      const n = undoHistory(h);
      say(n === h ? text.nothingUndo : text.undone);
      return n;
    });
  }, [say, text]);
  const doRedo = useCallback(() => {
    setHistory((h) => {
      const n = redoHistory(h);
      say(n === h ? text.nothingRedo : text.redone);
      return n;
    });
  }, [say, text]);

  // ---------- presets ----------
  const presetList: { ref: PresetRef; name: string; stack: () => Effect[] }[] = [
    ...BUILTIN_PRESETS.map((id) => ({ ref: { kind: "builtin", id } as PresetRef, name: text.presets[id], stack: () => builtinStack(id) })),
    ...ownPresets.map((p) => ({ ref: { kind: "own", id: p.id } as PresetRef, name: p.name, stack: () => p.stack.map((e) => ({ ...e, id: newEffectId() })) })),
  ];
  const presetListRef = useRef(presetList);
  presetListRef.current = presetList;

  const loadPreset = useCallback(
    (index: number) => {
      const list = presetListRef.current;
      if (index < 0 || index >= list.length) return;
      const p = list[index];
      setHistory((h) => commit(h, p.stack()));
      setPresetIndex(index);
      setSelected(0);
      say(fill(text.presetLoaded, { name: p.name }));
    },
    [say, text],
  );

  function saveOwnPreset() {
    const name = cleanName(presetName);
    if (!name) return fail(text.presetNeedName);
    const existing = ownPresets.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
    let next: OwnPreset[];
    if (existing >= 0) next = ownPresets.map((p, i) => (i === existing ? { ...p, stack: stack.map((e) => ({ ...e })) } : p));
    else {
      if (ownPresets.length >= MAX_PRESETS) return fail(text.presetFull);
      next = [...ownPresets, { id: newId(), name, stack: stack.map((e) => ({ ...e })) }];
    }
    setOwnPresets(next);
    persist(next, exportScale, compare);
    say(fill(existing >= 0 ? text.presetUpdated : text.presetSaved, { name }));
  }

  function deleteOwnPreset(id: string) {
    const p = ownPresets.find((x) => x.id === id);
    const next = ownPresets.filter((x) => x.id !== id);
    setOwnPresets(next);
    persist(next, exportScale, compare);
    if (p) say(fill(text.presetDeleted, { name: p.name }));
  }

  // ---------- export ----------
  const exportCanvas = useCallback((): { canvas: HTMLCanvasElement; name: string } | null => {
    const src = sourceRef.current;
    if (!src) return null;
    const img = resultRef.current ?? src.image;
    const scale = exportScaleFor(img.width, img.height, exportScale);
    const big = upscaleNearest(img, scale);
    const c = canvasOf(big.width, big.height);
    ctx2d(c).putImageData(toImageData(big), 0, 0);
    return { canvas: c, name: safeFilename(src.name) };
  }, [exportScale]);

  const savePng = useCallback(async () => {
    const ex = exportCanvas();
    if (!ex) return fail(text.needImage);
    const blob = await canvasBlob(ex.canvas);
    if (!blob) return fail(text.needImage);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = ex.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    say(fill(text.exported, { name: ex.name, w: ex.canvas.width, h: ex.canvas.height }));
  }, [exportCanvas, fail, say, text]);

  const copyPng = useCallback(async () => {
    const ex = exportCanvas();
    if (!ex) return fail(text.needImage);
    const blob = await canvasBlob(ex.canvas);
    if (!blob) return;
    try {
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard || typeof navigator.clipboard.write !== "function") throw new Error("unsupported");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      say(text.copied);
    } catch {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = ex.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      say(text.copyFallback);
    }
  }, [exportCanvas, fail, say, text]);

  const toggleCompare = useCallback(() => {
    setCompare((c) => {
      persist(ownPresets, exportScale, !c);
      return !c;
    });
  }, [persist, ownPresets, exportScale]);

  // ---------- keyboard ----------
  const keyState = useRef({ doUndo, doRedo, savePng, toggleCompare, loadPreset });
  keyState.current = { doUndo, doRedo, savePng, toggleCompare, loadPreset };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = shortcutFor(e, e.target as HTMLElement | null);
      if (!s) return;
      const k = keyState.current;
      if (s === "undo") k.doUndo();
      else if (s === "redo") k.doRedo();
      else if (s === "save") void k.savePng();
      else if (s === "compare") k.toggleCompare();
      else k.loadPreset(s.preset);
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---------- gamepad ----------
  const padIndex = useRef(presetIndex);
  padIndex.current = presetIndex;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const padActions = useRef<(a: PadAction) => void>(() => {});
  padActions.current = (a) => {
    const st = stackRef.current;
    const sel = Math.min(selectedRef.current, st.length - 1);
    if (a === "primary") {
      if (!takeSnapshot()) void savePng();
    } else if (a === "compare") toggleCompare();
    else if (a === "prevPreset") {
      const n = cycle(presetListRef.current.length, padIndex.current, -1);
      loadPreset(n);
    } else if (a === "nextPreset") {
      const n = cycle(presetListRef.current.length, padIndex.current, 1);
      loadPreset(n);
    } else if (a === "up" || a === "down") {
      setSelected(moveIndex(sel, st.length, a === "up" ? -1 : 1));
    } else if ((a === "left" || a === "right") && sel >= 0 && st[sel]) {
      const e = st[sel];
      const strength = Math.min(100, Math.max(0, e.strength + (a === "left" ? -5 : 5)));
      setHistory((h) => commit(h, h.present.map((x, i) => (i === sel ? ({ ...x, strength } as Effect) : x)), "pad:" + sel));
    }
  };

  useEffect(() => {
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return;
    let memory: PadMemory | null = null;
    let frame = 0;
    let raf = 0;
    const loop = () => {
      let pads: (Gamepad | null)[] = [];
      try {
        pads = Array.from(navigator.getGamepads());
      } catch {
        pads = [];
      }
      const pad = firstPad(pads as (PadLike | null)[]);
      const res = pollPad(pad, memory);
      memory = res.memory;
      for (const a of res.actions) {
        if (isFormControl(document.activeElement as HTMLElement | null) && (a === "left" || a === "right" || a === "up" || a === "down")) continue;
        padActions.current(a);
      }
      frame += 1;
      if (frame % 30 === 1) {
        const g = pad as (PadLike & { id?: string }) | null;
        setPadName(g ? g.id || "Gamepad" : null);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ---------- render helpers ----------
  const imgW = source?.image.width ?? 0;
  const imgH = source?.image.height ?? 0;
  const label = "flex flex-col gap-1 text-sm text-muted";

  function numberField(id: string, title: string, value: number, min: number, max: number, onChange: (v: number) => void) {
    return (
      <label className={label} htmlFor={id}>
        {title}
        <input
          id={id}
          type="number"
          className="field"
          min={min}
          max={max}
          value={value}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, Math.round(v))));
          }}
        />
      </label>
    );
  }

  function selectField<T extends string>(id: string, title: string, value: T, options: readonly { value: T; label: string }[], onChange: (v: T) => void) {
    return (
      <label className={label} htmlFor={id}>
        {title}
        <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value as T)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    );
  }

  function effectControls(e: Effect, i: number) {
    const p = "fx-" + i + "-";
    switch (e.kind) {
      case "palette":
        return selectField(p + "palette", text.paletteLabel, e.palette, PALETTE_IDS.map((id) => ({ value: id, label: text.palettes[id] })), (v) => updateEffect(i, { palette: v }));
      case "pixel":
        return (
          <label className={label} htmlFor={p + "block"}>
            {text.block}: {e.block}
            <input id={p + "block"} type="range" className="range" min={2} max={32} value={e.block} onChange={(ev) => updateEffect(i, { block: Number(ev.target.value) }, "block")} onPointerUp={() => setHistory(seal)} onBlur={() => setHistory(seal)} />
          </label>
        );
      case "dither":
        return (
          <>
            {selectField(p + "method", text.method, e.method, DITHER_METHODS.filter((m) => m !== "none").map((m) => ({ value: m, label: text.methods[m] })), (v: DitherMethod) => updateEffect(i, { method: v }))}
            {selectField(p + "palette", text.paletteLabel, e.palette, (["gray", ...PALETTE_IDS] as const).map((id) => ({ value: id, label: text.palettes[id] })), (v) => updateEffect(i, { palette: v }))}
            {e.palette === "gray"
              ? numberField(p + "colors", text.ditherColors, e.colors, 2, 8, (v) => updateEffect(i, { colors: v }, "colors"))
              : null}
          </>
        );
      case "reduce":
        return (
          <>
            {selectField(p + "palette", text.reducePalette, e.palette, REDUCE_PALETTES.map((id) => ({ value: id, label: text.reducePalettes[id] })), (v) => updateEffect(i, { palette: v }))}
            {e.palette === "median" ? numberField(p + "colors", text.colors, e.colors, 2, 64, (v) => updateEffect(i, { colors: v }, "colors")) : null}
            {selectField(p + "dither", text.method, e.dither, DITHER_METHODS.map((m) => ({ value: m, label: text.methods[m] })), (v: DitherMethod) => updateEffect(i, { dither: v }))}
          </>
        );
      case "crt":
        return (
          <>
            {numberField(p + "scan", text.scanlines, e.scanlines, 1, 8, (v) => updateEffect(i, { scanlines: v }, "scanlines"))}
            <label className={label} htmlFor={p + "vig"}>
              {text.vignette}: {e.vignette}
              <input id={p + "vig"} type="range" className="range" min={0} max={100} value={e.vignette} onChange={(ev) => updateEffect(i, { vignette: Number(ev.target.value) }, "vignette")} onPointerUp={() => setHistory(seal)} onBlur={() => setHistory(seal)} />
            </label>
            <label className="flex items-center gap-2 text-sm text-fg">
              <input type="checkbox" checked={e.mask} onChange={(ev) => updateEffect(i, { mask: ev.target.checked })} />
              {text.mask}
            </label>
          </>
        );
      case "vhs":
        return (
          <>
            <label className={label} htmlFor={p + "chroma"}>
              {text.chroma}: {e.chroma}
              <input id={p + "chroma"} type="range" className="range" min={0} max={20} value={e.chroma} onChange={(ev) => updateEffect(i, { chroma: Number(ev.target.value) }, "chroma")} onPointerUp={() => setHistory(seal)} onBlur={() => setHistory(seal)} />
            </label>
            <label className={label} htmlFor={p + "jitter"}>
              {text.jitter}: {e.jitter}
              <input id={p + "jitter"} type="range" className="range" min={0} max={100} value={e.jitter} onChange={(ev) => updateEffect(i, { jitter: Number(ev.target.value) }, "jitter")} onPointerUp={() => setHistory(seal)} onBlur={() => setHistory(seal)} />
            </label>
            <div className="flex flex-wrap items-end gap-2">
              {numberField(p + "seed", text.seed, e.seed, 0, 999999, (v) => updateEffect(i, { seed: v }, "seed"))}
              <button type="button" className="btn btn-ghost" onClick={() => updateEffect(i, { seed: Math.floor(Math.random() * 1000000) })}>
                {text.newSeed}
              </button>
            </div>
          </>
        );
    }
  }

  const effectiveScale = source ? exportScaleFor(imgW, imgH, exportScale) : exportScale;

  return (
    <div className="flex flex-col gap-6" data-testid="fotobox">
      <p className="sr-only" role="status" aria-live="polite" data-testid="status">
        {status?.text ?? ""}
      </p>
      {status ? (
        <p className={"rounded-lg px-4 py-3 text-sm " + (status.kind === "bad" ? "notice-bad" : "notice-ok")} aria-hidden="true" data-testid="status-visible">
          {status.text}
        </p>
      ) : null}
      <p role="alert" className="sr-only" data-testid="error">
        {error ?? ""}
      </p>

      <section
        className={"panel rounded-xl px-4 py-4 sm:px-5" + (dragOver ? " drop-active" : "")}
        aria-labelledby="input-heading"
        data-testid="dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        <h3 id="input-heading" className="font-display text-xl font-semibold tracking-tight">
          {text.inputHeading}
        </h3>
        <p className="mt-2 text-sm text-muted">{dragOver ? text.dropActive : text.dropHint}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="btn btn-primary cursor-pointer" htmlFor="foto-file">
            {text.pick}
          </label>
          <input
            ref={fileRef}
            id="foto-file"
            data-testid="file"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void loadBlob(f, f.name);
              e.target.value = "";
            }}
          />
          <button type="button" className="btn btn-ghost" onClick={useSample} data-testid="sample">
            {text.useSample}
          </button>
          {cameraOn ? (
            <>
              <button type="button" className="btn btn-primary" onClick={takeSnapshot} data-testid="snapshot">
                {text.snapshot}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => stopCamera()} data-testid="camera-stop">
                {text.cameraStop}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={() => void startCamera()} data-testid="camera-start">
              {text.cameraStart}
            </button>
          )}
        </div>
        {cameraError ? (
          <p className="notice-warn mt-3 rounded-lg px-3 py-2 text-sm" data-testid="camera-error">
            {text.cameraErrors[cameraError]}
          </p>
        ) : null}
        <div className={cameraOn ? "mt-3" : "hidden"}>
          <video ref={videoRef} muted playsInline className="hidden" data-testid="camera-video" />
          <canvas ref={liveRef} role="img" aria-label={text.cameraLive} className="pixel-canvas max-w-full rounded-lg" data-testid="camera-live" />
        </div>
        {padName ? <p className="mt-3 text-xs text-subtle">{fill(text.padStatus, { id: padName })}</p> : null}
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="panel rounded-xl px-4 py-4 sm:px-5" aria-labelledby="preview-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="preview-heading" className="font-display text-xl font-semibold tracking-tight">
              {text.previewHeading}
            </h3>
            <label className="flex items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                checked={compare}
                data-testid="compare"
                onChange={() => toggleCompare()}
              />
              {text.compare}
            </label>
          </div>
          {!source ? <p className="mt-3 text-sm text-muted">{text.noImage}</p> : null}
          <div className="preview-stage relative mt-3" data-testid="stage" hidden={!source}>
            <canvas ref={afterRef} role="img" aria-label={text.altAfter} className="pixel-canvas block h-auto w-full rounded-lg" data-testid="after" />
            <div className="absolute inset-0 overflow-hidden rounded-lg" style={{ clipPath: compare ? "inset(0 " + (100 - comparePos) + "% 0 0)" : "inset(0 100% 0 0)" }} aria-hidden={!compare}>
              <canvas ref={beforeRef} role="img" aria-label={text.altBefore} className="pixel-canvas block h-auto w-full" data-testid="before" />
            </div>
            {compare ? <div className="compare-line" style={{ left: comparePos + "%" }} aria-hidden="true" data-testid="compare-line" /> : null}
          </div>
          {compare && source ? (
            <label className={label + " mt-3"} htmlFor="compare-pos">
              {text.comparePos}: {comparePos} % ({text.before} | {text.after})
              <input id="compare-pos" type="range" className="range" min={0} max={100} value={comparePos} onChange={(e) => setComparePos(Number(e.target.value))} data-testid="compare-pos" />
            </label>
          ) : null}
          {busy ? <p className="mt-2 text-xs text-subtle">{text.processing}</p> : null}
        </section>

        <section className="panel rounded-xl px-4 py-4 sm:px-5" aria-labelledby="preset-heading">
          <h3 id="preset-heading" className="font-display text-xl font-semibold tracking-tight">
            {text.presetHeading}
          </h3>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={text.presetHeading}>
            {presetList.map((p, i) => (
              <button
                key={p.ref.kind + p.ref.id}
                type="button"
                className="chip"
                aria-pressed={presetIndex === i}
                onClick={() => loadPreset(i)}
                data-testid={"preset-" + p.ref.id}
                title={i < 9 ? String(i + 1) : undefined}
              >
                {i < 9 ? <span className="mr-1 text-xs text-subtle">{i + 1}</span> : null}
                {p.name}
              </button>
            ))}
          </div>
          <h4 className="mt-4 text-sm font-semibold text-fg">{text.ownPresets}</h4>
          {ownPresets.length === 0 ? <p className="mt-1 text-sm text-muted">{text.ownEmpty}</p> : null}
          <ul className="mt-1 flex flex-col gap-1">
            {ownPresets.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate text-fg">{p.name}</span>
                <button type="button" className="btn btn-ghost" aria-label={fill(text.deletePreset, { name: p.name })} onClick={() => deleteOwnPreset(p.id)}>
                  {text.remove}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className={label + " min-w-0 flex-1"} htmlFor="preset-name">
              {text.presetName}
              <input id="preset-name" type="text" className="field" maxLength={40} value={presetName} onChange={(e) => setPresetName(e.target.value)} data-testid="preset-name" />
            </label>
            <button type="button" className="btn btn-ghost" onClick={saveOwnPreset} data-testid="preset-save">
              {text.savePreset}
            </button>
          </div>
        </section>
      </div>

      <section className="panel rounded-xl px-4 py-4 sm:px-5" aria-labelledby="stack-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="stack-heading" className="font-display text-xl font-semibold tracking-tight">
            {text.stackHeading}
          </h3>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost" onClick={doUndo} disabled={!history.past.length} data-testid="undo">
              {text.undo}
            </button>
            <button type="button" className="btn btn-ghost" onClick={doRedo} disabled={!history.future.length} data-testid="redo">
              {text.redo}
            </button>
          </div>
        </div>
        {stack.length === 0 ? <p className="mt-3 text-sm text-muted">{text.stackEmpty}</p> : null}
        <ol className="mt-3 flex flex-col gap-3" data-testid="stack">
          {stack.map((e, i) => (
            <li
              key={e.id}
              className={"effect-item rounded-lg px-3 py-3" + (selected === i ? " is-selected" : "")}
              aria-current={selected === i ? "true" : undefined}
              data-testid={"effect-" + i}
              onFocus={() => setSelected(i)}
              onPointerDown={() => setSelected(i)}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-fg">
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={e.enabled} onChange={(ev) => updateEffect(i, { enabled: ev.target.checked })} aria-label={text.enabled + ": " + fill(text.effectLabel, { n: i + 1, name: text.effects[e.kind] })} />
                    {fill(text.effectLabel, { n: i + 1, name: text.effects[e.kind] })}
                  </label>
                </p>
                <div className="flex flex-wrap gap-1">
                  <button type="button" className="btn btn-ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label={text.up + ": " + text.effects[e.kind]}>
                    ↑
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => move(i, 1)} disabled={i === stack.length - 1} aria-label={text.down + ": " + text.effects[e.kind]}>
                    ↓
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => duplicateEffect(i)} aria-label={text.duplicate + ": " + text.effects[e.kind]}>
                    ⧉
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => removeEffect(i)} aria-label={text.remove + ": " + text.effects[e.kind]}>
                    ✕
                  </button>
                </div>
              </div>
              <label className={label + " mt-2"} htmlFor={"fx-" + i + "-strength"}>
                {text.strength}: {e.strength} %
                <input
                  id={"fx-" + i + "-strength"}
                  type="range"
                  className="range"
                  min={0}
                  max={100}
                  value={e.strength}
                  onChange={(ev) => updateEffect(i, { strength: Number(ev.target.value) }, "strength")}
                  onPointerUp={() => setHistory(seal)}
                  onBlur={() => setHistory(seal)}
                  data-testid={"strength-" + i}
                />
              </label>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">{effectControls(e, i)}</div>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className={label} htmlFor="add-kind">
            {text.addEffect}
            <select id="add-kind" className="field" value={addKind} onChange={(e) => setAddKind(e.target.value as EffectKind)}>
              {EFFECT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {text.effects[k]}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn btn-primary" onClick={addEffect} data-testid="add-effect">
            {text.add}
          </button>
        </div>
        <p className="mt-3 text-xs text-subtle">{text.ownPaletteNote}</p>
      </section>

      <section className="panel rounded-xl px-4 py-4 sm:px-5" aria-labelledby="export-heading">
        <h3 id="export-heading" className="font-display text-xl font-semibold tracking-tight">
          {text.exportHeading}
        </h3>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className={label} htmlFor="export-scale">
            {text.exportScale}
            <select
              id="export-scale"
              className="field"
              value={exportScale}
              data-testid="export-scale"
              onChange={(e) => {
                const v = Number(e.target.value) as ExportScale;
                setExportScale(v);
                persist(ownPresets, v, compare);
              }}
            >
              {EXPORT_SCALES.map((s) => (
                <option key={s} value={s}>
                  {source ? fill(text.scaleOption, { n: s, w: imgW * exportScaleFor(imgW, imgH, s), h: imgH * exportScaleFor(imgW, imgH, s) }) : s + "×"}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn btn-primary" onClick={() => void savePng()} data-testid="save-png">
            {text.savePng}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => void copyPng()} data-testid="copy-png">
            {text.copyPng}
          </button>
        </div>
        {source && effectiveScale !== exportScale ? <p className="mt-2 text-xs text-subtle">{text.scaleCapped}</p> : null}
      </section>
    </div>
  );
}
