import type { VideoEncoderMode } from "@airextend/protocol";
import "./style.css";
import { FloatingHud } from "./hud.js";
import { InputController, type InputMode } from "./input-controller.js";
import { AirExtendWebRtcClient, type VideoStatsInfo } from "./webrtc-client.js";

type DevicePreset = "tablet" | "phone" | "tv" | "laptop";

const PRESET_CONFIG: Record<
  DevicePreset,
  { maxWidth: string; fps: string; bitrate: string; encoder: VideoEncoderMode; inputMode: InputMode; autoHideHud: boolean }
> = {
  tablet: { maxWidth: "1280", fps: "60", bitrate: "6000", encoder: "vp8", inputMode: "touch", autoHideHud: false },
  phone: { maxWidth: "1280", fps: "60", bitrate: "6000", encoder: "vp8", inputMode: "trackpad", autoHideHud: false },
  tv: { maxWidth: "1600", fps: "60", bitrate: "6000", encoder: "vp8", inputMode: "view-only", autoHideHud: true },
  laptop: { maxWidth: "1600", fps: "60", bitrate: "6000", encoder: "vp8", inputMode: "touch", autoHideHud: false },
};

const connectScreen = document.getElementById("connect-screen") as HTMLElement;
const stage = document.getElementById("stage") as HTMLElement;
const hostInput = document.getElementById("host-input") as HTMLInputElement;
const presetSelect = document.getElementById("preset-select") as HTMLSelectElement;
const fpsSelect = document.getElementById("fps-select") as HTMLSelectElement;
const bitrateSelect = document.getElementById("bitrate-select") as HTMLSelectElement;
const encoderSelect = document.getElementById("encoder-select") as HTMLSelectElement;
const resSelect = document.getElementById("res-select") as HTMLSelectElement;
const pinRow = document.getElementById("pin-row") as HTMLElement;
const pinInput = document.getElementById("pin-input") as HTMLInputElement;
const connectBtn = document.getElementById("connect-btn") as HTMLButtonElement;
const statusMsg = document.getElementById("status-msg") as HTMLElement;
const remoteVideo = document.getElementById("remote-video") as HTMLVideoElement;
const remoteAudio = document.getElementById("remote-audio") as HTMLAudioElement;
const inputSurface = document.getElementById("input-surface") as HTMLElement;
const cursorDot = document.getElementById("cursor-dot") as HTMLElement;
const virtualKbInput = document.getElementById("virtual-kb-input") as HTMLInputElement;
const hudEl = document.getElementById("hud") as HTMLElement;

const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";

function detectDefaultPreset(): DevicePreset {
  const ua = navigator.userAgent;
  if (/BRAVIA|Android TV|AFT|SmartTV|GoogleTV/i.test(ua)) return "tv";
  if (/iPad/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "tablet";
  if (/iPhone|Android.*Mobile/i.test(ua)) return "phone";
  if (/Android/i.test(ua)) return "tablet";
  return "laptop";
}

const urlParams = new URLSearchParams(window.location.search);
const defaultHost = urlParams.get("host") || window.location.host || "192.168.1.50:8787";
hostInput.value = defaultHost;

const paramPreset = urlParams.get("preset") as DevicePreset | null;
const initialPreset: DevicePreset =
  paramPreset && paramPreset in PRESET_CONFIG ? paramPreset : detectDefaultPreset();
presetSelect.value = initialPreset;

if (urlParams.get("pin") === "1") {
  pinRow.classList.remove("hidden");
}

remoteVideo.muted = true;
remoteVideo.playsInline = true;
remoteVideo.autoplay = true;
remoteAudio.autoplay = true;

let latestRttMs: number | null = null;
let latestEncoder = "";
let latestFps = Number(fpsSelect.value);
let latestVideoStats: VideoStatsInfo | null = null;
let sharedAudioCtx: AudioContext | null = null;
let userMuted = false;
let autoHideTimer: number | null = null;

function applyPreset(preset: DevicePreset): void {
  const cfg = PRESET_CONFIG[preset];
  resSelect.value = cfg.maxWidth;
  fpsSelect.value = cfg.fps;
  bitrateSelect.value = cfg.bitrate;
  encoderSelect.value = cfg.encoder;
  inputController.setMode(cfg.inputMode);
  hud.setInputMode(cfg.inputMode);
}

function bumpAutoHideHud(): void {
  hud.setAutoHidden(false);
  if (autoHideTimer !== null) {
    window.clearTimeout(autoHideTimer);
    autoHideTimer = null;
  }
  const preset = presetSelect.value as DevicePreset;
  if (PRESET_CONFIG[preset]?.autoHideHud && !stage.classList.contains("hidden")) {
    autoHideTimer = window.setTimeout(() => {
      hud.setAutoHidden(true);
    }, 4000);
  }
}

function tryPlayAudio(): void {
  if (userMuted || !remoteAudio.srcObject) return;
  remoteAudio.muted = false;
  remoteAudio.volume = 1.0;
  remoteAudio
    .play()
    .then(() => {
      hud.setAudioState("on");
      updateHudStats();
    })
    .catch(() => {
      hud.setAudioState("tap-to-enable");
      updateHudStats();
    });
}

function unlockSafariAudio(): void {
  userMuted = false;
  try {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) {
      nav.audioSession.type = "playback";
    }
  } catch {
    // Ignore unsupported audioSession
  }
  try {
    const Ctx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      if (!sharedAudioCtx) {
        sharedAudioCtx = new Ctx();
      }
      if (sharedAudioCtx.state === "suspended") {
        sharedAudioCtx.resume().catch(() => {});
      }
    }
  } catch {
    // Ignore AudioContext error
  }
  remoteAudio.muted = false;
  remoteAudio.volume = 1.0;
  if (!remoteAudio.srcObject) {
    // Synchronously authorize <audio> inside the user gesture before WebRTC ontrack fires
    remoteAudio.src = SILENT_WAV_DATA_URI;
    remoteAudio.play().catch(() => {});
    hud.setAudioState("on");
  } else {
    tryPlayAudio();
  }
}

function kickstartSafariAudio(): void {
  if (userMuted || !remoteAudio.srcObject) return;
  try {
    remoteAudio.pause();
    tryPlayAudio();
  } catch {
    // Ignore transient play errors
  }
}

function ensureVideoPlaying(): void {
  if (remoteVideo.srcObject && remoteVideo.paused) {
    remoteVideo.play().catch(() => {});
  }
}

inputSurface.addEventListener("pointerdown", () => {
  bumpAutoHideHud();
  ensureVideoPlaying();
  if (!userMuted && remoteAudio.srcObject && remoteAudio.paused) {
    tryPlayAudio();
  }
});

window.addEventListener("keydown", () => {
  if (!stage.classList.contains("hidden")) {
    bumpAutoHideHud();
  }
});

remoteVideo.addEventListener("loadedmetadata", () => {
  ensureVideoPlaying();
  updateHudStats();
});
remoteVideo.addEventListener("canplay", () => {
  ensureVideoPlaying();
});

const client = new AirExtendWebRtcClient({
  onStatus: (text, isError = false) => {
    statusMsg.textContent = text;
    statusMsg.className = isError ? "status-msg error" : "status-msg";
    if (isError) {
      connectBtn.disabled = false;
    }
  },
  onWelcome: (welcome) => {
    if (welcome.requiresPin && !pinInput.value) {
      pinRow.classList.remove("hidden");
    }
    hud.setMonitors(welcome.monitors, welcome.activeMonitorId);
    latestEncoder = welcome.encoderName;
    updateHudStats();
    connectScreen.classList.add("hidden");
    stage.classList.remove("hidden");
    bumpAutoHideHud();
  },
  onVideoStream: (stream, track) => {
    if (remoteVideo.srcObject !== stream) {
      remoteVideo.srcObject = stream;
    }
    track.onunmute = () => {
      ensureVideoPlaying();
    };
    remoteVideo.play().catch(() => {
      // Autoplay fallback handled by user tap
    });
  },
  onAudioStream: (stream, track) => {
    remoteAudio.removeAttribute("src");
    if (remoteAudio.srcObject !== stream) {
      remoteAudio.srcObject = stream;
    }
    remoteAudio.muted = userMuted;
    remoteAudio.volume = 1.0;
    track.onunmute = () => {
      if (!userMuted) {
        kickstartSafariAudio();
      }
    };
    tryPlayAudio();
  },
  onStats: (stats) => {
    latestFps = stats.fps;
    latestEncoder = stats.encoder;
    updateHudStats();
  },
  onVideoStats: (vstats) => {
    latestVideoStats = vstats;
    updateHudStats();
  },
  onRtt: (rttMs) => {
    latestRttMs = rttMs;
    updateHudStats();
  },
  onConnectionState: (state) => {
    if (state === "connected") {
      updateHudStats();
      window.setTimeout(() => kickstartSafariAudio(), 1500);
    } else if (state === "failed" || state === "disconnected") {
      hud.setStats(`ICE: ${state}`);
    }
  },
});

const inputController = new InputController(
  inputSurface,
  remoteVideo,
  cursorDot,
  virtualKbInput,
  (bytes) => client.sendInput(bytes)
);

const hud = new FloatingHud(hudEl, {
  onToggleFullscreen: () => {
    bumpAutoHideHud();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      stage.requestFullscreen?.().catch(() => {});
    }
  },
  onToggleAudio: () => {
    bumpAutoHideHud();
    if (userMuted || remoteAudio.paused) {
      unlockSafariAudio();
      kickstartSafariAudio();
    } else {
      userMuted = true;
      remoteAudio.muted = true;
      hud.setAudioState("muted");
    }
  },
  onToggleInputMode: () => {
    bumpAutoHideHud();
    const cur = inputController.getMode();
    const next: InputMode =
      cur === "touch" ? "trackpad" : cur === "trackpad" ? "view-only" : "touch";
    inputController.setMode(next);
    hud.setInputMode(next);
  },
  onOpenKeyboard: () => {
    bumpAutoHideHud();
    if (inputController.getMode() === "view-only") {
      inputController.setMode("touch");
      hud.setInputMode("touch");
    }
    inputController.focusVirtualKeyboard();
  },
  onRefreshVideo: () => {
    bumpAutoHideHud();
    client.restartVideo();
  },
  onSwitchMonitor: (monitorId) => {
    bumpAutoHideHud();
    client.switchMonitor(monitorId).catch(console.error);
  },
  onDisconnect: () => {
    if (autoHideTimer !== null) {
      window.clearTimeout(autoHideTimer);
      autoHideTimer = null;
    }
    hud.setAutoHidden(false);
    client.disconnect();
    remoteVideo.srcObject = null;
    remoteAudio.srcObject = null;
    remoteAudio.removeAttribute("src");
    userMuted = false;
    remoteAudio.muted = true;
    hud.setAudioMuted(true);
    stage.classList.add("hidden");
    connectScreen.classList.remove("hidden");
    connectBtn.disabled = false;
    statusMsg.textContent = "Disconnected";
    statusMsg.className = "status-msg";
  },
});

applyPreset(initialPreset);
presetSelect.addEventListener("change", () => {
  applyPreset(presetSelect.value as DevicePreset);
});

function updateHudStats(): void {
  const rttPart = latestRttMs !== null ? `${latestRttMs}ms` : "--ms";
  const resPart =
    remoteVideo.videoWidth > 0 && remoteVideo.videoHeight > 0
      ? `${remoteVideo.videoWidth}x${remoteVideo.videoHeight} · `
      : "";
  const fpsVal =
    latestVideoStats?.framesPerSecond !== undefined
      ? Math.round(latestVideoStats.framesPerSecond)
      : latestFps;
  const audioPausedNote = !userMuted && remoteAudio.srcObject && remoteAudio.paused ? "(paused)" : "";
  const rxPart =
    latestVideoStats !== null
      ? ` · rx:${latestVideoStats.packetsReceived} dec:${latestVideoStats.framesDecoded} aRx:${latestVideoStats.audioPacketsReceived ?? 0}${audioPausedNote}`
      : "";
  const encPart = latestEncoder ? ` · ${latestEncoder}` : "";
  hud.setStats(`${resPart}${fpsVal}fps · ${rttPart}${rxPart}${encPart}`);
}

connectBtn.addEventListener("click", () => {
  connectBtn.disabled = true;
  unlockSafariAudio();
  hud.setAudioMuted(false);
  client
    .connect({
      host: hostInput.value,
      fps: Number(fpsSelect.value),
      bitrateKbps: Number(bitrateSelect.value),
      audioEnabled: true,
      encoder: encoderSelect.value as VideoEncoderMode,
      maxWidth: Number(resSelect.value) > 0 ? Number(resSelect.value) : undefined,
      pin: pinInput.value.trim() || undefined,
    })
    .catch((err) => {
      statusMsg.textContent = String(err);
      statusMsg.className = "status-msg error";
      connectBtn.disabled = false;
    });
});

if (urlParams.get("autoconnect") === "1") {
  connectBtn.click();
}
