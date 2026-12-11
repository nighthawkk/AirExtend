export type HostPlatform = "windows" | "android" | "ios";

export interface MonitorInfo {
  id: string;
  index: number;
  name: string;
  primary: boolean;
  virtual: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
  scaleFactor?: number;
}

export interface SessionDescriptionInit {
  type: "offer" | "answer";
  sdp: string;
}

export interface IceCandidatePayload {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
}

export interface HelloMessage {
  type: "hello";
  clientName: string;
  screenWidth: number;
  screenHeight: number;
  devicePixelRatio: number;
  maxFps: number;
  supportsAudio: boolean;
  pin?: string;
}

export interface WelcomeMessage {
  type: "welcome";
  hostName: string;
  platform: HostPlatform;
  monitors: MonitorInfo[];
  activeMonitorId: string;
  audioAvailable: boolean;
  encoderName: string;
  requiresPin: boolean;
}

export type VideoEncoderMode = "x264" | "nvenc" | "vp8";

export interface StartStreamMessage {
  type: "start-stream";
  monitorId: string;
  fps: number;
  bitrateKbps: number;
  audioEnabled: boolean;
  encoder?: VideoEncoderMode;
  maxWidth?: number;
  offer: SessionDescriptionInit;
}

export interface AnswerMessage {
  type: "answer";
  sdp: string;
}

export interface IceCandidateMessage {
  type: "ice-candidate";
  candidate: IceCandidatePayload | null;
}

export interface SwitchMonitorMessage {
  type: "switch-monitor";
  monitorId: string;
}

export interface RestartVideoMessage {
  type: "restart-video";
}

export interface HostStatsMessage {
  type: "host-stats";
  fps: number;
  bitrateKbps: number;
  encoder: string;
  monitorId: string;
  audioActive: boolean;
}

export interface ErrorMessage {
  type: "error";
  code: string;
  message: string;
}

export type ClientSignalingMessage =
  | HelloMessage
  | StartStreamMessage
  | IceCandidateMessage
  | SwitchMonitorMessage
  | RestartVideoMessage;

export type HostSignalingMessage =
  | WelcomeMessage
  | AnswerMessage
  | IceCandidateMessage
  | HostStatsMessage
  | ErrorMessage;

export type SignalingMessage = ClientSignalingMessage | HostSignalingMessage;

export function parseSignalingMessage(raw: string): SignalingMessage | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as { type?: unknown }).type !== "string"
    ) {
      return null;
    }
    return parsed as SignalingMessage;
  } catch {
    return null;
  }
}
