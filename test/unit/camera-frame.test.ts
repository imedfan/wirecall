import { describe, expect, it, vi } from "vitest";
import { frameRect, requestNativeFrame } from "../../src/client/camera-frame";

describe("camera framing", () => {
  it("requests unscaled wide capture at the lowest available zoom and verifies the resulting dimensions", async () => {
    const applyConstraints = vi.fn();
    const camera = {
      applyConstraints,
      getCapabilities: () => ({ zoom: { min: 0.5, max: 4 } }),
      getSettings: () => ({ width: 1920, height: 1080 }),
    } as unknown as MediaStreamTrack;
    expect(await requestNativeFrame(camera, true)).toBe(true);
    expect(applyConstraints).toHaveBeenCalledWith(expect.objectContaining({
      width: { ideal: 1280, max: 1920 },
      height: { ideal: 720, max: 1920 },
      resizeMode: { exact: "none" },
      aspectRatio: { ideal: 16 / 9 },
      zoom: { ideal: 0.5 },
    }));
    expect(await requestNativeFrame(camera, false)).toBe(false);
  });

  it("handles both rejected and silently ignored landscape requests without enlarging a strip of portrait video", async () => {
    const camera = {
      applyConstraints: vi.fn().mockRejectedValueOnce(new Error("unsupported")).mockResolvedValueOnce(undefined),
      getSettings: () => ({ width: 720, height: 1280 }),
    } as unknown as MediaStreamTrack;
    expect(await requestNativeFrame(camera, true)).toBe(false);
    expect(await requestNativeFrame(camera, true)).toBe(false);
    expect(frameRect(720, 1280, 1280, 720)).toEqual({ x: 437.5, y: 0, width: 405, height: 720 });
  });

  it("keeps a centred crop for portrait output and the full width of a 4:3 camera for landscape", () => {
    expect(frameRect(1280, 720, 720, 1280)).toMatchObject({ y: 0, height: 1280 });
    expect(frameRect(1280, 960, 1280, 720)).toEqual({ x: 0, y: -120, width: 1280, height: 960 });
  });
});
