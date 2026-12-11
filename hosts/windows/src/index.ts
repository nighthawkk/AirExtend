import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSignalingMessage, type MonitorInfo } from "@airextend/protocol";
import { WebSocketServer, type WebSocket } from "ws";
import { WindowsMediaPipeline, probeCaptureCapabilities } from "./ffmpeg-pipeline.js";
import { renderHostDashboardHtml } from "./host-dashboard.js";
import { WindowsInputInjector } from "./input-injector.js";
import { enumerateMonitors, getVirtualDesktopBounds } from "./monitors.js";
import { getReachableEndpoints, renderQrSvg, renderQrTerminal } from "./network.js";
import { detectVirtualDisplayDrivers } from "./virtual-display.js";
import { WindowsWebRtcSession } from "./webrtc-session.js";

export interface HostServerOptions {
  port?: number;
  pin?: string;
  startMediaPipeline?: boolean;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_CLIENT_DIST_DIR = path.resolve(__dirname, "..", "..", "..", "packages", "web-client", "dist");
const REPO_ROOT_DIR = path.resolve(__dirname, "..", "..", "..");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
};

export function createAirExtendServer(options: HostServerOptions = {}) {
  const port = options.port ?? Number(process.env.PORT || 8787);
  const requiredPin = options.pin ?? process.env.AIREXTEND_PIN ?? process.env.PADBRIDGE_PIN ?? "";
  const capabilities = probeCaptureCapabilities();
  const inputInjector = new WindowsInputInjector(getVirtualDesktopBounds);

  const server = http.createServer(async (req, res) => {
    await handleHttpRequest(req, res, port, requiredPin, capabilities);
  });

  const wss = new WebSocketServer({ server, path: "/ws" });
  const sessions = new Set<WindowsWebRtcSession>();

  wss.on("connection", (ws: WebSocket) => {
    const pipeline = new WindowsMediaPipeline(capabilities);
    let currentMonitors = enumerateMonitors();
    const defaultMonitor = pickDefaultMonitor(currentMonitors);

    const session = new WindowsWebRtcSession(defaultMonitor, pipeline, inputInjector, {
      onIceCandidate: (candidate) => {
        sendWs(ws, { type: "ice-candidate", candidate });
      },
      onStats: (stats) => {
        sendWs(ws, { type: "host-stats", ...stats });
      },
      onError: (code, message) => {
        sendWs(ws, { type: "error", code, message });
      },
    });
    sessions.add(session);

    ws.on("message", async (raw) => {
      const msg = parseSignalingMessage(raw.toString("utf8"));
      if (!msg) return;

      if (msg.type === "hello") {
        if (requiredPin && msg.pin !== requiredPin) {
          sendWs(ws, {
            type: "error",
            code: "INVALID_PIN",
            message: "Invalid or missing pairing PIN.",
          });
          return;
        }
        currentMonitors = enumerateMonitors();
        const active = pickDefaultMonitor(currentMonitors);
        sendWs(ws, {
          type: "welcome",
          hostName: os.hostname(),
          platform: "windows",
          monitors: currentMonitors,
          activeMonitorId: active.id,
          audioAvailable: Boolean(capabilities.ffmpegPath && capabilities.hasPyAudioWPatch),
          encoderName: capabilities.preferredEncoderName,
          requiresPin: Boolean(requiredPin),
        });
      } else if (msg.type === "start-stream") {
        currentMonitors = enumerateMonitors();
        const target =
          currentMonitors.find((m) => m.id === msg.monitorId) ?? pickDefaultMonitor(currentMonitors);
        try {
          const answerSdp = await session.acceptOffer({
            offer: msg.offer,
            monitor: target,
            fps: msg.fps,
            bitrateKbps: msg.bitrateKbps,
            audioEnabled: msg.audioEnabled,
            encoder: msg.encoder,
            maxWidth: msg.maxWidth,
            startMediaPipeline: options.startMediaPipeline,
          });
          sendWs(ws, { type: "answer", sdp: answerSdp });
        } catch (err) {
          sendWs(ws, {
            type: "error",
            code: "WEBRTC_NEGOTIATION_FAILED",
            message: err instanceof Error ? err.message : String(err),
          });
        }
      } else if (msg.type === "ice-candidate") {
        await session.addIceCandidate(msg.candidate);
      } else if (msg.type === "switch-monitor") {
        currentMonitors = enumerateMonitors();
        const target = currentMonitors.find((m) => m.id === msg.monitorId);
        if (target) {
          await session.switchMonitor(target);
        }
      } else if (msg.type === "restart-video") {
        session.restartVideo();
      }
    });

    ws.on("close", () => {
      session.close();
      sessions.delete(session);
    });
  });

  return {
    server,
    wss,
    start: async () => {
      await new Promise<void>((resolve) => server.listen(port, "0.0.0.0", resolve));
      const address = server.address();
      const actualPort = typeof address === "object" && address ? address.port : port;
      return actualPort;
    },
    stop: async () => {
      for (const s of sessions) s.close();
      sessions.clear();
      wss.clients.forEach((c) => c.terminate());
      wss.close();
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

export const createPadBridgeServer = createAirExtendServer;

function pickDefaultMonitor(monitors: MonitorInfo[]): MonitorInfo {
  const virtual = monitors.find((m) => m.virtual);
  if (virtual) return virtual;
  const secondary = monitors.find((m) => !m.primary);
  if (secondary) return secondary;
  return (
    monitors[0] ?? {
      id: "DISPLAY1",
      index: 0,
      name: "Default Display",
      primary: true,
      virtual: false,
      left: 0,
      top: 0,
      width: 1920,
      height: 1080,
    }
  );
}

function sendWs(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function isLoopbackRequest(req: IncomingMessage): boolean {
  const remote = req.socket.remoteAddress ?? "";
  return remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
}

function findVddControlExe(): string | null {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return null;
  const pkgsDir = path.join(localAppData, "Microsoft", "WinGet", "Packages");
  if (!fs.existsSync(pkgsDir)) return null;
  try {
    for (const entry of fs.readdirSync(pkgsDir)) {
      if (entry.startsWith("VirtualDrivers.")) {
        const candidate = path.join(pkgsDir, entry, "VDD Control.exe");
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function handleDashboardAction(action: string, res: ServerResponse): Promise<void> {
  const sendJson = (status: number, body: { ok: boolean; message: string }) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  };

  if (process.platform !== "win32") {
    sendJson(400, { ok: false, message: "Actions are only supported on Windows." });
    return;
  }

  if (action === "open-display-settings") {
    spawn("cmd.exe", ["/c", "start", "ms-settings:display"], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    sendJson(200, { ok: true, message: "Opened Windows Display Settings." });
    return;
  }

  if (action === "open-vdd") {
    const exePath = findVddControlExe();
    if (!exePath) {
      sendJson(404, {
        ok: false,
        message: "VDD Control.exe not found. Double-click Install-AirExtend.bat first.",
      });
      return;
    }
    const escaped = exePath.replace(/'/g, "''");
    spawn("powershell.exe", ["-NoProfile", "-Command", `Start-Process -FilePath '${escaped}' -Verb RunAs`], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    }).unref();
    sendJson(200, { ok: true, message: "Launched Virtual Display Driver Control (approve UAC if prompted)." });
    return;
  }

  if (action === "create-shortcut") {
    const scriptPath = path.join(REPO_ROOT_DIR, "scripts", "install-windows.ps1");
    if (!fs.existsSync(scriptPath)) {
      sendJson(404, { ok: false, message: "scripts/install-windows.ps1 not found." });
      return;
    }
    execFile(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath, "-ShortcutOnly"],
      { timeout: 10000 },
      (err) => {
        if (err) {
          sendJson(500, { ok: false, message: `Shortcut creation failed: ${err.message}` });
        } else {
          sendJson(200, { ok: true, message: "Desktop shortcut AirExtend.lnk created." });
        }
      }
    );
    return;
  }

  sendJson(404, { ok: false, message: `Unknown action: ${action}` });
}

async function handleHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  port: number,
  requiredPin: string,
  capabilities: ReturnType<typeof probeCaptureCapabilities>
): Promise<void> {
  const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
  const pathname = decodeURIComponent(reqUrl.pathname);

  if (req.method === "POST" && pathname.startsWith("/api/action/")) {
    if (!isLoopbackRequest(req)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, message: "Dashboard actions are restricted to localhost." }));
      return;
    }
    const action = pathname.slice("/api/action/".length);
    await handleDashboardAction(action, res);
    return;
  }

  if (pathname === "/api/monitors") {
    const monitors = enumerateMonitors();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ monitors, virtualDesktop: getVirtualDesktopBounds() }));
    return;
  }

  if (pathname === "/api/status") {
    const monitors = enumerateMonitors();
    const vdd = detectVirtualDisplayDrivers(monitors.map((m) => m.name));
    const endpoints = getReachableEndpoints(port);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        hostName: os.hostname(),
        platform: "windows",
        port,
        pinRequired: Boolean(requiredPin),
        monitors,
        vdd,
        capabilities,
        endpoints,
      })
    );
    return;
  }

  if (pathname === "/host") {
    const monitors = enumerateMonitors();
    const vdd = detectVirtualDisplayDrivers(monitors.map((m) => m.name));
    const rawEndpoints = getReachableEndpoints(port);
    const endpoints = await Promise.all(
      rawEndpoints.map(async (ep) => {
        const tvUrl = `${ep.url}/?preset=tv&autoconnect=1`;
        return {
          ...ep,
          qrSvg: await renderQrSvg(ep.url),
          tvUrl,
          tvQrSvg: await renderQrSvg(tvUrl),
        };
      })
    );
    const html = renderHostDashboardHtml({
      hostName: os.hostname(),
      port,
      endpoints,
      monitors,
      vdd,
      capabilities,
      pinRequired: Boolean(requiredPin),
    });
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
    return;
  }

  // Serve built AirExtend web client static files
  const safePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolved = path.resolve(WEB_CLIENT_DIST_DIR, safePath);
  if (!resolved.startsWith(WEB_CLIENT_DIST_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  const targetFile = fs.existsSync(resolved) && fs.statSync(resolved).isFile()
    ? resolved
    : path.join(WEB_CLIENT_DIST_DIR, "index.html");

  if (!fs.existsSync(targetFile)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("AirExtend web client dist not built. Run: npm run build --workspace=packages/web-client");
    return;
  }

  const ext = path.extname(targetFile).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream",
    "Cache-Control": "no-cache",
  });
  fs.createReadStream(targetFile).pipe(res);
}

function parseCliArgs(argv: string[]): HostServerOptions {
  const opts: HostServerOptions = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--port" && argv[i + 1]) {
      opts.port = Number(argv[++i]);
    } else if (argv[i] === "--pin" && argv[i + 1]) {
      opts.pin = argv[++i];
    }
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cli = parseCliArgs(process.argv.slice(2));
  const app = createAirExtendServer(cli);
  app.start().then(async (port) => {
    const endpoints = getReachableEndpoints(port);
    const monitors = enumerateMonitors();
    const vdd = detectVirtualDisplayDrivers(monitors.map((m) => m.name));
    console.log(`\n=== AirExtend Windows Host running on port ${port} ===`);
    console.log(`Host Dashboard: http://127.0.0.1:${port}/host`);
    console.log(`Monitors (${monitors.length}): ${monitors.map((m) => `${m.id} ${m.width}x${m.height}`).join(", ")}`);
    console.log(`Virtual Display Driver: ${vdd.installed ? vdd.drivers.join(", ") : "Not detected (run Install-AirExtend.bat)"}`);
    for (const ep of endpoints) {
      console.log(`  [${ep.label}] ${ep.url}`);
    }
    if (endpoints[0]) {
      console.log("\nScan this QR on your iPad, iPhone, Android, or Android TV:");
      console.log(await renderQrTerminal(endpoints[0].url));
    }
  });
}
