import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { MonitorInfo, VideoEncoderMode } from "@airextend/protocol";

export interface CaptureCapabilities {
  ffmpegPath: string | null;
  hasNvenc: boolean;
  hasDdagrab: boolean;
  pythonPath: string | null;
  hasPyAudioWPatch: boolean;
  preferredEncoderName: string;
}

export interface PipelineOptions {
  monitor: MonitorInfo;
  fps: number;
  bitrateKbps: number;
  videoRtpPort: number;
  audioRtpPort: number;
  audioEnabled: boolean;
  encoder?: VideoEncoderMode;
  maxWidth?: number;
  onVideoRestarted?: (activeEncoder: string) => void;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function findFfmpegPath(): string | null {
  if (process.platform === "win32") {
    try {
      const out = execFileSync("where.exe", ["ffmpeg"], {
        encoding: "utf8",
        timeout: 3000,
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      const first = out.split(/\r?\n/)[0]?.trim();
      if (first && fs.existsSync(first)) return first;
    } catch {
      // Check WinGet package folder
    }

    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      const pkgsDir = path.join(localAppData, "Microsoft", "WinGet", "Packages");
      if (fs.existsSync(pkgsDir)) {
        try {
          for (const entry of fs.readdirSync(pkgsDir)) {
            if (/ffmpeg/i.test(entry)) {
              const candidate = findBinaryRecursive(path.join(pkgsDir, entry), "ffmpeg.exe", 4);
              if (candidate) return candidate;
            }
          }
        } catch {
          // Ignore directory scan errors
        }
      }
    }
    return null;
  }

  try {
    const out = execFileSync("which", ["ffmpeg"], { encoding: "utf8", timeout: 3000 }).trim();
    return out || null;
  } catch {
    return null;
  }
}

function findBinaryRecursive(dir: string, targetName: string, maxDepth: number): string | null {
  if (maxDepth < 0 || !fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.toLowerCase() === targetName.toLowerCase()) {
      return full;
    }
    if (entry.isDirectory()) {
      const nested = findBinaryRecursive(full, targetName, maxDepth - 1);
      if (nested) return nested;
    }
  }
  return null;
}

function findPythonPath(): string | null {
  const candidates = process.platform === "win32" ? ["python", "py"] : ["python3", "python"];
  for (const bin of candidates) {
    try {
      execFileSync(bin, ["--version"], {
        encoding: "utf8",
        timeout: 3000,
        stdio: ["ignore", "pipe", "ignore"],
      });
      return bin;
    } catch {
      continue;
    }
  }
  return null;
}

export function probeCaptureCapabilities(): CaptureCapabilities {
  const ffmpegPath = findFfmpegPath();
  let hasNvenc = false;
  let hasDdagrab = false;

  if (ffmpegPath) {
    try {
      const encoders = execFileSync(ffmpegPath, ["-hide_banner", "-encoders"], {
        encoding: "utf8",
        timeout: 4000,
      });
      hasNvenc = /\bh264_nvenc\b/.test(encoders);
    } catch {
      hasNvenc = false;
    }
    try {
      const filters = execFileSync(ffmpegPath, ["-hide_banner", "-filters"], {
        encoding: "utf8",
        timeout: 4000,
      });
      hasDdagrab = /\bddagrab\b/.test(filters);
    } catch {
      hasDdagrab = false;
    }
  }

  const pythonPath = findPythonPath();
  let hasPyAudioWPatch = false;
  if (pythonPath) {
    try {
      execFileSync(pythonPath, ["-c", "import pyaudiowpatch"], {
        encoding: "utf8",
        timeout: 4000,
        stdio: ["ignore", "pipe", "ignore"],
      });
      hasPyAudioWPatch = true;
    } catch {
      hasPyAudioWPatch = false;
    }
  }

  const preferredEncoderName = !ffmpegPath
    ? "ffmpeg-not-installed"
    : hasNvenc
      ? hasDdagrab
        ? "ddagrab+h264_nvenc"
        : "gdigrab+h264_nvenc"
      : "gdigrab+libx264";

  return {
    ffmpegPath,
    hasNvenc,
    hasDdagrab,
    pythonPath,
    hasPyAudioWPatch,
    preferredEncoderName,
  };
}

export class WindowsMediaPipeline {
  private videoProc: ChildProcess | null = null;
  private audioCaptureProc: ChildProcess | null = null;
  private audioEncProc: ChildProcess | null = null;
  private stopped = false;
  private lastOptions: PipelineOptions | null = null;
  private usingDdagrab = false;
  private restartTimer: NodeJS.Timeout | null = null;
  private consecutiveQuickExits = 0;
  public readonly capabilities: CaptureCapabilities;

  constructor(capabilities?: CaptureCapabilities) {
    this.capabilities = capabilities ?? probeCaptureCapabilities();
  }

  public start(options: PipelineOptions): {
    startedVideo: boolean;
    startedAudio: boolean;
    activeEncoder: string;
    reason?: string;
  } {
    this.stop();
    this.stopped = false;
    this.consecutiveQuickExits = 0;
    this.lastOptions = options;

    if (!this.capabilities.ffmpegPath) {
      return {
        startedVideo: false,
        startedAudio: false,
        activeEncoder: "ffmpeg-not-installed",
        reason: "FFmpeg not found. Run scripts/setup-windows.ps1 or install Gyan.FFmpeg.",
      };
    }

    // Try GPU ddagrab first for all monitors (including VDD bound to RTX GPU); fallbackToGdiGrab() handles multi-adapter failures
    const activeEncoder = this.spawnVideoProcess(options, false);

    let startedAudio = false;
    if (
      options.audioEnabled &&
      this.capabilities.pythonPath &&
      this.capabilities.hasPyAudioWPatch
    ) {
      const loopbackScript = path.resolve(__dirname, "..", "audio", "wasapi_loopback.py");
      if (fs.existsSync(loopbackScript)) {
        this.audioCaptureProc = spawn(this.capabilities.pythonPath, [loopbackScript], {
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });
        this.audioCaptureProc.stderr?.on("data", (chunk: Buffer) => {
          const line = chunk.toString("utf8").trim();
          if (line) console.log("[audio-wasapi]", line);
        });
        this.audioEncProc = spawn(
          this.capabilities.ffmpegPath,
          [
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "s16le",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-i",
            "pipe:0",
            "-c:a",
            "libopus",
            "-b:a",
            "128k",
            "-application",
            "lowdelay",
            "-frame_duration",
            "20",
            "-fflags",
            "+flush_packets",
            "-payload_type",
            "111",
            "-f",
            "rtp",
            `rtp://127.0.0.1:${options.audioRtpPort}?pkt_size=1200`,
          ],
          {
            stdio: ["pipe", "ignore", "pipe"],
            windowsHide: true,
          }
        );
        this.audioEncProc.stderr?.on("data", (chunk: Buffer) => {
          const line = chunk.toString("utf8").trim();
          if (line) console.warn("[ffmpeg-audio]", line);
        });

        if (this.audioCaptureProc.stdout && this.audioEncProc.stdin) {
          this.audioCaptureProc.stdout.pipe(this.audioEncProc.stdin);
          startedAudio = true;
        }
      }
    }

    return { startedVideo: true, startedAudio, activeEncoder };
  }

  public fallbackToGdiGrab(): boolean {
    if (this.stopped || !this.lastOptions || !this.usingDdagrab) return false;
    return this.restartVideo(true);
  }

  public restartVideo(forceGdiGrab = !this.usingDdagrab): boolean {
    if (this.stopped || !this.lastOptions || !this.capabilities.ffmpegPath) return false;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.videoProc && !this.videoProc.killed) {
      try {
        this.videoProc.kill("SIGTERM");
      } catch {
        // Ignore already exited
      }
    }
    this.videoProc = null;
    const modeLabel = this.spawnVideoProcess(this.lastOptions, forceGdiGrab);
    this.lastOptions.onVideoRestarted?.(modeLabel);
    return true;
  }

  public stop(): void {
    this.stopped = true;
    this.usingDdagrab = false;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    for (const proc of [this.videoProc, this.audioCaptureProc, this.audioEncProc]) {
      if (proc && !proc.killed) {
        try {
          proc.kill("SIGTERM");
        } catch {
          // Ignore already exited processes
        }
      }
    }
    this.videoProc = null;
    this.audioCaptureProc = null;
    this.audioEncProc = null;
  }

  private resolveEncoderMode(requested?: VideoEncoderMode): VideoEncoderMode {
    if (requested === "x264") return "x264";
    if (requested === "nvenc" && this.capabilities.hasNvenc) return "nvenc";
    return "vp8";
  }

  private spawnVideoProcess(options: PipelineOptions, forceGdiGrab: boolean): string {
    const encoderMode = this.resolveEncoderMode(options.encoder);
    if (!this.capabilities.ffmpegPath || this.stopped) return "ffmpeg-not-installed";
    const usingDdagrab = !forceGdiGrab && this.capabilities.hasDdagrab;
    this.usingDdagrab = usingDdagrab;
    const captureLabel = usingDdagrab ? "ddagrab" : "gdigrab";
    const codecLabel = encoderMode === "vp8" ? "libvpx" : encoderMode === "nvenc" ? "h264_nvenc" : "libx264";
    const modeLabel = `${captureLabel}+${codecLabel}`;
    const m = options.monitor;
    const { outW, outH } = computeOutputSize(m.width, m.height, options.maxWidth);
    console.log(
      `[ffmpeg-video] Starting ${modeLabel} for ${m.id} (${m.width}x${m.height} -> ${outW}x${outH} @ ${m.left},${m.top}) -> RTP:${options.videoRtpPort}`
    );
    const args = this.buildVideoArgs(options, forceGdiGrab, encoderMode);
    const startedAt = Date.now();

    const proc = spawn(this.capabilities.ffmpegPath, args, {
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    });
    this.videoProc = proc;

    proc.stderr?.on("data", (chunk: Buffer) => {
      const line = chunk.toString("utf8").trim();
      if (line) {
        console.warn("[ffmpeg-video]", line);
      }
    });

    proc.on("exit", (code, signal) => {
      if (this.stopped || this.videoProc !== proc) return;
      const uptimeMs = Date.now() - startedAt;
      console.warn(
        `[ffmpeg-video] ${modeLabel} exited unexpectedly (code=${code}, signal=${signal}, uptime=${uptimeMs}ms)`
      );
      if (uptimeMs < 3000) {
        this.consecutiveQuickExits++;
      } else {
        this.consecutiveQuickExits = 0;
      }
      if (this.consecutiveQuickExits > 6) {
        console.error("[ffmpeg-video] Too many consecutive quick exits; stopping auto-restart.");
        return;
      }
      const nextForceGdiGrab = usingDdagrab ? true : forceGdiGrab;
      this.restartTimer = setTimeout(() => {
        this.restartTimer = null;
        if (this.stopped) return;
        const nextMode = this.spawnVideoProcess(options, nextForceGdiGrab);
        options.onVideoRestarted?.(nextMode);
      }, 300);
    });
    return modeLabel;
  }

  private buildVideoArgs(
    options: PipelineOptions,
    forceGdiGrab = false,
    encoderMode: VideoEncoderMode = "vp8"
  ): string[] {
    const fps = Math.max(15, Math.min(120, Math.round(options.fps)));
    const gop = Math.min(30, fps);
    const bitrateNum = Math.max(1500, Math.min(40000, Math.round(options.bitrateKbps)));
    const bitrate = `${bitrateNum}k`;
    const halfBitrate = `${Math.max(750, Math.round(bitrateNum / 2))}k`;
    const m = options.monitor;
    // Keep even dimensions for H.264/VP8 4:2:0 encoding
    const evenW = Math.max(2, m.width - (m.width % 2));
    const evenH = Math.max(2, m.height - (m.height % 2));
    const { outW, outH } = computeOutputSize(evenW, evenH, options.maxWidth);
    const rtpOut = `rtp://127.0.0.1:${options.videoRtpPort}?pkt_size=1200`;

    const useDdagrab = !forceGdiGrab && this.capabilities.hasDdagrab;
    const inputArgs = useDdagrab
      ? [
          "-hide_banner",
          "-loglevel",
          "error",
          "-init_hw_device",
          "d3d11va",
          "-filter_complex",
          `ddagrab=output_idx=${m.index}:framerate=${fps}:draw_mouse=1,hwdownload,format=bgra,scale=${outW}:${outH},format=yuv420p`,
        ]
      : [
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "gdigrab",
          "-framerate",
          String(fps),
          "-offset_x",
          String(m.left),
          "-offset_y",
          String(m.top),
          "-video_size",
          `${evenW}x${evenH}`,
          "-draw_mouse",
          "1",
          "-i",
          "desktop",
          ...(outW !== evenW || outH !== evenH ? ["-vf", `scale=${outW}:${outH}`] : []),
          "-pix_fmt",
          "yuv420p",
        ];

    if (encoderMode === "vp8") {
      return [
        ...inputArgs,
        "-c:v",
        "libvpx",
        "-deadline",
        "realtime",
        "-cpu-used",
        "10",
        "-threads",
        "8",
        "-slices",
        "4",
        "-lag-in-frames",
        "0",
        "-auto-alt-ref",
        "0",
        "-static-thresh",
        "0",
        "-error-resilient",
        "1",
        "-qmin",
        "10",
        "-qmax",
        "56",
        "-b:v",
        bitrate,
        "-maxrate",
        bitrate,
        "-bufsize",
        halfBitrate,
        "-g",
        String(gop),
        "-payload_type",
        "96",
        "-f",
        "rtp",
        rtpOut,
      ];
    }

    if (encoderMode === "nvenc" && this.capabilities.hasNvenc) {
      return [
        ...inputArgs,
        "-c:v",
        "h264_nvenc",
        "-preset",
        "p1",
        "-tune",
        "ll",
        "-profile:v",
        "main",
        "-bf",
        "0",
        "-rc",
        "vbr",
        "-b:v",
        bitrate,
        "-maxrate",
        bitrate,
        "-bufsize",
        bitrate,
        "-g",
        String(gop),
        "-forced-idr",
        "1",
        "-bsf:v",
        "dump_extra=freq=keyframe,filter_units=remove_types=6",
        "-payload_type",
        "96",
        "-f",
        "rtp",
        rtpOut,
      ];
    }

    // Safari-safe x264: single-NALU slices <=1100B (no FU-A fragmentation), inline SPS/PPS on every IDR, zero SEI
    return [
      ...inputArgs,
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-tune",
      "zerolatency",
      "-profile:v",
      "baseline",
      "-bf",
      "0",
      "-b:v",
      bitrate,
      "-maxrate",
      bitrate,
      "-bufsize",
      bitrate,
      "-g",
      String(gop),
      "-x264-params",
      "repeat-headers=1:scenecut=0:slice-max-size=1100",
      "-bsf:v",
      "filter_units=remove_types=6",
      "-payload_type",
      "96",
      "-f",
      "rtp",
      rtpOut,
    ];
  }
}

function computeOutputSize(width: number, height: number, maxWidth?: number): { outW: number; outH: number } {
  const evenW = Math.max(2, width - (width % 2));
  const evenH = Math.max(2, height - (height % 2));
  if (!maxWidth || maxWidth <= 0 || evenW <= maxWidth) {
    return { outW: evenW, outH: evenH };
  }
  const scaledW = Math.max(2, maxWidth - (maxWidth % 2));
  const scaledH = Math.max(2, Math.round((evenH * scaledW) / evenW) & ~1);
  return { outW: scaledW, outH: scaledH };
}
