/** A single centre crop shared by the preview and all outgoing connections. */
export class CameraFrame {
  private readonly source = document.createElement("video");
  private readonly canvas = document.createElement("canvas");
  private readonly context = this.canvas.getContext("2d", { alpha: false })!;
  private callback = 0;
  readonly track: MediaStreamTrack;

  constructor(landscape: boolean) {
    this.source.muted = true;
    this.source.playsInline = true;
    this.resize(landscape);
    this.track = this.canvas.captureStream(30).getVideoTracks()[0];
  }

  resize(landscape: boolean): void {
    this.canvas.width = landscape ? 1280 : 720;
    this.canvas.height = landscape ? 720 : 1280;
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
      const scale = Math.max(width / w, height / h);
      const sw = width / scale;
      const sh = height / scale;
      this.context.drawImage(this.source, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, width, height);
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
