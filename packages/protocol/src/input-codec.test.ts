import test from "node:test";
import assert from "node:assert/strict";
import {
  InputPacketType,
  KeyModifiers,
  decodeInputPacket,
  encodeInputPacket,
  normToUint16,
  parseSignalingMessage,
  uint16ToNorm,
} from "./index.js";

test("normToUint16 and uint16ToNorm clamp boundaries accurately", () => {
  assert.equal(normToUint16(-0.5), 0);
  assert.equal(normToUint16(0), 0);
  assert.equal(normToUint16(1), 65535);
  assert.equal(normToUint16(1.8), 65535);
  assert.ok(Math.abs(uint16ToNorm(normToUint16(0.5)) - 0.5) < 0.0001);
});

test("MouseMove round-trip", () => {
  const bytes = encodeInputPacket({
    type: InputPacketType.MouseMove,
    x: 0.25,
    y: 0.75,
  });
  assert.equal(bytes.byteLength, 5);
  const decoded = decodeInputPacket(bytes);
  assert.equal(decoded?.type, InputPacketType.MouseMove);
  if (decoded?.type === InputPacketType.MouseMove) {
    assert.ok(Math.abs(decoded.x - 0.25) < 0.0001);
    assert.ok(Math.abs(decoded.y - 0.75) < 0.0001);
  }
});

test("MouseButton round-trip", () => {
  const bytes = encodeInputPacket({
    type: InputPacketType.MouseButton,
    button: 2,
    pressed: true,
    x: 0.1,
    y: 0.9,
  });
  assert.equal(bytes.byteLength, 7);
  const decoded = decodeInputPacket(bytes);
  assert.deepEqual(decoded?.type, InputPacketType.MouseButton);
  if (decoded?.type === InputPacketType.MouseButton) {
    assert.equal(decoded.button, 2);
    assert.equal(decoded.pressed, true);
    assert.ok(Math.abs(decoded.x - 0.1) < 0.0001);
    assert.ok(Math.abs(decoded.y - 0.9) < 0.0001);
  }
});

test("MouseWheel signed int16 round-trip", () => {
  const bytes = encodeInputPacket({
    type: InputPacketType.MouseWheel,
    dx: -120,
    dy: 240,
  });
  const decoded = decodeInputPacket(bytes);
  assert.deepEqual(decoded, {
    type: InputPacketType.MouseWheel,
    dx: -120,
    dy: 240,
  });
});

test("Touch event round-trip", () => {
  const bytes = encodeInputPacket({
    type: InputPacketType.Touch,
    phase: 1,
    pointerId: 42,
    x: 0.6,
    y: 0.4,
  });
  assert.equal(bytes.byteLength, 8);
  const decoded = decodeInputPacket(bytes);
  assert.equal(decoded?.type, InputPacketType.Touch);
  if (decoded?.type === InputPacketType.Touch) {
    assert.equal(decoded.phase, 1);
    assert.equal(decoded.pointerId, 42);
    assert.ok(Math.abs(decoded.x - 0.6) < 0.0001);
    assert.ok(Math.abs(decoded.y - 0.4) < 0.0001);
  }
});

test("Key event and Unicode Text round-trip", () => {
  const keyBytes = encodeInputPacket({
    type: InputPacketType.Key,
    pressed: true,
    modifiers: KeyModifiers.Ctrl | KeyModifiers.Shift,
    code: "KeyK",
  });
  const keyDecoded = decodeInputPacket(keyBytes);
  assert.deepEqual(keyDecoded, {
    type: InputPacketType.Key,
    pressed: true,
    modifiers: KeyModifiers.Ctrl | KeyModifiers.Shift,
    code: "KeyK",
  });

  const textBytes = encodeInputPacket({
    type: InputPacketType.Text,
    text: "Hello AirExtend 🚀",
  });
  const textDecoded = decodeInputPacket(textBytes);
  assert.deepEqual(textDecoded, {
    type: InputPacketType.Text,
    text: "Hello AirExtend 🚀",
  });
});

test("Ping round-trip and malformed packet rejection", () => {
  const pingBytes = encodeInputPacket({
    type: InputPacketType.Ping,
    seq: 99,
    clientTsMs: 1700000000123.5,
  });
  const pingDecoded = decodeInputPacket(pingBytes);
  assert.deepEqual(pingDecoded, {
    type: InputPacketType.Ping,
    seq: 99,
    clientTsMs: 1700000000123.5,
  });

  assert.equal(decodeInputPacket(new Uint8Array([])), null);
  assert.equal(decodeInputPacket(new Uint8Array([0xff, 1, 2])), null);
  assert.equal(decodeInputPacket(new Uint8Array([InputPacketType.Touch, 0, 1])), null);
  assert.equal(parseSignalingMessage("{not-json"), null);
  assert.equal(parseSignalingMessage('{"type":"ping"}')?.type, "ping");
});
