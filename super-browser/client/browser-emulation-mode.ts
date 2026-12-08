/** Local mode defaults and remembered behavior profiles, independent of shared display size. */

import type { BrowserState } from "../shared/browser";
import { DEVICE_PRESETS, type DevicePresetId } from "../shared/device-presets";

export type BrowserEmulationMode = "desktop" | "mobile";
export type EmulationSelection = { presetId: DevicePresetId; preserveDisplay?: boolean };
interface LocalDevice {
  platform: "ios" | "android" | "web";
  userAgent?: string;
  mobile?: boolean;
  maxTouchPoints?: number;
}

/** Browser hints are local presentation facts, not remote browser or authentication data. */
export function readLocalDevice(platform: LocalDevice["platform"]): LocalDevice {
  const browser = globalThis as unknown as {
    navigator?: {
      userAgent?: string;
      maxTouchPoints?: number;
      userAgentData?: { mobile?: boolean };
    };
  };
  const userAgent = browser.navigator?.userAgent;
  const mobile = browser.navigator?.userAgentData?.mobile;
  const maxTouchPoints = browser.navigator?.maxTouchPoints;
  return {
    platform,
    ...(userAgent === undefined ? {} : { userAgent }),
    ...(mobile === undefined ? {} : { mobile }),
    ...(maxTouchPoints === undefined ? {} : { maxTouchPoints }),
  };
}

/** The configured profile defines behavior even when its native dimensions are overridden. */
export function selectionMode(presetId: DevicePresetId | null): BrowserEmulationMode {
  return DEVICE_PRESETS.find((preset) => preset.id === presetId)?.isMobile ? "mobile" : "desktop";
}

/** A profile ID alone must not check a resolution that differs from the actual display. */
export function matchingResolutionPresetId(
  state: Pick<BrowserState, "devicePresetId" | "viewport" | "captureScale"> | null,
): DevicePresetId | null {
  if (!state) return null;
  const preset = DEVICE_PRESETS.find((item) => item.id === state.devicePresetId);
  return preset &&
    preset.viewport.width === state.viewport.width &&
    preset.viewport.height === state.viewport.height &&
    preset.captureScale === state.captureScale
    ? preset.id
    : null;
}

/** Only an explicit desktop<->mobile switch reloads: the page must re-evaluate UA/layout at the
 * new mode. The automatic preserveDisplay default and same-mode switches never discard page state. */
export function selectionFlipsMobile(
  currentPresetId: DevicePresetId | null,
  selection: EmulationSelection,
): boolean {
  return (
    selection.preserveDisplay !== true &&
    selectionMode(currentPresetId) !== selectionMode(selection.presetId)
  );
}

/** Remembered behavior profile per mode for this mounted host/workspace; explicit choices survive releasing the lock. */
export function createEmulationChoices(device: LocalDevice) {
  const mobilePreset: DevicePresetId =
    device.platform === "ios" ||
    /iPhone|iPad|iPod/i.test(device.userAgent ?? "") ||
    (/Macintosh/i.test(device.userAgent ?? "") && (device.maxTouchPoints ?? 0) > 1)
      ? "iphone-15-pro"
      : "pixel-7-sharp";
  const profiles: Record<BrowserEmulationMode, DevicePresetId> = {
    desktop: "desktop-chrome",
    mobile: mobilePreset,
  };
  return {
    remember(presetId: DevicePresetId | null) {
      if (presetId) profiles[selectionMode(presetId)] = presetId;
    },
    /** Explicit toggle is a device switch: native viewport and capture density, not just UA/touch flags at the current desktop size. */
    toggle(currentMode: BrowserEmulationMode): EmulationSelection {
      return {
        presetId: profiles[currentMode === "mobile" ? "desktop" : "mobile"],
      };
    },
  };
}
