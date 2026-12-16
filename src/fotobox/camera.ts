// Webcam handling. The camera is only requested on an explicit click. stop() ends every track.

export type TrackLike = { stop: () => void; kind?: string };
export type StreamLike = { getTracks: () => TrackLike[] };

export type CameraError = "denied" | "none" | "unsupported" | "busy" | "failed";

export function classifyCameraError(err: unknown): CameraError {
  const name = err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") return "none";
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") return "busy";
  return "failed";
}

export function stopStream(stream: StreamLike | null | undefined): number {
  if (!stream) return 0;
  let n = 0;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
      n += 1;
    } catch {
      // A track that is already gone needs nothing.
    }
  }
  return n;
}

export type MediaLike = { getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream> } | null | undefined;

export function cameraSupported(media: MediaLike, secure: boolean): boolean {
  return !!media && typeof media.getUserMedia === "function" && secure;
}

/**
 * Holds the active stream. A request that finishes after stop() (for example the
 * user hides the tab while the permission prompt is open) is stopped right away.
 */
export class CameraSession {
  stream: MediaStream | null = null;
  private token = 0;
  private media: MediaLike;

  constructor(media: MediaLike) {
    this.media = media;
  }

  get active(): boolean {
    return this.stream !== null;
  }

  async start(): Promise<{ ok: true; stream: MediaStream } | { ok: false; error: CameraError; cancelled?: boolean }> {
    this.stop();
    const mine = ++this.token;
    if (!this.media || typeof this.media.getUserMedia !== "function") return { ok: false, error: "unsupported" };
    try {
      const stream = await this.media.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (mine !== this.token) {
        stopStream(stream);
        return { ok: false, error: "failed", cancelled: true };
      }
      this.stream = stream;
      return { ok: true, stream };
    } catch (err) {
      if (mine !== this.token) return { ok: false, error: "failed", cancelled: true };
      return { ok: false, error: classifyCameraError(err) };
    }
  }

  stop(): boolean {
    this.token += 1;
    const had = this.stream !== null;
    stopStream(this.stream);
    this.stream = null;
    return had;
  }
}

type DocLike = { hidden: boolean; addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void };
type WinLike = { addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void };

/** Stops the camera when the tab is hidden or the page is left. Returns the cleanup (call on unmount, it stops too). */
export function installCameraStopTriggers(session: CameraSession, doc: DocLike, win: WinLike, onStop?: (reason: "hidden" | "pagehide") => void): () => void {
  const onVis = () => {
    if (doc.hidden && session.stop()) onStop?.("hidden");
  };
  const onHide = () => {
    if (session.stop()) onStop?.("pagehide");
  };
  doc.addEventListener("visibilitychange", onVis);
  win.addEventListener("pagehide", onHide);
  return () => {
    doc.removeEventListener("visibilitychange", onVis);
    win.removeEventListener("pagehide", onHide);
    session.stop();
  };
}
