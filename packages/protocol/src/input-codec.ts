export const InputPacketType = {
  MouseMove: 0x01,
  MouseButton: 0x02,
  MouseWheel: 0x03,
  Touch: 0x04,
  Key: 0x05,
  Text: 0x06,
  Ping: 0x07,
} as const;

export type MouseButtonCode = 0 | 1 | 2; // 0=left, 1=middle, 2=right
export type TouchPhase = 0 | 1 | 2 | 3; // 0=down, 1=move, 2=up, 3=cancel

export const KeyModifiers = {
  Shift: 1 << 0,
  Ctrl: 1 << 1,
  Alt: 1 << 2,
  Meta: 1 << 3,
} as const;

export type InputPacket =
  | { type: typeof InputPacketType.MouseMove; x: number; y: number }
  | {
      type: typeof InputPacketType.MouseButton;
      button: MouseButtonCode;
      pressed: boolean;
      x: number;
      y: number;
    }
  | { type: typeof InputPacketType.MouseWheel; dx: number; dy: number }
  | {
      type: typeof InputPacketType.Touch;
      phase: TouchPhase;
      pointerId: number;
      x: number;
      y: number;
    }
  | {
      type: typeof InputPacketType.Key;
      pressed: boolean;
      modifiers: number;
      code: string;
    }
  | { type: typeof InputPacketType.Text; text: string }
  | { type: typeof InputPacketType.Ping; seq: number; clientTsMs: number };

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function normToUint16(value: number): number {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  return Math.round(clamped * 65535);
}

export function uint16ToNorm(value: number): number {
  return Math.min(1, Math.max(0, value / 65535));
}

function clampInt16(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-32768, Math.min(32767, Math.round(value)));
}

export function encodeInputPacket(packet: InputPacket): Uint8Array {
  switch (packet.type) {
    case InputPacketType.MouseMove: {
      const buf = new ArrayBuffer(5);
      const view = new DataView(buf);
      view.setUint8(0, packet.type);
      view.setUint16(1, normToUint16(packet.x), false);
      view.setUint16(3, normToUint16(packet.y), false);
      return new Uint8Array(buf);
    }
    case InputPacketType.MouseButton: {
      const buf = new ArrayBuffer(7);
      const view = new DataView(buf);
      view.setUint8(0, packet.type);
      view.setUint8(1, packet.button & 0xff);
      view.setUint8(2, packet.pressed ? 1 : 0);
      view.setUint16(3, normToUint16(packet.x), false);
      view.setUint16(5, normToUint16(packet.y), false);
      return new Uint8Array(buf);
    }
    case InputPacketType.MouseWheel: {
      const buf = new ArrayBuffer(5);
      const view = new DataView(buf);
      view.setUint8(0, packet.type);
      view.setInt16(1, clampInt16(packet.dx), false);
      view.setInt16(3, clampInt16(packet.dy), false);
      return new Uint8Array(buf);
    }
    case InputPacketType.Touch: {
      const buf = new ArrayBuffer(8);
      const view = new DataView(buf);
      view.setUint8(0, packet.type);
      view.setUint8(1, packet.phase & 0xff);
      view.setUint16(2, packet.pointerId & 0xffff, false);
      view.setUint16(4, normToUint16(packet.x), false);
      view.setUint16(6, normToUint16(packet.y), false);
      return new Uint8Array(buf);
    }
    case InputPacketType.Key: {
      const codeBytes = textEncoder.encode(packet.code);
      if (codeBytes.byteLength > 255) {
        throw new RangeError(`Key code exceeds 255 UTF-8 bytes: ${packet.code}`);
      }
      const out = new Uint8Array(4 + codeBytes.byteLength);
      const view = new DataView(out.buffer);
      view.setUint8(0, packet.type);
      view.setUint8(1, packet.pressed ? 1 : 0);
      view.setUint8(2, packet.modifiers & 0xff);
      view.setUint8(3, codeBytes.byteLength);
      out.set(codeBytes, 4);
      return out;
    }
    case InputPacketType.Text: {
      const textBytes = textEncoder.encode(packet.text);
      if (textBytes.byteLength > 65535) {
        throw new RangeError("Text payload exceeds 65535 UTF-8 bytes");
      }
      const out = new Uint8Array(3 + textBytes.byteLength);
      const view = new DataView(out.buffer);
      view.setUint8(0, packet.type);
      view.setUint16(1, textBytes.byteLength, false);
      out.set(textBytes, 3);
      return out;
    }
    case InputPacketType.Ping: {
      const buf = new ArrayBuffer(13);
      const view = new DataView(buf);
      view.setUint8(0, packet.type);
      view.setUint32(1, packet.seq >>> 0, false);
      view.setFloat64(5, packet.clientTsMs, false);
      return new Uint8Array(buf);
    }
  }
}

export function decodeInputPacket(input: ArrayBuffer | Uint8Array): InputPacket | null {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < 1) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = view.getUint8(0);

  switch (type) {
    case InputPacketType.MouseMove: {
      if (bytes.byteLength < 5) return null;
      return {
        type: InputPacketType.MouseMove,
        x: uint16ToNorm(view.getUint16(1, false)),
        y: uint16ToNorm(view.getUint16(3, false)),
      };
    }
    case InputPacketType.MouseButton: {
      if (bytes.byteLength < 7) return null;
      const rawButton = view.getUint8(1);
      const button: MouseButtonCode =
        rawButton === 1 ? 1 : rawButton === 2 ? 2 : 0;
      return {
        type: InputPacketType.MouseButton,
        button,
        pressed: view.getUint8(2) !== 0,
        x: uint16ToNorm(view.getUint16(3, false)),
        y: uint16ToNorm(view.getUint16(5, false)),
      };
    }
    case InputPacketType.MouseWheel: {
      if (bytes.byteLength < 5) return null;
      return {
        type: InputPacketType.MouseWheel,
        dx: view.getInt16(1, false),
        dy: view.getInt16(3, false),
      };
    }
    case InputPacketType.Touch: {
      if (bytes.byteLength < 8) return null;
      const rawPhase = view.getUint8(1);
      const phase: TouchPhase =
        rawPhase === 0 || rawPhase === 1 || rawPhase === 2 || rawPhase === 3
          ? rawPhase
          : 3;
      return {
        type: InputPacketType.Touch,
        phase,
        pointerId: view.getUint16(2, false),
        x: uint16ToNorm(view.getUint16(4, false)),
        y: uint16ToNorm(view.getUint16(6, false)),
      };
    }
    case InputPacketType.Key: {
      if (bytes.byteLength < 4) return null;
      const codeLen = view.getUint8(3);
      if (bytes.byteLength < 4 + codeLen) return null;
      const code = textDecoder.decode(bytes.subarray(4, 4 + codeLen));
      return {
        type: InputPacketType.Key,
        pressed: view.getUint8(1) !== 0,
        modifiers: view.getUint8(2),
        code,
      };
    }
    case InputPacketType.Text: {
      if (bytes.byteLength < 3) return null;
      const len = view.getUint16(1, false);
      if (bytes.byteLength < 3 + len) return null;
      const text = textDecoder.decode(bytes.subarray(3, 3 + len));
      return {
        type: InputPacketType.Text,
        text,
      };
    }
    case InputPacketType.Ping: {
      if (bytes.byteLength < 13) return null;
      return {
        type: InputPacketType.Ping,
        seq: view.getUint32(1, false),
        clientTsMs: view.getFloat64(5, false),
      };
    }
    default:
      return null;
  }
}
