import dgram from "node:dgram";
import {
  InputPacketType,
  decodeInputPacket,
  encodeInputPacket,
  type IceCandidatePayload,
  type MonitorInfo,
  type SessionDescriptionInit,
  type VideoEncoderMode,
} from "@airextend/protocol";
import {
  MediaStreamTrack,
  RTCIceCandidate,
  RTCPeerConnection,
  RTCRtpCodecParameters,
  RtpPacket,
} from "werift";
import { WindowsMediaPipeline } from "./ffmpeg-pipeline.js";
import type { WindowsInputInjector } from "./input-injector.js";

export interface WebRtcSessionCallbacks {
  onIceCandidate: (candidate: IceCandidatePayload | null) => void;
  onStats?: (stats: { fps: number; bitrateKbps: number; encoder: string; monitorId: string; audioActive: boolean }) => void;
  onError?: (code: string, message: string) => void;
}

export class WindowsWebRtcSession {
  private pc: RTCPeerConnection | null = null;
  private videoTrack: MediaStreamTrack | null = null;
  private audioTrack: MediaStreamTrack | null = null;
  private videoUdp: dgram.Socket | null = null;
  private audioUdp: dgram.Socket | null = null;
  private videoPt = 96;
  private audioPt = 111;
  private activeMonitor: MonitorInfo;
  private fps = 60;
  private bitrateKbps = 6000;
  private audioEnabled = true;
  private encoderMode: VideoEncoderMode = "vp8";
  private maxWidth?: number;
  private videoRtpCount = 0;
  private audioRtpCount = 0;
  private pliCount = 0;
  private nackCount = 0;
  private needsSourceSync = false;
  private watchdogTimer: NodeJS.Timeout | null = null;

  constructor(
    initialMonitor: MonitorInfo,
    private readonly pipeline: WindowsMediaPipeline,
    private readonly inputInjector: WindowsInputInjector,
    private readonly callbacks: WebRtcSessionCallbacks
  ) {
    this.activeMonitor = initialMonitor;
  }

  public async acceptOffer(params: {
    offer: SessionDescriptionInit;
    monitor: MonitorInfo;
    fps: number;
    bitrateKbps: number;
    audioEnabled: boolean;
    encoder?: VideoEncoderMode;
    maxWidth?: number;
    startMediaPipeline?: boolean;
  }): Promise<string> {
    this.close();

    this.activeMonitor = params.monitor;
    this.fps = params.fps;
    this.bitrateKbps = params.bitrateKbps;
    this.audioEnabled = params.audioEnabled;
    this.maxWidth = params.maxWidth;
    const offerHasVp8 = /\bVP8\/90000\b/i.test(params.offer.sdp);
    this.encoderMode = params.encoder ?? (offerHasVp8 ? "vp8" : "x264");

    const videoCodec =
      this.encoderMode === "vp8"
        ? new RTCRtpCodecParameters({
            mimeType: "video/VP8",
            clockRate: 90000,
            payloadType: 96,
            rtcpFeedback: [{ type: "nack" }, { type: "nack", parameter: "pli" }],
          })
        : new RTCRtpCodecParameters({
            mimeType: "video/H264",
            clockRate: 90000,
            payloadType: 96,
            rtcpFeedback: [{ type: "nack" }, { type: "nack", parameter: "pli" }],
            parameters: "level-asymmetry-allowed=1;packetization-mode=1",
          });

    const pc = new RTCPeerConnection({
      codecs: {
        video: [videoCodec],
        audio: [
          new RTCRtpCodecParameters({
            mimeType: "audio/opus",
            clockRate: 48000,
            channels: 2,
            payloadType: 111,
            parameters: "minptime=10;useinbandfec=1",
          }),
        ],
      },
    });
    this.pc = pc;

    const videoTrack = new MediaStreamTrack({ kind: "video" });
    const audioTrack = new MediaStreamTrack({ kind: "audio" });
    this.videoTrack = videoTrack;
    this.audioTrack = audioTrack;

    pc.addTrack(videoTrack);
    pc.addTrack(audioTrack);

    pc.connectionStateChange.subscribe((state) => {
      console.log(`[webrtc] connectionState=${state}`);
    });
    pc.iceConnectionStateChange.subscribe((state) => {
      console.log(`[webrtc] iceConnectionState=${state}`);
    });

    pc.onIceCandidate.subscribe((candidate) => {
      this.callbacks.onIceCandidate(
        candidate
          ? {
              candidate: candidate.candidate,
              sdpMid: candidate.sdpMid,
              sdpMLineIndex: candidate.sdpMLineIndex,
            }
          : null
      );
    });

    pc.onDataChannel.subscribe((dc) => {
      dc.onMessage.subscribe((msg) => {
        if (typeof msg === "string") return;
        const packet = decodeInputPacket(msg);
        if (!packet) return;

        if (packet.type === InputPacketType.Ping) {
          try {
            dc.send(Buffer.from(encodeInputPacket(packet)));
          } catch {
            // Ignore closed channel
          }
          return;
        }
        this.inputInjector.inject(packet, this.activeMonitor);
      });
    });

    const normalizedOfferSdp =
      this.encoderMode === "vp8" ? params.offer.sdp : preferSafariBaselineH264Offer(params.offer.sdp);
    await pc.setRemoteDescription({ type: "offer", sdp: normalizedOfferSdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    // Match negotiated payload types from SDP answer for Safari compatibility
    const videoSender = pc.getSenders().find((s) => s.kind === "video");
    const audioSender = pc.getSenders().find((s) => s.kind === "audio");
    const codecHint = this.encoderMode === "vp8" ? "VP8" : "H264";
    this.videoPt = videoSender?.codec?.payloadType ?? extractPayloadType(answer.sdp, codecHint) ?? 96;
    this.audioPt = audioSender?.codec?.payloadType ?? extractPayloadType(answer.sdp, "opus") ?? 111;
    this.pliCount = 0;
    this.nackCount = 0;
    videoSender?.onPictureLossIndication.subscribe(() => {
      this.pliCount++;
    });
    videoSender?.onGenericNack.subscribe(() => {
      this.nackCount++;
    });
    console.log(
      `[webrtc] Negotiated video ${codecHint} PT=${this.videoPt} (${videoSender?.codec?.parameters ?? "default"}), audio PT=${this.audioPt}`
    );

    if (params.startMediaPipeline !== false) {
      this.videoRtpCount = 0;
      this.audioRtpCount = 0;
      this.needsSourceSync = false;
      const videoPort = await this.bindRtpReceiver("video");
      const audioPort = await this.bindRtpReceiver("audio");
      const result = this.pipeline.start({
        monitor: this.activeMonitor,
        fps: this.fps,
        bitrateKbps: this.bitrateKbps,
        videoRtpPort: videoPort,
        audioRtpPort: audioPort,
        audioEnabled: this.audioEnabled,
        encoder: this.encoderMode,
        maxWidth: this.maxWidth,
        onVideoRestarted: (activeEncoder) => {
          this.needsSourceSync = true;
          this.callbacks.onStats?.({
            fps: this.fps,
            bitrateKbps: this.bitrateKbps,
            encoder: activeEncoder,
            monitorId: this.activeMonitor.id,
            audioActive: this.audioEnabled,
          });
        },
      });

      let firstTick = true;
      let lastVideoCount = 0;
      let lastPliCount = 0;
      this.watchdogTimer = setInterval(() => {
        if (this.pc !== pc) return;
        const deltaVideo = this.videoRtpCount - lastVideoCount;
        const deltaPli = this.pliCount - lastPliCount;
        lastVideoCount = this.videoRtpCount;
        lastPliCount = this.pliCount;

        if (firstTick) {
          firstTick = false;
          console.log(
            `[webrtc] 2s media check: videoRtpPkts=${this.videoRtpCount}, audioRtpPkts=${this.audioRtpCount}, pli=${this.pliCount}, nack=${this.nackCount}, state=${pc.connectionState}, ice=${pc.iceConnectionState}`
          );
          if (this.videoRtpCount === 0) {
            this.pipeline.fallbackToGdiGrab();
          }
          return;
        }

        if (pc.connectionState === "connected") {
          if (deltaVideo === 0) {
            console.warn("[webrtc] Video stream stalled (0 packets in 2s) — restarting capture.");
            this.pipeline.restartVideo(true);
          } else if (deltaPli >= 5) {
            console.warn(`[webrtc] High PLI spike (${deltaPli} in 2s) — refreshing video stream.`);
            this.pipeline.restartVideo();
          }
        }
      }, 2000);

      if (!result.startedVideo && result.reason) {
        this.callbacks.onError?.("FFMPEG_MISSING", result.reason);
      }

      this.callbacks.onStats?.({
        fps: this.fps,
        bitrateKbps: this.bitrateKbps,
        encoder: result.activeEncoder,
        monitorId: this.activeMonitor.id,
        audioActive: result.startedAudio,
      });
    }

    return answer.sdp;
  }

  public async addIceCandidate(candidate: IceCandidatePayload | null): Promise<void> {
    if (!this.pc || !candidate) return;
    try {
      await this.pc.addIceCandidate(
        new RTCIceCandidate({
          candidate: candidate.candidate,
          sdpMid: candidate.sdpMid ?? undefined,
          sdpMLineIndex: candidate.sdpMLineIndex ?? undefined,
        })
      );
    } catch {
      // Ignore late candidates
    }
  }

  public async switchMonitor(monitor: MonitorInfo): Promise<void> {
    this.activeMonitor = monitor;
    if (!this.pc) return;
    this.needsSourceSync = true;
    const videoPort = this.videoUdp?.address().port ?? (await this.bindRtpReceiver("video"));
    const audioPort = this.audioUdp?.address().port ?? (await this.bindRtpReceiver("audio"));
    const result = this.pipeline.start({
      monitor,
      fps: this.fps,
      bitrateKbps: this.bitrateKbps,
      videoRtpPort: videoPort,
      audioRtpPort: audioPort,
      audioEnabled: this.audioEnabled,
      encoder: this.encoderMode,
      maxWidth: this.maxWidth,
      onVideoRestarted: (activeEncoder) => {
        this.needsSourceSync = true;
        this.callbacks.onStats?.({
          fps: this.fps,
          bitrateKbps: this.bitrateKbps,
          encoder: activeEncoder,
          monitorId: this.activeMonitor.id,
          audioActive: this.audioEnabled,
        });
      },
    });
    this.callbacks.onStats?.({
      fps: this.fps,
      bitrateKbps: this.bitrateKbps,
      encoder: result.activeEncoder,
      monitorId: monitor.id,
      audioActive: result.startedAudio,
    });
  }

  public restartVideo(): void {
    if (!this.pc) return;
    this.needsSourceSync = true;
    this.pipeline.restartVideo();
  }

  public close(): void {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    this.pipeline.stop();
    if (this.videoUdp) {
      try {
        this.videoUdp.close();
      } catch {}
      this.videoUdp = null;
    }
    if (this.audioUdp) {
      try {
        this.audioUdp.close();
      } catch {}
      this.audioUdp = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {}
      this.pc = null;
    }
    this.videoTrack = null;
    this.audioTrack = null;
  }

  private bindRtpReceiver(kind: "video" | "audio"): Promise<number> {
    return new Promise((resolve) => {
      const sock = dgram.createSocket("udp4");
      if (kind === "video") {
        this.videoUdp?.close();
        this.videoUdp = sock;
      } else {
        this.audioUdp?.close();
        this.audioUdp = sock;
      }

      sock.on("message", (msg) => {
        try {
          const rtp = RtpPacket.deSerialize(msg);
          if (kind === "video" && this.videoTrack) {
            this.videoRtpCount++;
            if (this.needsSourceSync) {
              this.needsSourceSync = false;
              this.videoTrack.onSourceChanged.execute(rtp.header);
            }
            rtp.header.payloadType = this.videoPt;
            this.videoTrack.writeRtp(rtp);
          } else if (kind === "audio" && this.audioTrack) {
            this.audioRtpCount++;
            rtp.header.payloadType = this.audioPt;
            this.audioTrack.writeRtp(rtp);
          }
        } catch {
          // Ignore malformed RTP packets
        }
      });

      sock.bind(0, "127.0.0.1", () => {
        const addr = sock.address();
        resolve(typeof addr === "string" ? 0 : addr.port);
      });
    });
  }
}

export function preferSafariBaselineH264Offer(sdp: string): string {
  const eol = sdp.includes("\r\n") ? "\r\n" : "\n";
  const lines = sdp.split(/\r?\n/);
  const videoIdx = lines.findIndex((l) => l.startsWith("m=video "));
  if (videoIdx === -1) return sdp;

  let videoEnd = lines.length;
  for (let i = videoIdx + 1; i < lines.length; i++) {
    if (lines[i].startsWith("m=")) {
      videoEnd = i;
      break;
    }
  }

  const mParts = lines[videoIdx].split(" ");
  if (mParts.length <= 4) return sdp;
  const headerPrefix = mParts.slice(0, 3);
  const payloadTypes = mParts.slice(3);

  const h264Pts = new Set<string>();
  const fmtpMap = new Map<string, string>();
  const rtxAptMap = new Map<string, string>();
  for (let i = videoIdx + 1; i < videoEnd; i++) {
    const rtpmapMatch = /^a=rtpmap:(\d+)\s+H264\//i.exec(lines[i]);
    if (rtpmapMatch) {
      h264Pts.add(rtpmapMatch[1]);
    }
    const fmtpMatch = /^a=fmtp:(\d+)\s+(.*)$/i.exec(lines[i]);
    if (fmtpMatch) {
      fmtpMap.set(fmtpMatch[1], fmtpMatch[2].toLowerCase());
      const aptMatch = /\bapt=(\d+)\b/i.exec(fmtpMatch[2]);
      if (aptMatch) {
        rtxAptMap.set(fmtpMatch[1], aptMatch[1]);
      }
    }
  }

  if (h264Pts.size <= 1) return sdp;

  const scorePt = (pt: string): number => {
    const fmtp = fmtpMap.get(pt) ?? "";
    const hasMode1 = fmtp.includes("packetization-mode=1");
    if (!hasMode1) return 1000;
    const lvlMatch = /profile-level-id=[0-9a-f]{4}([0-9a-f]{2})/i.exec(fmtp);
    const levelIdc = lvlMatch ? Number.parseInt(lvlMatch[1], 16) : 0;
    // Higher level_idc (e.g. 0x34=5.2, 0x2a=4.2) first so 1080p60+ is not capped at Level 3.1 (0x1f)
    return 500 - levelIdc;
  };

  const sortedH264 = payloadTypes
    .filter((pt) => h264Pts.has(pt))
    .sort((a, b) => scorePt(a) - scorePt(b));
  const bestH264Pt = sortedH264[0];
  if (!bestH264Pt) return sdp;

  const dropPts = new Set<string>(sortedH264.slice(1));
  for (const [rtxPt, apt] of rtxAptMap.entries()) {
    if (dropPts.has(apt)) {
      dropPts.add(rtxPt);
    }
  }

  const keptPayloadTypes = payloadTypes.filter((pt) => !dropPts.has(pt));
  const nextLines: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (i === videoIdx) {
      nextLines.push([...headerPrefix, ...keptPayloadTypes].join(" "));
      continue;
    }
    if (i > videoIdx && i < videoEnd) {
      const attrPtMatch = /^a=(?:rtpmap|fmtp|rtcp-fb):(\d+)\b/.exec(lines[i]);
      if (attrPtMatch && dropPts.has(attrPtMatch[1])) {
        continue;
      }
    }
    nextLines.push(lines[i]);
  }
  return nextLines.join(eol);
}

function extractPayloadType(sdp: string, codecName: string): number | null {
  const regex = new RegExp(`a=rtpmap:(\\d+)\\s+${codecName}\\/`, "i");
  const match = regex.exec(sdp);
  return match ? Number(match[1]) : null;
}
