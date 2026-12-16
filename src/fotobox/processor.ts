// Runs the effect stack in a same-origin Web Worker. If workers are unavailable or fail,
// it falls back to the main thread, processing the stack effect by effect and yielding between effects.
import { applyEffect, clonePixels, type Effect, type Pixels } from "./effects.ts";

export type ProcessResult = { id: number; image: Pixels; where: "worker" | "main" };

export class Processor {
  private worker: Worker | null = null;
  private latest = 0;
  private pending = new Map<number, (r: ProcessResult | null) => void>();
  private workerFailed = false;

  constructor() {
    this.spawn();
  }

  get usesWorker(): boolean {
    return this.worker !== null;
  }

  private spawn() {
    if (this.workerFailed || typeof Worker === "undefined") return;
    try {
      const w = new Worker(new URL("./effects.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<{ id: number; width: number; height: number; buffer: ArrayBuffer }>) => {
        const done = this.pending.get(e.data.id);
        this.pending.delete(e.data.id);
        if (done) done(e.data.id === this.latest ? { id: e.data.id, image: { width: e.data.width, height: e.data.height, data: new Uint8ClampedArray(e.data.buffer) }, where: "worker" } : null);
      };
      w.onerror = () => {
        this.workerFailed = true;
        w.terminate();
        this.worker = null;
        const waiting = [...this.pending.values()];
        this.pending.clear();
        for (const done of waiting) done(null);
      };
      this.worker = w;
    } catch {
      this.workerFailed = true;
      this.worker = null;
    }
  }

  /** Processes the image. Resolves null if a newer request superseded this one. */
  async process(img: Pixels, stack: readonly Effect[]): Promise<ProcessResult | null> {
    const id = ++this.latest;
    for (const done of this.pending.values()) done(null);
    this.pending.clear();
    if (this.worker) {
      const copy = new Uint8ClampedArray(img.data);
      const result = await new Promise<ProcessResult | null | "fallback">((resolve) => {
        this.pending.set(id, (r) => resolve(r ?? (id === this.latest ? "fallback" : null)));
        try {
          this.worker!.postMessage({ id, width: img.width, height: img.height, buffer: copy.buffer, stack }, [copy.buffer]);
        } catch {
          this.pending.delete(id);
          resolve("fallback");
        }
      });
      if (result !== "fallback") return result;
    }
    let cur = clonePixels(img);
    for (const e of stack) {
      await new Promise((r) => setTimeout(r, 0));
      if (id !== this.latest) return null;
      cur = applyEffect(cur, e);
    }
    return id === this.latest ? { id, image: cur, where: "main" } : null;
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    for (const done of this.pending.values()) done(null);
    this.pending.clear();
  }
}
