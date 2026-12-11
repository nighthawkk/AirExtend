import { execFileSync } from "node:child_process";
import type { MonitorInfo } from "@airextend/protocol";
import koffi from "koffi";

export interface VirtualDesktopBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

const SM_XVIRTUALSCREEN = 76;
const SM_YVIRTUALSCREEN = 77;
const SM_CXVIRTUALSCREEN = 78;
const SM_CYVIRTUALSCREEN = 79;

const DISPLAY_DEVICE_ATTACHED_TO_DESKTOP = 0x00000001;
const DISPLAY_DEVICE_PRIMARY_DEVICE = 0x00000004;
const ENUM_CURRENT_SETTINGS = -1;

let user32Lib: koffi.IKoffiLib | null = null;
let dpiAwareInitialized = false;
let getSystemMetricsFn: ((nIndex: number) => number) | null = null;
let enumDisplayDevicesWFn:
  | ((lpDevice: string | null, iDevNum: number, lpDisplayDevice: Uint8Array, dwFlags: number) => number)
  | null = null;
let enumDisplaySettingsExWFn:
  | ((lpszDeviceName: string, iModeNum: number, lpDevMode: Uint8Array, dwFlags: number) => number)
  | null = null;

function ensureUser32(): boolean {
  if (user32Lib) return true;
  if (process.platform !== "win32") return false;
  try {
    user32Lib = koffi.load("user32.dll");
    if (!dpiAwareInitialized) {
      dpiAwareInitialized = true;
      try {
        const setDpiAwarenessContext = user32Lib.func(
          "int __stdcall SetProcessDpiAwarenessContext(intptr_t value)"
        );
        // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
        setDpiAwarenessContext(-4);
      } catch {
        try {
          const setProcessDPIAware = user32Lib.func("int __stdcall SetProcessDPIAware()");
          setProcessDPIAware();
        } catch {
          // Ignore if already set
        }
      }
    }
    getSystemMetricsFn = user32Lib.func("int __stdcall GetSystemMetrics(int nIndex)");
    enumDisplayDevicesWFn = user32Lib.func(
      "int __stdcall EnumDisplayDevicesW(const char16_t *lpDevice, uint32_t iDevNum, void *lpDisplayDevice, uint32_t dwFlags)"
    );
    enumDisplaySettingsExWFn = user32Lib.func(
      "int __stdcall EnumDisplaySettingsExW(const char16_t *lpszDeviceName, int32_t iModeNum, void *lpDevMode, uint32_t dwFlags)"
    );
    return true;
  } catch {
    return false;
  }
}

function readUtf16Z(buf: Uint8Array, byteOffset: number, maxChars: number): string {
  const slice = buf.subarray(byteOffset, byteOffset + maxChars * 2);
  const str = Buffer.from(slice).toString("utf16le");
  const nul = str.indexOf("\0");
  return nul === -1 ? str : str.slice(0, nul);
}

export function isLikelyVirtualMonitorName(name: string): boolean {
  return /virtual|idd|sudovda|parsec|meta|spacedesk|hdmi dummy/i.test(name);
}

export function getVirtualDesktopBounds(): VirtualDesktopBounds {
  if (ensureUser32() && getSystemMetricsFn) {
    const left = getSystemMetricsFn(SM_XVIRTUALSCREEN);
    const top = getSystemMetricsFn(SM_YVIRTUALSCREEN);
    const width = getSystemMetricsFn(SM_CXVIRTUALSCREEN);
    const height = getSystemMetricsFn(SM_CYVIRTUALSCREEN);
    if (width > 0 && height > 0) {
      return { left, top, width, height };
    }
  }

  const monitors = enumerateMonitors();
  if (monitors.length === 0) {
    return { left: 0, top: 0, width: 1920, height: 1080 };
  }
  const minLeft = Math.min(...monitors.map((m) => m.left));
  const minTop = Math.min(...monitors.map((m) => m.top));
  const maxRight = Math.max(...monitors.map((m) => m.left + m.width));
  const maxBottom = Math.max(...monitors.map((m) => m.top + m.height));
  return {
    left: minLeft,
    top: minTop,
    width: Math.max(1, maxRight - minLeft),
    height: Math.max(1, maxBottom - minTop),
  };
}

export function enumerateMonitors(): MonitorInfo[] {
  if (ensureUser32() && enumDisplayDevicesWFn && enumDisplaySettingsExWFn) {
    const monitors: MonitorInfo[] = [];
    // DISPLAY_DEVICEW size = 840 bytes (4 + 64 + 256 + 4 + 256 + 256)
    const devBuf = new Uint8Array(840);
    const devView = new DataView(devBuf.buffer);

    for (let idx = 0; idx < 32; idx++) {
      devBuf.fill(0);
      devView.setUint32(0, devBuf.byteLength, true);
      const ok = enumDisplayDevicesWFn(null, idx, devBuf, 0);
      if (!ok) break;

      const stateFlags = devView.getUint32(4 + 64 + 256, true);
      if ((stateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP) === 0) {
        continue;
      }

      const deviceName = readUtf16Z(devBuf, 4, 32);
      const adapterString = readUtf16Z(devBuf, 4 + 64, 128);
      const primary = (stateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE) !== 0;

      // Query attached monitor friendly name
      const monBuf = new Uint8Array(840);
      const monView = new DataView(monBuf.buffer);
      monView.setUint32(0, monBuf.byteLength, true);
      let monitorFriendly = adapterString;
      if (enumDisplayDevicesWFn(deviceName, 0, monBuf, 0)) {
        const monStr = readUtf16Z(monBuf, 4 + 64, 128);
        if (monStr) monitorFriendly = monStr;
      }

      // DEVMODEW: dmSize at offset 68 (uint16), dmPosition at 76 (int32 x, int32 y), dmPelsWidth at 172, dmPelsHeight at 176
      const dmBuf = new Uint8Array(220);
      const dmView = new DataView(dmBuf.buffer);
      dmView.setUint16(68, dmBuf.byteLength, true);
      const gotMode = enumDisplaySettingsExWFn(deviceName, ENUM_CURRENT_SETTINGS, dmBuf, 0);
      if (!gotMode) continue;

      const left = dmView.getInt32(76, true);
      const top = dmView.getInt32(80, true);
      const width = dmView.getUint32(172, true);
      const height = dmView.getUint32(176, true);
      if (width <= 0 || height <= 0) continue;

      const shortId = deviceName.replace(/^\\\\\.\\/, "");
      const virtual = isLikelyVirtualMonitorName(adapterString) || isLikelyVirtualMonitorName(monitorFriendly);
      monitors.push({
        id: shortId || `DISPLAY${monitors.length + 1}`,
        index: monitors.length,
        name: `${monitorFriendly || shortId}`,
        primary,
        virtual,
        left,
        top,
        width,
        height,
      });
    }

    if (monitors.length > 0) {
      return monitors;
    }
  }

  return enumerateMonitorsViaPowerShell();
}

function enumerateMonitorsViaPowerShell(): MonitorInfo[] {
  if (process.platform !== "win32") {
    return [
      {
        id: "DISPLAY1",
        index: 0,
        name: "Default Display",
        primary: true,
        virtual: false,
        left: 0,
        top: 0,
        width: 1920,
        height: 1080,
      },
    ];
  }
  try {
    const script =
      "Add-Type -AssemblyName System.Windows.Forms; " +
      "[System.Windows.Forms.Screen]::AllScreens | ForEach-Object { " +
      "[PSCustomObject]@{ DeviceName=$_.DeviceName; Primary=$_.Primary; Left=$_.Bounds.X; Top=$_.Bounds.Y; Width=$_.Bounds.Width; Height=$_.Bounds.Height } " +
      "} | ConvertTo-Json -Compress";
    const raw = execFileSync("powershell.exe", ["-NoProfile", "-Command", script], {
      encoding: "utf8",
      timeout: 5000,
    }).trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.map((item: Record<string, unknown>, index: number) => {
      const dev = String(item.DeviceName ?? `DISPLAY${index + 1}`);
      const shortId = dev.replace(/^\\\\\.\\/, "");
      return {
        id: shortId,
        index,
        name: shortId,
        primary: Boolean(item.Primary),
        virtual: false,
        left: Number(item.Left ?? 0),
        top: Number(item.Top ?? 0),
        width: Number(item.Width ?? 1920),
        height: Number(item.Height ?? 1080),
      };
    });
  } catch {
    return [];
  }
}
