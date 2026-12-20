import { resetCaptureSize } from "./media-intent";

type CameraConstraints = MediaTrackConstraints & { resizeMode?: ConstrainDOMString; zoom?: ConstrainDouble };

interface OriginalFrame {
  landscape: boolean;
  constraints: CameraConstraints;
  changed: boolean;
}

const originals = new WeakMap<MediaStreamTrack, OriginalFrame>();

async function applyCapture(camera: MediaStreamTrack, constraints: CameraConstraints): Promise<void> {
  try {
    await camera.applyConstraints(constraints);
  } catch (error) {
    if (!constraints.zoom) throw error;
    const withoutZoom = { ...constraints };
    delete withoutZoom.zoom;
    await camera.applyConstraints(withoutZoom);
  }
  resetCaptureSize(camera);
}

/** Return true when the camera track itself should be sent, false when it needs framing. */
export async function requestNativeFrame(
  camera: MediaStreamTrack,
  landscape: boolean,
  preview?: Pick<HTMLVideoElement, "videoWidth" | "videoHeight">,
): Promise<boolean> {
  const settings = camera.getSettings();
  const width = preview?.videoWidth || settings.width;
  const height = preview?.videoHeight || settings.height;
  const original = originals.get(camera);
  if (original?.landscape === landscape) {
    // The constraints that produced the first picture may name the sensor dimensions
    // in the opposite order to the upright video. Asking for 720x1280 can crop it again.
    if (original.changed) await applyCapture(camera, original.constraints);
    originals.delete(camera);
    return true;
  }
  if (!original && width && height && (width >= height) === landscape) return true;

  const constraints: CameraConstraints = { ...camera.getConstraints() };
  if (settings.zoom !== undefined) constraints.zoom = { ideal: settings.zoom };
  const saved = original ?? { landscape: !landscape, constraints, changed: false };
  originals.set(camera, saved);

  const ratio = landscape ? 16 / 9 : 9 / 16;
  const target: CameraConstraints = {
    width: { ideal: landscape ? 1280 : 720, max: 1920 },
    height: { ideal: landscape ? 720 : 1280, max: 1920 },
    aspectRatio: { ideal: ratio },
    resizeMode: { exact: "none" },
    frameRate: { ideal: 30, max: 30 },
  };
  const capabilities = camera.getCapabilities?.() as (MediaTrackCapabilities & { zoom?: DoubleRange }) | undefined;
  const min = capabilities?.zoom?.min;
  if (landscape && min !== undefined) target.zoom = { ideal: min };

  try {
    await applyCapture(camera, target);
    saved.changed = true;
    const result = camera.getSettings();
    // The sensor can report landscape dimensions even while the decoded picture is upright.
    const decodedRatio = preview?.videoWidth && preview.videoHeight ? preview.videoWidth / preview.videoHeight : undefined;
    if (result.width && result.height && Math.abs(result.width / result.height - ratio) < 0.005 &&
        (decodedRatio === undefined || Math.abs(decodedRatio - ratio) < 0.005)) return true;
  } catch {
    // A fixed-orientation camera may reject the requested ratio.
  }
  if (landscape) {
    // A 4:3 capture mode can expose more of the sensor horizontally on an upright phone.
    try {
      await applyCapture(camera, {
        ...target,
        width: { ideal: 1440, max: 1920 },
        height: { ideal: 1080, max: 1920 },
        aspectRatio: { ideal: 4 / 3 },
      });
      saved.changed = true;
    } catch {
      // Keep the available capture and use its full width.
    }
  }
  return false;
}

export function frameRect(w: number, h: number, width: number, height: number) {
  const scale = Math.max(width / w, height / h);
  return { x: (width - w * scale) / 2, y: (height - h * scale) / 2, width: w * scale, height: h * scale };
}

/** Software fallback shared by the preview and all outgoing connections. */
export class CameraFrame {
  private readonly source = document.createElement("video");
  private readonly canvas = document.createElement("canvas");
  private readonly context = this.canvas.getContext("2d", { alpha: false })!;
  private callback = 0;
  readonly track: MediaStreamTrack;

  constructor(landscape: boolean) {
    this.source.muted = true;
    this.source.playsInline = true;
    this.canvas.width = landscape ? 1280 : 720;
    this.canvas.height = landscape ? 720 : 1280;
    this.track = this.canvas.captureStream(30).getVideoTracks()[0];
  }

  async connect(camera: MediaStreamTrack): Promise<void> {
    this.stopDrawing();
    this.source.srcObject = new MediaStream([camera]);
    await this.source.play();
    this.draw();
  }

  private readonly draw = (): void => {
    const { videoWidth: w, videoHeight: h } = this.source;
    const { width, height } = this.canvas;
    if (w && h) {
      const rect = frameRect(w, h, width, height);
      this.context.drawImage(this.source, rect.x, rect.y, rect.width, rect.height);
    }
    this.callback = this.source.requestVideoFrameCallback(this.draw);
  };

  private stopDrawing(): void {
    this.source.cancelVideoFrameCallback(this.callback);
    this.source.srcObject = null;
  }

  close(): void {
    this.stopDrawing();
    this.track.stop();
  }
}
