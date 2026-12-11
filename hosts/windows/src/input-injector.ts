import {
  InputPacketType,
  KeyModifiers,
  type InputPacket,
  type MonitorInfo,
} from "@airextend/protocol";
import koffi from "koffi";
import type { VirtualDesktopBounds } from "./monitors.js";

const INPUT_MOUSE = 0;
const INPUT_KEYBOARD = 1;

const MOUSEEVENTF_MOVE = 0x0001;
const MOUSEEVENTF_LEFTDOWN = 0x0002;
const MOUSEEVENTF_LEFTUP = 0x0004;
const MOUSEEVENTF_RIGHTDOWN = 0x0008;
const MOUSEEVENTF_RIGHTUP = 0x0010;
const MOUSEEVENTF_MIDDLEDOWN = 0x0020;
const MOUSEEVENTF_MIDDLEUP = 0x0040;
const MOUSEEVENTF_WHEEL = 0x0800;
const MOUSEEVENTF_HWHEEL = 0x1000;
const MOUSEEVENTF_VIRTUALDESK = 0x4000;
const MOUSEEVENTF_ABSOLUTE = 0x8000;

const KEYEVENTF_EXTENDEDKEY = 0x0001;
const KEYEVENTF_KEYUP = 0x0002;
const KEYEVENTF_UNICODE = 0x0004;

export interface MappedDesktopPoint {
  pixelX: number;
  pixelY: number;
  absX: number;
  absY: number;
}

export function mapMonitorNormalizedToVirtualDesktop(
  normX: number,
  normY: number,
  monitor: MonitorInfo,
  virtualDesktop: VirtualDesktopBounds
): MappedDesktopPoint {
  const cx = Math.min(1, Math.max(0, normX));
  const cy = Math.min(1, Math.max(0, normY));
  const pixelX = Math.round(monitor.left + cx * Math.max(0, monitor.width - 1));
  const pixelY = Math.round(monitor.top + cy * Math.max(0, monitor.height - 1));

  const absX = Math.round(
    ((pixelX - virtualDesktop.left) * 65535) / Math.max(1, virtualDesktop.width - 1)
  );
  const absY = Math.round(
    ((pixelY - virtualDesktop.top) * 65535) / Math.max(1, virtualDesktop.height - 1)
  );

  return {
    pixelX,
    pixelY,
    absX: Math.min(65535, Math.max(0, absX)),
    absY: Math.min(65535, Math.max(0, absY)),
  };
}

const KEY_CODE_TO_VK: Record<string, { vk: number; ext?: boolean }> = {
  Backspace: { vk: 0x08 },
  Tab: { vk: 0x09 },
  Enter: { vk: 0x0d },
  NumpadEnter: { vk: 0x0d, ext: true },
  ShiftLeft: { vk: 0xa0 },
  ShiftRight: { vk: 0xa1 },
  ControlLeft: { vk: 0xa2 },
  ControlRight: { vk: 0xa3, ext: true },
  AltLeft: { vk: 0xa4 },
  AltRight: { vk: 0xa5, ext: true },
  CapsLock: { vk: 0x14 },
  Escape: { vk: 0x1b },
  Space: { vk: 0x20 },
  PageUp: { vk: 0x21, ext: true },
  PageDown: { vk: 0x22, ext: true },
  End: { vk: 0x23, ext: true },
  Home: { vk: 0x24, ext: true },
  ArrowLeft: { vk: 0x25, ext: true },
  ArrowUp: { vk: 0x26, ext: true },
  ArrowRight: { vk: 0x27, ext: true },
  ArrowDown: { vk: 0x28, ext: true },
  Insert: { vk: 0x2d, ext: true },
  Delete: { vk: 0x2e, ext: true },
  MetaLeft: { vk: 0x5b, ext: true },
  MetaRight: { vk: 0x5c, ext: true },
  Semicolon: { vk: 0xba },
  Equal: { vk: 0xbb },
  Comma: { vk: 0xbc },
  Minus: { vk: 0xbd },
  Period: { vk: 0xbe },
  Slash: { vk: 0xbf },
  Backquote: { vk: 0xc0 },
  BracketLeft: { vk: 0xdb },
  Backslash: { vk: 0xdc },
  BracketRight: { vk: 0xdd },
  Quote: { vk: 0xde },
};

export function domKeyCodeToWin32Vk(code: string): { vk: number; ext: boolean } | null {
  if (/^Key([A-Z])$/.test(code)) {
    return { vk: code.charCodeAt(3), ext: false };
  }
  if (/^Digit([0-9])$/.test(code)) {
    return { vk: code.charCodeAt(5), ext: false };
  }
  const fMatch = /^F([1-9]|1[0-2])$/.exec(code);
  if (fMatch) {
    return { vk: 0x6f + Number(fMatch[1]), ext: false };
  }
  const mapped = KEY_CODE_TO_VK[code];
  if (mapped) {
    return { vk: mapped.vk, ext: Boolean(mapped.ext) };
  }
  return null;
}

// Win32 INPUT struct on x64 is 40 bytes:
// offset 0: uint32 type
// offset 8: union (MOUSEINPUT / KEYBDINPUT)
const INPUT_STRUCT_SIZE = 40;

export class WindowsInputInjector {
  private sendInputFn: ((cInputs: number, pInputs: Uint8Array, cbSize: number) => number) | null = null;
  private activeTouchPointers = new Set<number>();

  constructor(private readonly getVirtualDesktop: () => VirtualDesktopBounds) {
    this.initWin32();
  }

  private initWin32(): void {
    if (process.platform !== "win32") return;
    try {
      const user32 = koffi.load("user32.dll");
      this.sendInputFn = user32.func("uint32_t __stdcall SendInput(uint32_t cInputs, void *pInputs, int cbSize)");
    } catch {
      this.sendInputFn = null;
    }
  }

  public inject(packet: InputPacket, targetMonitor: MonitorInfo): void {
    if (!this.sendInputFn) return;
    const vd = this.getVirtualDesktop();

    switch (packet.type) {
      case InputPacketType.MouseMove: {
        const pt = mapMonitorNormalizedToVirtualDesktop(packet.x, packet.y, targetMonitor, vd);
        this.sendMouse(pt.absX, pt.absY, 0, MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK);
        break;
      }
      case InputPacketType.MouseButton: {
        const pt = mapMonitorNormalizedToVirtualDesktop(packet.x, packet.y, targetMonitor, vd);
        let btnFlag = packet.pressed ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP;
        if (packet.button === 1) {
          btnFlag = packet.pressed ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP;
        } else if (packet.button === 2) {
          btnFlag = packet.pressed ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP;
        }
        this.sendMouse(
          pt.absX,
          pt.absY,
          0,
          MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK | btnFlag
        );
        break;
      }
      case InputPacketType.MouseWheel: {
        if (packet.dy !== 0) {
          this.sendMouse(0, 0, packet.dy, MOUSEEVENTF_WHEEL);
        }
        if (packet.dx !== 0) {
          this.sendMouse(0, 0, packet.dx, MOUSEEVENTF_HWHEEL);
        }
        break;
      }
      case InputPacketType.Touch: {
        const pt = mapMonitorNormalizedToVirtualDesktop(packet.x, packet.y, targetMonitor, vd);
        // Primary touch maps seamlessly to absolute mouse click/drag for universal compatibility across UAC/desktop apps
        if (packet.phase === 0) {
          const isPrimary = this.activeTouchPointers.size === 0;
          this.activeTouchPointers.add(packet.pointerId);
          if (isPrimary) {
            this.sendMouse(
              pt.absX,
              pt.absY,
              0,
              MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK | MOUSEEVENTF_LEFTDOWN
            );
          }
        } else if (packet.phase === 1) {
          this.sendMouse(
            pt.absX,
            pt.absY,
            0,
            MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK
          );
        } else {
          const wasPrimary = this.activeTouchPointers.has(packet.pointerId);
          this.activeTouchPointers.delete(packet.pointerId);
          if (wasPrimary && this.activeTouchPointers.size === 0) {
            this.sendMouse(
              pt.absX,
              pt.absY,
              0,
              MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK | MOUSEEVENTF_LEFTUP
            );
          }
        }
        break;
      }
      case InputPacketType.Key: {
        const mapped = domKeyCodeToWin32Vk(packet.code);
        if (!mapped) return;
        const flags = (mapped.ext ? KEYEVENTF_EXTENDEDKEY : 0) | (packet.pressed ? 0 : KEYEVENTF_KEYUP);
        // Apply missing modifier keys if pressed is true
        if (packet.pressed && (packet.modifiers & KeyModifiers.Shift) !== 0 && mapped.vk !== 0xa0) {
          // Browser sends individual modifier key events in most cases, so only inject main key cleanly
        }
        this.sendKey(mapped.vk, 0, flags);
        break;
      }
      case InputPacketType.Text: {
        for (const ch of packet.text) {
          const codeUnit = ch.charCodeAt(0);
          this.sendKey(0, codeUnit, KEYEVENTF_UNICODE);
          this.sendKey(0, codeUnit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP);
        }
        break;
      }
      case InputPacketType.Ping:
        break;
    }
  }

  private sendMouse(dx: number, dy: number, mouseData: number, flags: number): void {
    if (!this.sendInputFn) return;
    const buf = new Uint8Array(INPUT_STRUCT_SIZE);
    const view = new DataView(buf.buffer);
    view.setUint32(0, INPUT_MOUSE, true);
    view.setInt32(8, dx, true);
    view.setInt32(12, dy, true);
    view.setInt32(16, mouseData, true);
    view.setUint32(20, flags, true);
    this.sendInputFn(1, buf, INPUT_STRUCT_SIZE);
  }

  private sendKey(vk: number, scan: number, flags: number): void {
    if (!this.sendInputFn) return;
    const buf = new Uint8Array(INPUT_STRUCT_SIZE);
    const view = new DataView(buf.buffer);
    view.setUint32(0, INPUT_KEYBOARD, true);
    view.setUint16(8, vk, true);
    view.setUint16(10, scan, true);
    view.setUint32(12, flags, true);
    this.sendInputFn(1, buf, INPUT_STRUCT_SIZE);
  }
}
