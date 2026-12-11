import test from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { RTCPeerConnection, RTCRtpCodecParameters } from "werift";
import { createAirExtendServer } from "./index.js";
import { domKeyCodeToWin32Vk, mapMonitorNormalizedToVirtualDesktop } from "./input-injector.js";
import { enumerateMonitors, getVirtualDesktopBounds } from "./monitors.js";
import { preferSafariBaselineH264Offer } from "./webrtc-session.js";

test("enumerateMonitors detects at least one monitor on Windows", () => {
  const monitors = enumerateMonitors();
  assert.ok(monitors.length >= 1, "Expected at least one monitor");
  assert.ok(monitors[0].width > 0 && monitors[0].height > 0);
  const vd = getVirtualDesktopBounds();
  assert.ok(vd.width >= monitors[0].width);
  assert.ok(vd.height >= monitors[0].height);
});

test("mapMonitorNormalizedToVirtualDesktop handles negative secondary monitor offsets", () => {
  const virtualDesktop = { left: -1920, top: 0, width: 3840, height: 1080 };
  const leftSecondary = {
    id: "DISPLAY2",
    index: 1,
    name: "iPad Virtual",
    primary: false,
    virtual: true,
    left: -1920,
    top: 0,
    width: 1920,
    height: 1080,
  };

  const topLeft = mapMonitorNormalizedToVirtualDesktop(0, 0, leftSecondary, virtualDesktop);
  assert.equal(topLeft.pixelX, -1920);
  assert.equal(topLeft.pixelY, 0);
  assert.equal(topLeft.absX, 0);
  assert.equal(topLeft.absY, 0);

  const bottomRight = mapMonitorNormalizedToVirtualDesktop(1, 1, leftSecondary, virtualDesktop);
  assert.equal(bottomRight.pixelX, -1);
  assert.equal(bottomRight.pixelY, 1079);
  assert.ok(bottomRight.absX > 32700 && bottomRight.absX < 32800);
  assert.equal(bottomRight.absY, 65535);
});

test("domKeyCodeToWin32Vk maps standard keys", () => {
  assert.deepEqual(domKeyCodeToWin32Vk("KeyA"), { vk: 65, ext: false });
  assert.deepEqual(domKeyCodeToWin32Vk("Digit5"), { vk: 53, ext: false });
  assert.deepEqual(domKeyCodeToWin32Vk("Enter"), { vk: 0x0d, ext: false });
  assert.deepEqual(domKeyCodeToWin32Vk("ArrowRight"), { vk: 0x27, ext: true });
});

test("HTTP endpoints and live WebRTC SDP offer/answer negotiation succeed", async () => {
  const app = createAirExtendServer({ port: 0, startMediaPipeline: false });
  const port = await app.start();

  try {
    const statusRes = await fetch(`http://127.0.0.1:${port}/api/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { platform: string; monitors: unknown[] };
    assert.equal(statusJson.platform, "windows");
    assert.ok(statusJson.monitors.length >= 1);

    const monitorsRes = await fetch(`http://127.0.0.1:${port}/api/monitors`);
    assert.equal(monitorsRes.status, 200);

    const hostRes = await fetch(`http://127.0.0.1:${port}/host`);
    assert.equal(hostRes.status, 200);
    const hostHtml = await hostRes.text();
    assert.match(hostHtml, /AirExtend Host/);

    const unknownActionRes = await fetch(`http://127.0.0.1:${port}/api/action/unknown`, {
      method: "POST",
    });
    assert.equal(unknownActionRes.status, 404);

    const pwaRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(pwaRes.status, 200);
    const pwaHtml = await pwaRes.text();
    assert.match(pwaHtml, /AirExtend/);

    // Test WebSocket signaling + real werift SDP offer/answer handshake
    const clientPc = new RTCPeerConnection({
      codecs: {
        video: [
          new RTCRtpCodecParameters({
            mimeType: "video/H264",
            clockRate: 90000,
            payloadType: 96,
            parameters: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f",
          }),
        ],
        audio: [
          new RTCRtpCodecParameters({
            mimeType: "audio/opus",
            clockRate: 48000,
            channels: 2,
            payloadType: 111,
          }),
        ],
      },
    });
    clientPc.addTransceiver("video", { direction: "recvonly" });
    clientPc.addTransceiver("audio", { direction: "recvonly" });
    clientPc.createDataChannel("input", { ordered: true });
    const offer = await clientPc.createOffer();
    await clientPc.setLocalDescription(offer);

    const answerSdp = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("Timed out waiting for WebRTC answer"));
      }, 6000);

      ws.on("open", () => {
        ws.send(
          JSON.stringify({
            type: "hello",
            clientName: "Test iPad",
            screenWidth: 2360,
            screenHeight: 1640,
            devicePixelRatio: 2,
            maxFps: 60,
            supportsAudio: true,
          })
        );
      });

      ws.on("message", (raw) => {
        const msg = JSON.parse(raw.toString("utf8")) as {
          type: string;
          activeMonitorId?: string;
          sdp?: string;
        };
        if (msg.type === "welcome") {
          ws.send(
            JSON.stringify({
              type: "start-stream",
              monitorId: msg.activeMonitorId ?? "DISPLAY1",
              fps: 60,
              bitrateKbps: 8000,
              audioEnabled: true,
              encoder: "x264",
              offer: { type: "offer", sdp: offer.sdp },
            })
          );
        } else if (msg.type === "answer" && msg.sdp) {
          clearTimeout(timer);
          ws.close();
          resolve(msg.sdp);
        }
      });

      ws.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    await clientPc.setRemoteDescription({ type: "answer", sdp: answerSdp });
    assert.match(answerSdp, /H264\/90000/);
    assert.match(answerSdp, /packetization-mode=1/);
    assert.match(answerSdp, /opus\/48000/i);
    assert.match(answerSdp, /webrtc-datachannel/);
    await clientPc.close();
  } finally {
    await app.stop();
  }
});

test("preferSafariBaselineH264Offer prioritizes highest-level packetization-mode=1 for Safari 1080p60", async () => {
  const safariOffer = [
    "v=0",
    "o=- 1 2 IN IP4 127.0.0.1",
    "s=-",
    "t=0 0",
    "a=group:BUNDLE 0 1 2",
    "m=video 9 UDP/TLS/RTP/SAVPF 100 102 104 106",
    "c=IN IP4 0.0.0.0",
    "a=rtcp:9 IN IP4 0.0.0.0",
    "a=ice-ufrag:abcd",
    "a=ice-pwd:abcdefghijklmnopqrstuvwx",
    "a=fingerprint:sha-256 00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF",
    "a=setup:actpass",
    "a=mid:0",
    "a=recvonly",
    "a=rtcp-mux",
    "a=rtpmap:100 H264/90000",
    "a=fmtp:100 level-asymmetry-allowed=1;packetization-mode=0;profile-level-id=42e01f",
    "a=rtpmap:102 H264/90000",
    "a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=640c34",
    "a=rtpmap:104 H264/90000",
    "a=fmtp:104 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f",
    "a=rtpmap:106 VP8/90000",
    "m=audio 9 UDP/TLS/RTP/SAVPF 111",
    "c=IN IP4 0.0.0.0",
    "a=rtcp:9 IN IP4 0.0.0.0",
    "a=ice-ufrag:abcd",
    "a=ice-pwd:abcdefghijklmnopqrstuvwx",
    "a=fingerprint:sha-256 00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF",
    "a=setup:actpass",
    "a=mid:1",
    "a=recvonly",
    "a=rtcp-mux",
    "a=rtpmap:111 opus/48000/2",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    "c=IN IP4 0.0.0.0",
    "a=ice-ufrag:abcd",
    "a=ice-pwd:abcdefghijklmnopqrstuvwx",
    "a=fingerprint:sha-256 00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF",
    "a=setup:actpass",
    "a=mid:2",
    "a=sctp-port:5000",
    "",
  ].join("\r\n");

  const reordered = preferSafariBaselineH264Offer(safariOffer);
  assert.match(reordered, /m=video 9 UDP\/TLS\/RTP\/SAVPF 102 106/);

  const app = createAirExtendServer({ port: 0, startMediaPipeline: false });
  const port = await app.start();
  try {
    const answerSdp = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("Timed out waiting for answer"));
      }, 6000);
      ws.on("open", () => {
        ws.send(
          JSON.stringify({
            type: "hello",
            clientName: "Safari iPad",
            screenWidth: 2360,
            screenHeight: 1640,
            devicePixelRatio: 2,
            maxFps: 60,
            supportsAudio: true,
          })
        );
      });
      ws.on("message", (raw) => {
        const msg = JSON.parse(raw.toString("utf8")) as { type: string; activeMonitorId?: string; sdp?: string };
        if (msg.type === "welcome") {
          ws.send(
            JSON.stringify({
              type: "start-stream",
              monitorId: msg.activeMonitorId ?? "DISPLAY1",
              fps: 60,
              bitrateKbps: 12000,
              audioEnabled: true,
              encoder: "nvenc",
              offer: { type: "offer", sdp: safariOffer },
            })
          );
        } else if (msg.type === "answer" && msg.sdp) {
          clearTimeout(timer);
          ws.close();
          resolve(msg.sdp);
        }
      });
      ws.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    assert.match(answerSdp, /m=video 9 UDP\/TLS\/RTP\/SAVPF 102\b/);
  } finally {
    await app.stop();
  }
});

test("start-stream with encoder=vp8 negotiates VP8/90000", async () => {
  const app = createAirExtendServer({ port: 0, startMediaPipeline: false });
  const port = await app.start();
  try {
    const clientPc = new RTCPeerConnection({
      codecs: {
        video: [new RTCRtpCodecParameters({ mimeType: "video/VP8", clockRate: 90000, payloadType: 96 })],
        audio: [new RTCRtpCodecParameters({ mimeType: "audio/opus", clockRate: 48000, channels: 2, payloadType: 111 })],
      },
    });
    clientPc.addTransceiver("video", { direction: "recvonly" });
    clientPc.addTransceiver("audio", { direction: "recvonly" });
    clientPc.createDataChannel("input", { ordered: true });
    const offer = await clientPc.createOffer();
    await clientPc.setLocalDescription(offer);

    const answerSdp = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("Timed out waiting for VP8 answer"));
      }, 6000);
      ws.on("open", () => {
        ws.send(
          JSON.stringify({
            type: "hello",
            clientName: "VP8 iPad",
            screenWidth: 2360,
            screenHeight: 1640,
            devicePixelRatio: 2,
            maxFps: 60,
            supportsAudio: true,
          })
        );
      });
      ws.on("message", (raw) => {
        const msg = JSON.parse(raw.toString("utf8")) as { type: string; activeMonitorId?: string; sdp?: string };
        if (msg.type === "welcome") {
          ws.send(
            JSON.stringify({
              type: "start-stream",
              monitorId: msg.activeMonitorId ?? "DISPLAY1",
              fps: 60,
              bitrateKbps: 6000,
              audioEnabled: true,
              encoder: "vp8",
              offer: { type: "offer", sdp: offer.sdp },
            })
          );
        } else if (msg.type === "answer" && msg.sdp) {
          clearTimeout(timer);
          ws.close();
          resolve(msg.sdp);
        }
      });
      ws.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    assert.match(answerSdp, /VP8\/90000/);
    await clientPc.close();
  } finally {
    await app.stop();
  }
});
