// Same-origin module worker that applies the effect stack off the main thread.
import { applyStack, type Effect, type Pixels } from "./effects.ts";

type Req = { id: number; width: number; height: number; buffer: ArrayBuffer; stack: Effect[] };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Req>) => void) | null;
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
};

scope.onmessage = (e) => {
  const { id, width, height, buffer, stack } = e.data;
  const img: Pixels = { width, height, data: new Uint8ClampedArray(buffer) };
  const out = applyStack(img, stack);
  const outBuffer = (out.data.buffer as ArrayBuffer);
  scope.postMessage({ id, width, height, buffer: outBuffer }, [outBuffer]);
};
