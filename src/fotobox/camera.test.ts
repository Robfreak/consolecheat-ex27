import assert from "node:assert/strict";
import test from "node:test";
import { CameraSession, cameraSupported, classifyCameraError, installCameraStopTriggers, stopStream } from "./camera.ts";

function mockStream(n = 2) {
  const tracks = Array.from({ length: n }, (_, i) => ({ kind: i ? "audio" : "video", stopped: 0, stop() { this.stopped += 1; } }));
  return { tracks, getTracks: () => tracks };
}

function mockMedia(result: () => Promise<unknown>) {
  const calls: unknown[] = [];
  return { calls, getUserMedia: (c: unknown) => { calls.push(c); return result() as Promise<MediaStream>; } };
}

class Emitter {
  listeners = new Map<string, Set<() => void>>();
  hidden = false;
  addEventListener(t: string, f: () => void) {
    if (!this.listeners.has(t)) this.listeners.set(t, new Set());
    this.listeners.get(t)!.add(f);
  }
  removeEventListener(t: string, f: () => void) {
    this.listeners.get(t)?.delete(f);
  }
  fire(t: string) {
    for (const f of this.listeners.get(t) ?? []) f();
  }
}

test("stop ends every track", () => {
  const s = mockStream(3);
  assert.equal(stopStream(s), 3);
  assert.ok(s.tracks.every((t) => t.stopped === 1));
});

test("camera: start requests video only; stop stops all tracks", async () => {
  const stream = mockStream(2);
  const media = mockMedia(async () => stream);
  const session = new CameraSession(media);
  const r = await session.start();
  assert.equal(r.ok, true);
  assert.equal(session.active, true);
  assert.deepEqual((media.calls[0] as { audio: boolean }).audio, false);
  assert.equal(session.stop(), true);
  assert.ok(stream.tracks.every((t) => t.stopped === 1));
  assert.equal(session.active, false);
  assert.equal(session.stop(), false);
});

test("hidden tab and pagehide stop the camera; unmount stops it and removes listeners", async () => {
  const doc = new Emitter();
  const win = new Emitter();
  const reasons: string[] = [];
  const s1 = mockStream();
  const session = new CameraSession(mockMedia(async () => s1));
  const cleanup = installCameraStopTriggers(session, doc, win, (r) => reasons.push(r));
  await session.start();
  doc.hidden = false;
  doc.fire("visibilitychange");
  assert.equal(s1.tracks[0].stopped, 0, "visible does nothing");
  doc.hidden = true;
  doc.fire("visibilitychange");
  assert.ok(s1.tracks.every((t) => t.stopped === 1));
  assert.deepEqual(reasons, ["hidden"]);

  const s2 = mockStream();
  const session2 = new CameraSession(mockMedia(async () => s2));
  const cleanup2 = installCameraStopTriggers(session2, doc, win, (r) => reasons.push(r));
  await session2.start();
  win.fire("pagehide");
  assert.ok(s2.tracks.every((t) => t.stopped === 1));

  const s3 = mockStream();
  const session3 = new CameraSession(mockMedia(async () => s3));
  const cleanup3 = installCameraStopTriggers(session3, doc, win);
  await session3.start();
  cleanup3();
  cleanup();
  cleanup2();
  assert.ok(s3.tracks.every((t) => t.stopped === 1), "unmount stops");
  assert.equal(doc.listeners.get("visibilitychange")?.size, 0);
  assert.equal(win.listeners.get("pagehide")?.size, 0);
});

test("a permission result that arrives after stop is stopped right away", async () => {
  let resolve!: (s: unknown) => void;
  const session = new CameraSession(mockMedia(() => new Promise((r) => { resolve = r; })));
  const pending = session.start();
  session.stop();
  const late = mockStream();
  resolve(late);
  const r = await pending;
  assert.equal(r.ok, false);
  assert.ok(late.tracks.every((t) => t.stopped === 1));
  assert.equal(session.active, false);
});

test("denial, missing camera and unsupported browsers are classified without throwing", async () => {
  for (const [name, expected] of [["NotAllowedError", "denied"], ["PermissionDeniedError", "denied"], ["SecurityError", "denied"], ["NotFoundError", "none"], ["NotReadableError", "busy"], ["Weird", "failed"]] as const) {
    const session = new CameraSession(mockMedia(async () => { throw Object.assign(new Error(name), { name }); }));
    const r = await session.start();
    assert.deepEqual(r, { ok: false, error: expected }, name);
  }
  assert.equal(classifyCameraError(undefined), "failed");
  assert.deepEqual(await new CameraSession(null).start(), { ok: false, error: "unsupported" });
  assert.deepEqual(await new CameraSession({}).start(), { ok: false, error: "unsupported" });
  assert.equal(cameraSupported({ getUserMedia: async () => mockStream() as never }, true), true);
  assert.equal(cameraSupported({ getUserMedia: async () => mockStream() as never }, false), false);
  assert.equal(cameraSupported(undefined, true), false);
});
