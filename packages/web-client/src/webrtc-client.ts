import {
  InputPacketType,
  decodeInputPacket,
  encodeInputPacket,
  parseSignalingMessage,
  type HostStatsMessage,
  type MonitorInfo,
  type VideoEncoderMode,
  type WelcomeMessage,
} from "@airextend/protocol";

export interface StreamOptions {
  host: string;
  fps: number;
  bitrateKbps: number;
  audioEnabled: boolean;
  encoder?: VideoEncoderMode;
  maxWidth?: number;
  pin?: string;
}

export interface VideoStatsInfo {
  packetsReceived: number;
  framesDecoded: number;
  framesPerSecond?: number;
  audioPacketsReceived?: number;
}

export interface ClientCallbacks {
  onStatus: (text: string, isError?: boolean) => void;
  onWelcome: (welcome: WelcomeMessage) => void;
  onVideoStream: (stream: MediaStream, track: MediaStreamTrack) => void;
  onAudioStream: (stream: MediaStream, track: MediaStreamTrack) => void;
  onStats: (stats: HostStatsMessage) => void;
  onVideoStats?: (stats: VideoStatsInfo) => void;
  onRtt: (rttMs: number) => void;
  onConnectionState: (state: RTCPeerConnectionState) => void;
}

export class AirExtendWebRtcClient {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private dataChannel: RTCDataChannel | null = null;
  private pingTimer: number | null = null;
  private statsTimer: number | null = null;
  private pingSeq = 0;
  private activeMonitorId = "";
  private options: StreamOptions | null = null;
  private welcomeInfo: WelcomeMessage | null = null;
  private remoteVideoStream = new MediaStream();
  private remoteAudioStream = new MediaStream();

  constructor(private readonly callbacks: ClientCallbacks) {}

  public async connect(options: StreamOptions): Promise<void> {
    this.disconnect();
    this.options = options;

    const wsUrl = this.buildWebSocketUrl(options.host);
    this.callbacks.onStatus(`Connecting to ${wsUrl}...`);

    this.ws = new WebSocket(wsUrl);
    this.ws.onopen = () => {
      this.callbacks.onStatus("Connected to host, negotiating display...");
      this.sendJson({
        type: "hello",
        clientName: this.detectClientName(),
        screenWidth: Math.round(window.screen.width * (window.devicePixelRatio || 1)),
        screenHeight: Math.round(window.screen.height * (window.devicePixelRatio || 1)),
        devicePixelRatio: window.devicePixelRatio || 1,
        maxFps: options.fps,
        supportsAudio: true,
        pin: options.pin || undefined,
      });
    };

    this.ws.onmessage = async (event) => {
      if (typeof event.data !== "string") return;
      const msg = parseSignalingMessage(event.data);
      if (!msg) return;

      switch (msg.type) {
        case "welcome": {
          this.welcomeInfo = msg;
          this.activeMonitorId = msg.activeMonitorId;
          this.callbacks.onWelcome(msg);
          await this.startPeerConnection(msg.activeMonitorId);
          break;
        }
        case "answer": {
          if (this.pc) {
            await this.pc.setRemoteDescription({ type: "answer", sdp: msg.sdp });
          }
          break;
        }
        case "ice-candidate": {
          if (this.pc && msg.candidate) {
            try {
              await this.pc.addIceCandidate(msg.candidate);
            } catch (err) {
              console.warn("ICE candidate ignored:", err);
            }
          }
          break;
        }
        case "host-stats": {
          this.callbacks.onStats(msg);
          break;
        }
        case "error": {
          this.callbacks.onStatus(`${msg.code}: ${msg.message}`, true);
          break;
        }
      }
    };

    this.ws.onerror = () => {
      this.callbacks.onStatus("WebSocket connection error. Check host IP/port and Wi-Fi.", true);
    };

    this.ws.onclose = () => {
      this.stopPingLoop();
      this.callbacks.onConnectionState("closed");
    };
  }

  public async switchMonitor(monitorId: string): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.activeMonitorId = monitorId;
    this.sendJson({ type: "switch-monitor", monitorId });
  }

  public restartVideo(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.sendJson({ type: "restart-video" });
  }

  public sendInput(bytes: Uint8Array): void {
    if (this.dataChannel && this.dataChannel.readyState === "open") {
      try {
        this.dataChannel.send(bytes as unknown as ArrayBuffer);
      } catch {
        // Ignore transient channel congestion
      }
    }
  }

  public getMonitors(): MonitorInfo[] {
    return this.welcomeInfo?.monitors ?? [];
  }

  public getActiveMonitorId(): string {
    return this.activeMonitorId;
  }

  public disconnect(): void {
    this.stopPingLoop();
    this.stopStatsLoop();
    if (this.dataChannel) {
      this.dataChannel.close();
      this.dataChannel = null;
    }
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.remoteVideoStream = new MediaStream();
    this.remoteAudioStream = new MediaStream();
  }

  private async startPeerConnection(monitorId: string): Promise<void> {
    if (!this.options || !this.ws) return;

    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    this.remoteVideoStream = new MediaStream();
    this.remoteAudioStream = new MediaStream();

    const pc = new RTCPeerConnection({
      iceServers: [],
    });
    this.pc = pc;

    // Critical for iOS/iPadOS Safari: add recvonly transceivers + DataChannel BEFORE createOffer
    pc.addTransceiver("video", { direction: "recvonly" });
    pc.addTransceiver("audio", { direction: "recvonly" });

    const dc = pc.createDataChannel("input", { ordered: true });
    dc.binaryType = "arraybuffer";
    this.dataChannel = dc;

    dc.onopen = () => {
      this.startPingLoop();
    };
    dc.onmessage = (evt) => {
      if (evt.data instanceof ArrayBuffer) {
        const packet = decodeInputPacket(evt.data);
        if (packet && packet.type === InputPacketType.Ping) {
          const rtt = Math.max(0, Math.round(performance.now() - packet.clientTsMs));
          this.callbacks.onRtt(rtt);
        }
      }
    };

    pc.ontrack = (event) => {
      const track = event.track;
      if (track.kind === "video") {
        if (!this.remoteVideoStream.getTracks().some((t) => t.id === track.id)) {
          this.remoteVideoStream.addTrack(track);
        }
        this.callbacks.onVideoStream(this.remoteVideoStream, track);
      } else if (track.kind === "audio") {
        if (!this.remoteAudioStream.getTracks().some((t) => t.id === track.id)) {
          this.remoteAudioStream.addTrack(track);
        }
        this.callbacks.onAudioStream(this.remoteAudioStream, track);
      }
    };

    pc.onicecandidate = (event) => {
      this.sendJson({
        type: "ice-candidate",
        candidate: event.candidate
          ? {
              candidate: event.candidate.candidate,
              sdpMid: event.candidate.sdpMid,
              sdpMLineIndex: event.candidate.sdpMLineIndex,
            }
          : null,
      });
    };

    pc.onconnectionstatechange = () => {
      this.callbacks.onConnectionState(pc.connectionState);
      if (pc.connectionState === "connected") {
        this.startStatsLoop();
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    this.sendJson({
      type: "start-stream",
      monitorId,
      fps: this.options.fps,
      bitrateKbps: this.options.bitrateKbps,
      audioEnabled: this.options.audioEnabled,
      encoder: this.options.encoder,
      maxWidth: this.options.maxWidth,
      offer: {
        type: "offer",
        sdp: offer.sdp ?? "",
      },
    });
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      const bytes = encodeInputPacket({
        type: InputPacketType.Ping,
        seq: ++this.pingSeq,
        clientTsMs: performance.now(),
      });
      this.sendInput(bytes);
    }, 1500);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private startStatsLoop(): void {
    this.stopStatsLoop();
    this.statsTimer = window.setInterval(async () => {
      if (!this.pc || !this.callbacks.onVideoStats) return;
      try {
        const stats = await this.pc.getStats();
        let videoReport: VideoStatsInfo | null = null;
        let audioPackets = 0;
        stats.forEach((report) => {
          if (report.type === "inbound-rtp" && report.kind === "video") {
            videoReport = {
              packetsReceived: Number(report.packetsReceived ?? 0),
              framesDecoded: Number(report.framesDecoded ?? 0),
              framesPerSecond:
                typeof report.framesPerSecond === "number" ? report.framesPerSecond : undefined,
            };
          } else if (report.type === "inbound-rtp" && report.kind === "audio") {
            audioPackets = Number(report.packetsReceived ?? 0);
          }
        });
        if (videoReport) {
          (videoReport as VideoStatsInfo).audioPacketsReceived = audioPackets;
          this.callbacks.onVideoStats(videoReport);
        }
      } catch {
        // Ignore transient stats errors
      }
    }, 1500);
  }

  private stopStatsLoop(): void {
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
  }

  private sendJson(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private buildWebSocketUrl(hostInput: string): string {
    const trimmed = hostInput.trim().replace(/^https?:\/\//i, "").replace(/^wss?:\/\//i, "").replace(/\/+$/, "");
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    if (trimmed.includes("/")) {
      return `${proto}//${trimmed}`;
    }
    return `${proto}//${trimmed}/ws`;
  }

  private detectClientName(): string {
    const ua = navigator.userAgent;
    if (/iPad/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
      return "iPad";
    }
    if (/iPhone/i.test(ua)) return "iPhone";
    if (/BRAVIA|Android TV|AFT|SmartTV|TV/i.test(ua)) return "Android TV";
    if (/Android/i.test(ua)) return "Android";
    return "Web Browser";
  }
}
