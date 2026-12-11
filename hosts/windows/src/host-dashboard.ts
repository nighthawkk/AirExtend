import type { MonitorInfo } from "@airextend/protocol";
import type { CaptureCapabilities } from "./ffmpeg-pipeline.js";
import type { NetworkEndpoint } from "./network.js";
import type { VirtualDisplayStatus } from "./virtual-display.js";

export interface DashboardRenderData {
  hostName: string;
  port: number;
  endpoints: Array<NetworkEndpoint & { qrSvg: string; tvUrl: string; tvQrSvg: string }>;
  monitors: MonitorInfo[];
  vdd: VirtualDisplayStatus;
  capabilities: CaptureCapabilities;
  pinRequired: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderHostDashboardHtml(data: DashboardRenderData): string {
  const hasExtendedMonitor = data.monitors.some((m) => m.virtual || !m.primary);
  const hasFfmpeg = Boolean(data.capabilities.ffmpegPath);
  const hasAudio = Boolean(data.capabilities.hasPyAudioWPatch);
  const hasNetwork = data.endpoints.length > 0;

  const endpointCards = data.endpoints
    .map(
      (ep, idx) => `
      <div class="card endpoint">
        <div class="qr-box">
          <div id="qr-std-${idx}" class="qr">${ep.qrSvg}</div>
          <div id="qr-tv-${idx}" class="qr hidden">${ep.tvQrSvg}</div>
        </div>
        <div class="ep-info">
          <span class="badge">${escapeHtml(ep.label)}</span>
          <h3 id="url-${idx}">${escapeHtml(ep.url)}</h3>
          <p class="muted">Interface: ${escapeHtml(ep.interfaceName)}</p>
          <div class="ep-actions">
            <button type="button" onclick="copyUrl('${escapeHtml(ep.url)}', this)">Copy URL</button>
            <button type="button" onclick="toggleTvQr(${idx}, '${escapeHtml(ep.url)}', '${escapeHtml(ep.tvUrl)}', this)">Show Android TV QR</button>
            <a class="btn-link" href="${escapeHtml(ep.url)}" target="_blank" rel="noopener">Open Client</a>
          </div>
        </div>
      </div>`
    )
    .join("");

  const monitorRows = data.monitors
    .map(
      (m) => `
      <tr>
        <td><code>${escapeHtml(m.id)}</code></td>
        <td>${escapeHtml(m.name)}</td>
        <td>${m.width} × ${m.height} @ (${m.left}, ${m.top})</td>
        <td>${m.primary ? "Primary" : m.virtual ? "Virtual Extended ★" : "Physical"}</td>
      </tr>`
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>AirExtend Host — ${escapeHtml(data.hostName)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, sans-serif; background: #090b10; color: #f8fafc; padding: 28px; }
    .wrap { max-width: 1020px; margin: 0 auto; display: grid; gap: 20px; }
    h1, h2, h3 { margin: 0; }
    .muted { color: #94a3b8; font-size: 13px; margin: 6px 0 0; }
    .card { background: #111827; border: 1px solid rgba(148,163,184,0.2); border-radius: 16px; padding: 20px; }
    .hero { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px; }
    .actions-bar { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
    button, .btn-link {
      background: #1e293b; color: #f8fafc; border: 1px solid rgba(148,163,184,0.3);
      border-radius: 10px; padding: 9px 14px; font-size: 13px; font-weight: 600; cursor: pointer;
      text-decoration: none; display: inline-flex; align-items: center; gap: 6px;
    }
    button:hover, .btn-link:hover { border-color: #38bdf8; }
    button.primary { background: linear-gradient(135deg, #38bdf8, #6366f1); border: none; color: #fff; }
    .checklist { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-top: 14px; }
    .check-item { background: #0f172a; border: 1px solid rgba(148,163,184,0.16); border-radius: 12px; padding: 12px; font-size: 13px; }
    .check-item strong { display: block; margin-top: 6px; font-size: 14px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(400px, 1fr)); gap: 16px; }
    .endpoint { display: flex; gap: 16px; align-items: center; }
    .qr { background: #fff; padding: 8px; border-radius: 12px; flex-shrink: 0; line-height: 0; }
    .qr.hidden { display: none; }
    .qr svg { width: 138px; height: 138px; }
    .ep-info { min-width: 0; }
    .ep-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    .badge { display: inline-block; font-size: 11px; padding: 3px 9px; border-radius: 999px; background: rgba(56,189,248,0.16); color: #7dd3fc; }
    .badge.warn { background: rgba(245,158,11,0.18); color: #fcd34d; }
    .badge.ok { background: rgba(34,197,94,0.18); color: #86efac; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid rgba(148,163,184,0.15); }
    code { background: #0f172a; padding: 2px 6px; border-radius: 6px; font-size: 12px; }
    #action-msg { margin-top: 10px; font-size: 13px; color: #7dd3fc; min-height: 18px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="hero">
        <div>
          <h1>AirExtend Host — ${escapeHtml(data.hostName)}</h1>
          <p class="muted">Wireless Secondary Monitor for iPad, iPhone, Android, Android TV &amp; Laptops · Port ${data.port} · PIN: <code>${data.pinRequired ? "Enabled" : "None"}</code></p>
        </div>
        <a class="btn-link" href="/" target="_blank" rel="noopener">Test Client Locally</a>
      </div>

      <div class="checklist">
        <div class="check-item">
          <span class="badge ${hasFfmpeg ? "ok" : "warn"}">${hasFfmpeg ? "READY" : "MISSING"}</span>
          <strong>Video Capture</strong>
          <p class="muted">${escapeHtml(data.capabilities.preferredEncoderName)}</p>
        </div>
        <div class="check-item">
          <span class="badge ${hasExtendedMonitor ? "ok" : "warn"}">${hasExtendedMonitor ? "READY" : "1 SCREEN"}</span>
          <strong>Extended Display</strong>
          <p class="muted">${hasExtendedMonitor ? "Secondary monitor active" : "Enable 2nd screen in Display Settings"}</p>
        </div>
        <div class="check-item">
          <span class="badge ${hasAudio ? "ok" : "warn"}">${hasAudio ? "READY" : "MISSING"}</span>
          <strong>System Audio</strong>
          <p class="muted">${hasAudio ? "WASAPI Loopback → Opus" : "Run Install-AirExtend.bat"}</p>
        </div>
        <div class="check-item">
          <span class="badge ${hasNetwork ? "ok" : "warn"}">${hasNetwork ? "READY" : "OFFLINE"}</span>
          <strong>Wi-Fi / Hotspot</strong>
          <p class="muted">${hasNetwork ? `${data.endpoints.length} reachable address(es)` : "Connect Wi-Fi or Hotspot"}</p>
        </div>
      </div>

      <div class="actions-bar">
        <button type="button" class="primary" onclick="runAction('open-display-settings')">Open Windows Display Settings</button>
        <button type="button" onclick="runAction('open-vdd')">Launch Virtual Display Control</button>
        <button type="button" onclick="runAction('create-shortcut')">Create Desktop Shortcut</button>
        <button type="button" onclick="location.reload()">Refresh Status</button>
      </div>
      <div id="action-msg"></div>
    </div>

    <div class="grid">
      ${endpointCards || '<div class="card"><p>No LAN/Hotspot IPv4 interface detected. Connect Wi-Fi or turn on Windows Mobile Hotspot.</p></div>'}
    </div>

    <div class="card">
      <h2>Detected Windows Displays</h2>
      <p class="muted">Virtual Display Driver: ${
        data.vdd.installed
          ? `<span class="badge ok">Installed (${escapeHtml(data.vdd.drivers.join(", "))})</span>`
          : `<span class="badge warn">Not detected — double-click <code>Install-AirExtend.bat</code></span>`
      }</p>
      <table>
        <thead><tr><th>ID</th><th>Name</th><th>Geometry</th><th>Role</th></tr></thead>
        <tbody>${monitorRows}</tbody>
      </table>
      <p class="muted" style="margin-top: 14px;"><strong>Audio Tip:</strong> Sound plays on your PC’s default speaker and streams to your iPad/phone/TV at the same time. To hear audio <em>only</em> on your iPad/TV, mute your physical speaker knob or switch Windows output to an unused virtual output before connecting.</p>
    </div>
  </div>

  <script>
    async function runAction(name) {
      const msg = document.getElementById('action-msg');
      msg.textContent = 'Running ' + name + '...';
      try {
        const res = await fetch('/api/action/' + name, { method: 'POST' });
        const json = await res.json();
        msg.textContent = json.message || (json.ok ? 'Done' : 'Failed');
      } catch (err) {
        msg.textContent = 'Request failed: ' + err;
      }
    }
    function copyUrl(url, btn) {
      navigator.clipboard?.writeText(url).then(() => {
        const prev = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = prev; }, 1500);
      });
    }
    function toggleTvQr(idx, stdUrl, tvUrl, btn) {
      const stdEl = document.getElementById('qr-std-' + idx);
      const tvEl = document.getElementById('qr-tv-' + idx);
      const urlEl = document.getElementById('url-' + idx);
      const showingTv = !tvEl.classList.contains('hidden');
      if (showingTv) {
        tvEl.classList.add('hidden');
        stdEl.classList.remove('hidden');
        urlEl.textContent = stdUrl;
        btn.textContent = 'Show Android TV QR';
      } else {
        stdEl.classList.add('hidden');
        tvEl.classList.remove('hidden');
        urlEl.textContent = tvUrl;
        btn.textContent = 'Show Standard QR';
      }
    }
  </script>
</body>
</html>`;
}
