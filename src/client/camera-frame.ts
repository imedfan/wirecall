import { resetCaptureSize } from "./media-intent";

type CameraConstraints = MediaTrackConstraints & { resizeMode?: ConstrainDOMString; zoom?: ConstrainDouble };

/** Prefer the camera's own capture mode. Some browsers accept constraints and keep delivering portrait video. */
export async function requestNativeFrame(camera: MediaStreamTrack, landscape: boolean): Promise<boolean> {
  const ratio = landscape ? 16 / 9 : 9 / 16;
  const constraints: CameraConstraints = {
    width: { ideal: landscape ? 1280 : 720, max: 1920 },
    height: { ideal: landscape ? 720 : 1280, max: 1920 },
    aspectRatio: { ideal: ratio },
    resizeMode: { exact: "none" },
    frameRate: { ideal: 30, max: 30 },
  };
  try {
    const capabilities = camera.getCapabilities?.() as (MediaTrackCapabilities & { zoom?: DoubleRange }) | undefined;
    const min = capabilities?.zoom?.min;
    if (landscape && min !== undefined) constraints.zoom = { ideal: min };
    try {
      await camera.applyConstraints(constraints);
    } catch (error) {
      // Zoom control can require additional permission. Still request a native mode without it.
      if (!constraints.zoom) throw error;
      delete constraints.zoom;
      await camera.applyConstraints(constraints);
    }
    resetCaptureSize(camera);
  } catch {
    // An unsupported mode leaves the existing camera available for software framing.
  }
  const { width, height } = camera.getSettings();
  return !!width && !!height && Math.abs(width / height - ratio) < 0.005;
}

export function frameRect(w: number, h: number, width: number, height: number) {
  // A portrait sensor cannot reveal more at the sides. Keep the whole picture instead
  // of enlarging a narrow strip through the middle of the face.
  const scale = width > height && h > w ? Math.min(width / w, height / h) : Math.max(width / w, height / h);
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
      if (rect.x > 0) this.context.clearRect(0, 0, width, height);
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
