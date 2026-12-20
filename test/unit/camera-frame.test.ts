import { describe, expect, it, vi } from "vitest";
import { frameRect, requestNativeFrame } from "../../src/client/camera-frame";

describe("camera framing", () => {
  it("uses native wide capture and restores the original zoom and constraints on return", async () => {
    const initial = { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" };
    const applyConstraints = vi.fn();
    const camera = {
      applyConstraints,
      getConstraints: () => initial,
      getCapabilities: () => ({ zoom: { min: 0.5, max: 4 } }),
      getSettings: vi.fn().mockReturnValueOnce({ width: 720, height: 1280, zoom: 1 })
        .mockReturnValue({ width: 1920, height: 1080 }),
    } as unknown as MediaStreamTrack;
    expect(await requestNativeFrame(camera, true)).toBe(true);
    expect(applyConstraints).toHaveBeenCalledWith(expect.objectContaining({
      resizeMode: { exact: "none" },
      aspectRatio: { ideal: 16 / 9 },
      zoom: { ideal: 0.5 },
    }));
    expect(await requestNativeFrame(camera, false)).toBe(true);
    expect(applyConstraints).toHaveBeenLastCalledWith({ ...initial, zoom: { ideal: 1 } });
  });

  it("uses the displayed orientation when the camera reports sensor dimensions and tries a wider source", async () => {
    const applyConstraints = vi.fn();
    const camera = {
      applyConstraints,
      getConstraints: () => ({ facingMode: "user" }),
      getSettings: () => ({ width: 1280, height: 720 }),
    } as unknown as MediaStreamTrack;
    const upright = { videoWidth: 720, videoHeight: 1280 };
    expect(await requestNativeFrame(camera, true, upright)).toBe(false);
    expect(applyConstraints).toHaveBeenLastCalledWith(expect.objectContaining({ aspectRatio: { ideal: 4 / 3 } }));
    expect(await requestNativeFrame(camera, false)).toBe(true);
    expect(applyConstraints).toHaveBeenLastCalledWith({ facingMode: "user" });
  });

  it("returns directly to an unchanged portrait track when both capture requests fail", async () => {
    const applyConstraints = vi.fn().mockRejectedValue(new Error("unsupported"));
    const camera = {
      applyConstraints,
      getConstraints: () => ({}),
      getSettings: () => ({ width: 720, height: 1280 }),
    } as unknown as MediaStreamTrack;
    expect(await requestNativeFrame(camera, true)).toBe(false);
    expect(await requestNativeFrame(camera, false)).toBe(true);
    expect(applyConstraints).toHaveBeenCalledTimes(2);
  });

  it("fills landscape with the full sensor width, without side bars or stretching", () => {
    for (const [w, h] of [[720, 1280], [1080, 1440], [1280, 960]]) {
      const rect = frameRect(w, h, 1280, 720);
      expect(rect.x).toBeCloseTo(0);
      expect(rect.width).toBeCloseTo(1280);
      expect(rect.width / rect.height).toBeCloseTo(w / h);
      expect(rect.y + rect.height / 2).toBeCloseTo(360);
    }
    expect(frameRect(1280, 720, 720, 1280)).toMatchObject({ y: 0, height: 1280 });
  });
});
