// AirExtend Interactive Live Features Demo
// Pure client-side simulation mirroring the real Host Dashboard & WebRTC Receiver HUD.

const PRESETS = {
  tablet: {
    label: "Wireless iPad / Tablet",
    shortName: "Tablet",
    resLabel: "1920 × 1080 · Touch",
    inputMode: "touch",
    encoder: "vp8",
    fps: 60,
    res: "1280",
    urlSuffix: "/",
    baseRtt: 5.2,
  },
  phone: {
    label: "iPhone / Android Phone",
    shortName: "Phone",
    resLabel: "1170 × 2532 · Trackpad",
    inputMode: "trackpad",
    encoder: "vp8",
    fps: 60,
    res: "1280",
    urlSuffix: "/?preset=phone",
    baseRtt: 6.1,
  },
  tv: {
    label: "Android TV / Smart TV",
    shortName: "Android TV",
    resLabel: "1920 × 1080 · View Only",
    inputMode: "view",
    encoder: "nvenc",
    fps: 60,
    res: "1600",
    urlSuffix: "/?preset=tv&autoconnect=1",
    baseRtt: 7.4,
  },
  laptop: {
    label: "Laptop / Desktop Browser",
    shortName: "Laptop",
    resLabel: "1920 × 1080 · Mouse + KB",
    inputMode: "touch",
    encoder: "vp8",
    fps: 60,
    res: "0",
    urlSuffix: "/?preset=laptop",
    baseRtt: 4.5,
  },
};

const INITIAL_WINDOWS = [
  {
    id: "editor",
    title: "webrtc-session.ts — Editor",
    x: 4,
    y: 4,
    w: 62,
    h: 48,
    z: 2,
  },
  {
    id: "audio",
    title: "WASAPI Audio → Opus 48kHz",
    x: 34,
    y: 55,
    w: 62,
    h: 41,
    z: 3,
  },
  {
    id: "pad",
    title: "Touch & Stylus Pad (SendInput)",
    x: 108,
    y: 23,
    w: 84,
    h: 70,
    z: 4,
  },
];

const state = {
  preset: "tablet",
  topology: "extended", // "extended" | "mirror"
  targetMonitor: "DISPLAY12",
  connected: true,
  hudCollapsed: false,
  inputMode: "touch", // "touch" | "trackpad" | "view"
  audioOn: true,
  kbOpen: false,
  encoder: "vp8",
  fpsSetting: 60,
  resSetting: "1280",
  zCounter: 10,
  focusedWinId: "pad",
  codeText: `// AirExtend WebRTC Track Sync\nvideoTrack.sync(rtpHeader);\naudioLoopback.pipe("opus@48kHz");\n// Edit or drag this window ->`,
  windows: INITIAL_WINDOWS.map((w) => ({ ...w })),
  rxPkts: 1420,
  decPkts: 1420,
  aRxPkts: 480,
  telemetryHistory: [],
  autoDemoRunning: false,
  autoDemoTimer: null,
  tvHideTimer: null,
  audioPlaying: false,
  audioCtx: null,
  audioGain: null,
  audioAnalyser: null,
  audioTimer: null,
  padStrokes: [],
};

// DOM References
const $ = (id) => document.getElementById(id);
const worldPrimary = $("world-primary");
const worldSecondary = $("world-secondary");
const screenPrimary = $("screen-primary");
const screenSecondary = $("screen-secondary");
const receiverBezel = $("receiver-bezel");
const receiverTitle = $("receiver-title");
const receiverResLabel = $("receiver-res-label");
const secondaryWm = $("secondary-wm");
const receiverTaskbarMode = $("receiver-taskbar-mode");
const receiverTaskbarId = $("receiver-taskbar-id");
const presetUrlPreview = $("preset-url-preview");
const deskStatusLabel = $("desk-status-label");
const bridgeBadge = $("bridge-badge");
const bridgeLine = $("bridge-line");
const bridgeSub = $("bridge-sub");
const clientHud = $("client-hud");
const hudCollapseBtn = $("hud-collapse-btn");
const hudStats = $("hud-stats");
const hudMonitorSelect = $("hud-monitor-select");
const hudModeBtn = $("hud-mode-btn");
const hudAudioBtn = $("hud-audio-btn");
const hudKbBtn = $("hud-kb-btn");
const hudRefreshBtn = $("hud-refresh-btn");
const hudDisconnectBtn = $("hud-disconnect-btn");
const trackpadOverlay = $("trackpad-overlay");
const cursorDot = $("cursor-dot");
const virtualKb = $("virtual-kb");
const receiverToast = $("receiver-toast");
const connectOverlay = $("connect-overlay");
const packetLog = $("packet-log");
const telemetryCanvas = $("telemetry-canvas");
const telSummary = $("tel-summary");
const topologyBtn = $("topology-btn");
const autoDemoBtn = $("auto-demo-btn");
const resetDeskBtn = $("reset-desk-btn");

const windowRefs = {
  primary: new Map(),
  secondary: new Map(),
};

let toastTimer = null;
function showToast(msg) {
  receiverToast.textContent = msg;
  receiverToast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => receiverToast.classList.add("hidden"), 2000);
}

function logPacket(tag, detail) {
  const now = new Date();
  const ts = now.toTimeString().slice(0, 8);
  const line = document.createElement("div");
  line.className = "pkt-line";
  const tagSpan = document.createElement("span");
  tagSpan.className = "pkt-tag";
  tagSpan.textContent = `[${ts}] ${tag}`;
  line.appendChild(tagSpan);
  line.appendChild(document.createTextNode(`  ${detail}`));
  packetLog.prepend(line);
  packetLog.scrollTop = 0;
  while (packetLog.children.length > 26) {
    packetLog.removeChild(packetLog.lastChild);
  }
}

function buildWindowElement(winDef, surfaceName) {
  const card = document.createElement("div");
  card.className = "win-card";
  card.dataset.winId = winDef.id;
  card.dataset.surface = surfaceName;

  const titlebar = document.createElement("div");
  titlebar.className = "win-titlebar";
  const left = document.createElement("div");
  left.className = "win-title-left";
  const dots = document.createElement("div");
  dots.className = "win-dots";
  dots.innerHTML = "<span></span><span></span><span></span>";
  const titleSpan = document.createElement("span");
  titleSpan.textContent = winDef.title;
  left.append(dots, titleSpan);
  titlebar.appendChild(left);

  titlebar.addEventListener("pointerdown", (ev) => startWindowDrag(ev, winDef.id, surfaceName));
  card.addEventListener("pointerdown", () => {
    focusWindow(winDef.id);
  });

  const body = document.createElement("div");
  body.className = "win-body";

  if (winDef.id === "editor") {
    const textarea = document.createElement("textarea");
    textarea.className = "code-input";
    textarea.spellcheck = false;
    textarea.value = state.codeText;
    textarea.addEventListener("input", () => {
      stopAutoDemoIfUserInteracts();
      state.codeText = textarea.value;
      syncEditorText(surfaceName);
      logPacket("0x02 KEY", `Editor buffer synced (${state.codeText.length} chars)`);
    });
    body.appendChild(textarea);
  } else if (winDef.id === "audio") {
    const row = document.createElement("div");
    row.className = "audio-row";
    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "audio-play-btn";
    playBtn.textContent = "▶ Play Chill Loop";
    playBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      stopAutoDemoIfUserInteracts();
      toggleAudioLoop();
    });

    const routeBadge = document.createElement("span");
    routeBadge.className = "badge ok audio-route-badge";
    routeBadge.textContent = "PC + Receiver";
    row.append(playBtn, routeBadge);

    const viz = document.createElement("canvas");
    viz.className = "audio-viz";
    viz.width = 240;
    viz.height = 58;

    const meta = document.createElement("div");
    meta.className = "audio-meta";
    meta.innerHTML = `<span>WASAPI 48kHz</span><span class="audio-freq-lbl">Idle · Click Play</span>`;

    body.append(row, viz, meta);
  } else if (winDef.id === "pad") {
    const toolbar = document.createElement("div");
    toolbar.className = "pad-toolbar";
    const hint = document.createElement("span");
    hint.textContent = "Draw on either screen";
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "pad-clear-btn";
    clearBtn.textContent = "Clear";
    clearBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      stopAutoDemoIfUserInteracts();
      clearPadCanvases();
      logPacket("0x04 TOUCH", "Pad canvas cleared");
    });
    toolbar.append(hint, clearBtn);

    const canvas = document.createElement("canvas");
    canvas.className = "stylus-canvas";
    canvas.width = 320;
    canvas.height = 140;
    setupStylusCanvas(canvas, surfaceName);

    body.append(toolbar, canvas);
  }

  card.append(titlebar, body);
  return card;
}

function createAllWindows() {
  worldPrimary.replaceChildren();
  worldSecondary.replaceChildren();
  windowRefs.primary.clear();
  windowRefs.secondary.clear();

  for (const winDef of state.windows) {
    const pEl = buildWindowElement(winDef, "primary");
    const sEl = buildWindowElement(winDef, "secondary");
    worldPrimary.appendChild(pEl);
    worldSecondary.appendChild(sEl);
    windowRefs.primary.set(winDef.id, pEl);
    windowRefs.secondary.set(winDef.id, sEl);
  }
  syncWindowPositions();
  seedInitialPadDrawing();
}

function focusWindow(winId) {
  state.focusedWinId = winId;
  state.zCounter += 1;
  const win = state.windows.find((w) => w.id === winId);
  if (win) win.z = state.zCounter;
  syncWindowPositions();
}

function isSecondaryShowingDisplay1() {
  return state.topology === "mirror" || state.targetMonitor === "DISPLAY1";
}

function syncWindowPositions() {
  const mirrorDisplay1 = isSecondaryShowingDisplay1();
  for (const win of state.windows) {
    const pEl = windowRefs.primary.get(win.id);
    const sEl = windowRefs.secondary.get(win.id);
    if (pEl) {
      pEl.style.left = `${win.x}%`;
      pEl.style.top = `${win.y}%`;
      pEl.style.width = `${win.w}%`;
      pEl.style.height = `${win.h}%`;
      pEl.style.zIndex = String(win.z);
      pEl.classList.toggle("focused", win.id === state.focusedWinId);
    }
    if (sEl) {
      const secX = mirrorDisplay1 ? win.x : win.x - 100;
      sEl.style.left = `${secX}%`;
      sEl.style.top = `${win.y}%`;
      sEl.style.width = `${win.w}%`;
      sEl.style.height = `${win.h}%`;
      sEl.style.zIndex = String(win.z);
      sEl.classList.toggle("focused", win.id === state.focusedWinId);
    }
  }
}

function syncEditorText(sourceSurface) {
  for (const surf of ["primary", "secondary"]) {
    if (surf === sourceSurface) continue;
    const card = windowRefs[surf].get("editor");
    const ta = card?.querySelector("textarea");
    if (ta && ta.value !== state.codeText) {
      ta.value = state.codeText;
    }
  }
}

function startWindowDrag(ev, winId, surfaceName) {
  if (ev.button !== 0 && ev.pointerType === "mouse") return;
  stopAutoDemoIfUserInteracts();
  ev.preventDefault();
  focusWindow(winId);

  const win = state.windows.find((w) => w.id === winId);
  if (!win) return;

  const container = surfaceName === "primary" ? screenPrimary : screenSecondary;
  const rect = container.getBoundingClientRect();
  const startClientX = ev.clientX;
  const startClientY = ev.clientY;
  const startX = win.x;
  const startY = win.y;
  const titlebar = ev.currentTarget;
  titlebar.setPointerCapture?.(ev.pointerId);

  let lastLog = 0;

  function onMove(moveEv) {
    const dxPct = ((moveEv.clientX - startClientX) / rect.width) * 100;
    const dyPct = ((moveEv.clientY - startClientY) / rect.height) * 100;
    win.x = Math.max(-18, Math.min(182, startX + dxPct));
    win.y = Math.max(0, Math.min(82, startY + dyPct));
    syncWindowPositions();

    const now = performance.now();
    if (now - lastLog > 140) {
      lastLog = now;
      const screenTag = win.x + win.w / 2 >= 100 ? "DISPLAY12" : "DISPLAY1";
      logPacket("WIN_MOVE", `${win.id} -> (${Math.round(win.x)}%, ${Math.round(win.y)}%) [${screenTag}]`);
    }
  }

  function onUp() {
    titlebar.removeEventListener("pointermove", onMove);
    titlebar.removeEventListener("pointerup", onUp);
    titlebar.removeEventListener("pointercancel", onUp);
  }

  titlebar.addEventListener("pointermove", onMove);
  titlebar.addEventListener("pointerup", onUp);
  titlebar.addEventListener("pointercancel", onUp);
}

// Stylus / Touch Pad Drawing (synced across Primary & Secondary canvases)
function setupStylusCanvas(canvas, surfaceName) {
  let drawing = false;
  let prev = null;

  function toNorm(ev) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height)),
    };
  }

  canvas.addEventListener("pointerdown", (ev) => {
    stopAutoDemoIfUserInteracts();
    ev.stopPropagation();
    drawing = true;
    prev = toNorm(ev);
    canvas.setPointerCapture?.(ev.pointerId);
    logPacket("0x04 TOUCH", `DOWN (${Math.round(prev.x * 1920)}, ${Math.round(prev.y * 1080)}) on ${surfaceName}`);
  });

  canvas.addEventListener("pointermove", (ev) => {
    if (!drawing || !prev) return;
    const next = toNorm(ev);
    drawStrokeOnBothCanvases(prev.x, prev.y, next.x, next.y, surfaceName === "secondary" ? "#38bdf8" : "#818cf8");
    prev = next;
  });

  function stopDraw() {
    if (!drawing) return;
    drawing = false;
    prev = null;
  }
  canvas.addEventListener("pointerup", stopDraw);
  canvas.addEventListener("pointercancel", stopDraw);
}

function drawStrokeOnBothCanvases(x1, y1, x2, y2, color = "#38bdf8") {
  for (const surf of ["primary", "secondary"]) {
    const card = windowRefs[surf].get("pad");
    const canvas = card?.querySelector("canvas");
    if (!canvas) continue;
    const ctx = canvas.getContext("2d");
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x1 * canvas.width, y1 * canvas.height);
    ctx.lineTo(x2 * canvas.width, y2 * canvas.height);
    ctx.stroke();
  }
}

function clearPadCanvases() {
  for (const surf of ["primary", "secondary"]) {
    const card = windowRefs[surf].get("pad");
    const canvas = card?.querySelector("canvas");
    if (!canvas) continue;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

function seedInitialPadDrawing() {
  const pts = [
    [0.14, 0.65],
    [0.24, 0.34],
    [0.34, 0.64],
    [0.44, 0.38],
    [0.56, 0.56],
    [0.72, 0.32],
    [0.84, 0.48],
  ];
  for (let i = 1; i < pts.length; i += 1) {
    drawStrokeOnBothCanvases(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], "#38bdf8");
  }
}

// Real Web Audio API Synth Loop
function ensureAudioGraph() {
  if (state.audioCtx) return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  const master = ctx.createGain();
  master.gain.value = state.audioOn ? 0.14 : 0.0;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 1100;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 64;

  filter.connect(master);
  master.connect(analyser);
  analyser.connect(ctx.destination);

  state.audioCtx = ctx;
  state.audioGain = master;
  state.audioAnalyser = analyser;
  state.audioFilter = filter;
}

function playChillChord(freqs) {
  if (!state.audioCtx || !state.audioFilter) return;
  const now = state.audioCtx.currentTime;
  freqs.forEach((freq) => {
    const osc = state.audioCtx.createOscillator();
    const env = state.audioCtx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now);
    env.gain.setValueAtTime(0.001, now);
    env.gain.exponentialRampToValueAtTime(0.25, now + 0.08);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    osc.connect(env);
    env.connect(state.audioFilter);
    osc.start(now);
    osc.stop(now + 1.0);
  });
}

function toggleAudioLoop() {
  ensureAudioGraph();
  if (state.audioCtx && state.audioCtx.state === "suspended") {
    state.audioCtx.resume().catch(() => {});
  }
  state.audioPlaying = !state.audioPlaying;

  if (state.audioPlaying) {
    const chords = [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0], // Am7
      [174.61, 220.0, 261.63, 349.23], // Fmaj7
      [196.0, 246.94, 293.66, 392.0], // G6
    ];
    let step = 0;
    playChillChord(chords[step]);
    state.audioTimer = setInterval(() => {
      if (!state.audioPlaying) return;
      step = (step + 1) % chords.length;
      playChillChord(chords[step]);
    }, 950);
    logPacket("OPUS_AUDIO", "WASAPI loopback streaming 48kHz stereo");
  } else {
    clearInterval(state.audioTimer);
    state.audioTimer = null;
    logPacket("OPUS_AUDIO", "Audio playback paused");
  }
  updateAudioWindowUI();
}

function updateAudioGain() {
  if (state.audioGain && state.audioCtx) {
    const target = state.connected && state.audioOn ? 0.14 : 0.0;
    state.audioGain.gain.setTargetAtTime(target, state.audioCtx.currentTime, 0.04);
  }
  updateAudioWindowUI();
}

function updateAudioWindowUI() {
  for (const surf of ["primary", "secondary"]) {
    const card = windowRefs[surf].get("audio");
    if (!card) continue;
    const btn = card.querySelector(".audio-play-btn");
    const badge = card.querySelector(".audio-route-badge");
    const freqLbl = card.querySelector(".audio-freq-lbl");
    if (btn) btn.textContent = state.audioPlaying ? "⏸ Pause Loop" : "▶ Play Chill Loop";
    if (badge) {
      if (!state.connected) {
        badge.className = "badge warn audio-route-badge";
        badge.textContent = "PC Only";
      } else if (state.audioOn) {
        badge.className = "badge ok audio-route-badge";
        badge.textContent = "PC + Receiver";
      } else {
        badge.className = "badge warn audio-route-badge";
        badge.textContent = "Muted on Receiver";
      }
    }
    if (freqLbl) {
      freqLbl.textContent = state.audioPlaying
        ? state.audioOn
          ? "Active · Opus 96kbps"
          : "Active · Receiver Muted"
        : "Idle · Click Play";
    }
  }
}

function renderAudioVisualizers() {
  const bins = state.audioAnalyser ? new Uint8Array(state.audioAnalyser.frequencyBinCount) : null;
  if (bins && state.audioPlaying) {
    state.audioAnalyser.getByteFrequencyData(bins);
  }

  for (const surf of ["primary", "secondary"]) {
    const card = windowRefs[surf].get("audio");
    const canvas = card?.querySelector(".audio-viz");
    if (!canvas) continue;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const barCount = 24;
    const gap = 3;
    const barW = (canvas.width - gap * (barCount + 1)) / barCount;
    for (let i = 0; i < barCount; i += 1) {
      let amp = 0.08;
      if (state.audioPlaying) {
        const binVal = bins ? bins[i % bins.length] / 255 : 0.4;
        const synthWave = 0.28 + 0.35 * Math.abs(Math.sin(performance.now() * 0.004 + i * 0.5));
        amp = Math.max(binVal, synthWave);
        if (!state.audioOn && surf === "secondary") amp *= 0.25;
      }
      const h = Math.max(4, amp * (canvas.height - 10));
      const x = gap + i * (barW + gap);
      const y = canvas.height - h - 4;
      const grad = ctx.createLinearGradient(0, y, 0, canvas.height);
      grad.addColorStop(0, "#38bdf8");
      grad.addColorStop(1, "#6366f1");
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, barW, h);
    }
  }
  requestAnimationFrame(renderAudioVisualizers);
}

// Device Preset & HUD Controls
function applyPreset(presetKey, userInitiated = false) {
  const cfg = PRESETS[presetKey] || PRESETS.tablet;
  state.preset = presetKey;
  state.inputMode = cfg.inputMode;
  state.encoder = cfg.encoder;
  state.fpsSetting = cfg.fps;
  state.resSetting = cfg.res;

  document.querySelectorAll("[data-preset-btn]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.presetBtn === presetKey);
  });

  receiverBezel.dataset.preset = presetKey;
  receiverTitle.innerHTML = `${cfg.label} · <code>${state.targetMonitor} ★</code>`;
  receiverResLabel.textContent = cfg.resLabel;
  presetUrlPreview.textContent = `http://192.168.1.50:8787${cfg.urlSuffix}`;

  $("conn-preset").value = presetKey;
  $("conn-encoder").value = cfg.encoder;
  $("conn-fps").value = String(cfg.fps);
  $("conn-res").value = cfg.res;

  if (presetKey === "tv") {
    scheduleTvHudAutoHide();
  } else {
    clearTimeout(state.tvHideTimer);
    clientHud.classList.remove("auto-hidden");
  }

  updateHudUI();
  if (userInitiated) {
    logPacket("PRESET", `Switched to ${cfg.shortName} (${cfg.inputMode}, ${cfg.encoder.toUpperCase()})`);
  }
}

function scheduleTvHudAutoHide() {
  clearTimeout(state.tvHideTimer);
  clientHud.classList.remove("auto-hidden");
  if (state.preset !== "tv" || !state.connected) return;
  state.tvHideTimer = setTimeout(() => {
    clientHud.classList.add("auto-hidden");
  }, 4000);
}

function updateHudUI() {
  hudCollapseBtn.textContent = state.hudCollapsed ? "AirExtend ▾" : "Hide ▴";
  const hideItems = state.hudCollapsed;
  [hudMonitorSelect, hudModeBtn, hudAudioBtn, hudKbBtn, hudRefreshBtn, hudDisconnectBtn].forEach(
    (el) => el.classList.toggle("hidden", hideItems)
  );

  hudModeBtn.textContent =
    state.inputMode === "touch"
      ? "Mode: Touch"
      : state.inputMode === "trackpad"
        ? "Mode: Trackpad"
        : "Mode: View Only";
  hudModeBtn.classList.toggle("active", state.inputMode !== "touch");

  hudAudioBtn.textContent = state.audioOn ? "Audio: On" : "Audio: Muted";
  hudAudioBtn.classList.toggle("active", state.audioOn);

  const isTrackpad = state.inputMode === "trackpad" && state.connected;
  trackpadOverlay.classList.toggle("hidden", !isTrackpad);
  cursorDot.classList.toggle("hidden", !isTrackpad);

  virtualKb.classList.toggle("hidden", !state.kbOpen || !state.connected);
  hudKbBtn.classList.toggle("active", state.kbOpen);

  connectOverlay.classList.toggle("hidden", state.connected);
  bridgeLine.classList.toggle("paused", !state.connected);

  const encLabel =
    state.encoder === "vp8" ? "VP8" : state.encoder === "nvenc" ? "NVENC" : "x264";
  bridgeBadge.textContent = state.connected ? `${encLabel} · ${state.fpsSetting}fps` : "Disconnected";
  bridgeSub.textContent = state.connected
    ? `LAN ${PRESETS[state.preset].baseRtt.toFixed(1)}ms · ${state.audioOn ? "Audio" : "Muted"}`
    : "Standby";

  deskStatusLabel.className = state.connected ? "badge ok" : "badge warn";
  deskStatusLabel.textContent = state.connected
    ? `WebRTC Connected · ${encLabel} ${state.fpsSetting}fps · ${state.audioOn ? "Opus Audio" : "Audio Muted"}`
    : "Receiver Disconnected — Click Connect Display";

  const showPrimary = isSecondaryShowingDisplay1();
  secondaryWm.textContent = showPrimary
    ? "DISPLAY1 · Mirrored Desktop"
    : "DISPLAY12 · Wireless Extended";
  receiverTaskbarMode.textContent = showPrimary ? "Mirrored Screen" : "Extended Screen";
  receiverTaskbarId.textContent = showPrimary ? "DISPLAY1" : "DISPLAY12";
  topologyBtn.textContent = state.topology === "extended" ? "Mode: Extended" : "Mode: Mirror";
  topologyBtn.classList.toggle("active", state.topology === "extended");

  // Update Host Checklist Extended Badge
  const dispBadge = $("chk-display-badge");
  const dispDesc = $("chk-display-desc");
  if (dispBadge && dispDesc) {
    dispBadge.textContent = state.topology === "extended" ? "READY" : "MIRROR";
    dispBadge.className = state.topology === "extended" ? "badge ok" : "badge";
    dispDesc.textContent =
      state.topology === "extended"
        ? "Secondary virtual monitor active (DISPLAY12)"
        : "Mirroring Primary Monitor (DISPLAY1)";
  }

  syncWindowPositions();
}

// Trackpad Overlay Interactions
(function setupTrackpadOverlay() {
  let dragging = false;
  function moveDot(ev) {
    const rect = trackpadOverlay.getBoundingClientRect();
    const xPct = Math.max(2, Math.min(98, ((ev.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(4, Math.min(96, ((ev.clientY - rect.top) / rect.height) * 100));
    cursorDot.style.left = `${xPct}%`;
    cursorDot.style.top = `${yPct}%`;
    return { x: Math.round((xPct / 100) * 1920), y: Math.round((yPct / 100) * 1080) };
  }

  trackpadOverlay.addEventListener("pointerdown", (ev) => {
    stopAutoDemoIfUserInteracts();
    dragging = true;
    trackpadOverlay.setPointerCapture?.(ev.pointerId);
    const pt = moveDot(ev);
    logPacket("0x03 MOUSE", `LEFT_DOWN (${pt.x}, ${pt.y})`);
  });

  trackpadOverlay.addEventListener("pointermove", (ev) => {
    if (!dragging && ev.pointerType !== "mouse") return;
    const pt = moveDot(ev);
    if (Math.random() < 0.25) {
      logPacket("0x03 MOUSE", `MOVE (${pt.x}, ${pt.y})`);
    }
  });

  trackpadOverlay.addEventListener("pointerup", () => {
    dragging = false;
  });
})();

screenSecondary.addEventListener("pointermove", () => {
  if (state.preset === "tv") scheduleTvHudAutoHide();
});

screenSecondary.addEventListener("click", (ev) => {
  if (state.preset === "tv") scheduleTvHudAutoHide();
  if (state.inputMode === "view" && state.connected && !ev.target.closest(".client-hud")) {
    showToast("View-Only TV mode (switch Mode in HUD to control)");
  }
});

// HUD Button Listeners
hudCollapseBtn.addEventListener("click", () => {
  state.hudCollapsed = !state.hudCollapsed;
  updateHudUI();
});

hudMonitorSelect.addEventListener("change", () => {
  stopAutoDemoIfUserInteracts();
  state.targetMonitor = hudMonitorSelect.value;
  updateHudUI();
  logPacket("SWITCH_MON", `Streaming ${state.targetMonitor}`);
});

hudModeBtn.addEventListener("click", () => {
  stopAutoDemoIfUserInteracts();
  const order = ["touch", "trackpad", "view"];
  state.inputMode = order[(order.indexOf(state.inputMode) + 1) % order.length];
  updateHudUI();
  logPacket("INPUT_MODE", `Client input mode -> ${state.inputMode.toUpperCase()}`);
});

hudAudioBtn.addEventListener("click", () => {
  stopAutoDemoIfUserInteracts();
  state.audioOn = !state.audioOn;
  updateAudioGain();
  updateHudUI();
  logPacket("AUDIO_CTL", state.audioOn ? "Receiver audio unmuted" : "Receiver audio muted");
});

hudKbBtn.addEventListener("click", () => {
  stopAutoDemoIfUserInteracts();
  state.kbOpen = !state.kbOpen;
  updateHudUI();
});

virtualKb.addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-key]");
  if (!btn) return;
  stopAutoDemoIfUserInteracts();
  const key = btn.dataset.key;
  if (key === "CLOSE") {
    state.kbOpen = false;
    updateHudUI();
    return;
  }
  if (key === "BACKSPACE") {
    state.codeText = state.codeText.slice(0, -1);
    logPacket("0x02 KEY", "KEY_DOWN Backspace (0x08)");
  } else if (key === "ENTER") {
    state.codeText += "\n";
    logPacket("0x02 KEY", "KEY_DOWN Enter (0x0D)");
  } else {
    state.codeText += key;
    logPacket("0x02 KEY", `KEY_DOWN '${key}' (code=${key.charCodeAt(0)})`);
  }
  syncEditorText("virtual-kb");
});

hudRefreshBtn.addEventListener("click", () => {
  stopAutoDemoIfUserInteracts();
  triggerKeyframeFlash();
  logPacket("PLI", "Keyframe requested -> IDR synced in 12ms");
});

function triggerKeyframeFlash() {
  const flash = document.createElement("div");
  flash.className = "keyframe-flash";
  screenSecondary.appendChild(flash);
  setTimeout(() => flash.remove(), 380);
}

hudDisconnectBtn.addEventListener("click", () => {
  stopAutoDemoIfUserInteracts();
  state.connected = false;
  state.kbOpen = false;
  updateAudioGain();
  updateHudUI();
  logPacket("SIGNALING", "PeerConnection closed by receiver");
});

$("connect-display-btn").addEventListener("click", () => {
  state.preset = $("conn-preset").value;
  state.encoder = $("conn-encoder").value;
  state.fpsSetting = Number($("conn-fps").value);
  state.resSetting = $("conn-res").value;
  state.connected = true;
  applyPreset(state.preset, false);
  updateAudioGain();
  updateHudUI();
  triggerKeyframeFlash();
  logPacket("WEBRTC", `Connected ${$("conn-host").value} (${state.encoder.toUpperCase()} @ ${state.fpsSetting}fps)`);
});

// Top Controls
document.querySelectorAll("[data-preset-btn]").forEach((btn) => {
  btn.addEventListener("click", () => {
    stopAutoDemoIfUserInteracts();
    applyPreset(btn.dataset.presetBtn, true);
  });
});

topologyBtn.addEventListener("click", () => {
  stopAutoDemoIfUserInteracts();
  state.topology = state.topology === "extended" ? "mirror" : "extended";
  if (state.topology === "extended") {
    state.targetMonitor = "DISPLAY12";
    hudMonitorSelect.value = "DISPLAY12";
  }
  updateHudUI();
  logPacket("DISPLAY", `Display topology -> ${state.topology.toUpperCase()}`);
});

resetDeskBtn.addEventListener("click", () => {
  stopAutoDemoIfUserInteracts();
  state.windows = INITIAL_WINDOWS.map((w) => ({ ...w }));
  state.topology = "extended";
  state.targetMonitor = "DISPLAY12";
  hudMonitorSelect.value = "DISPLAY12";
  syncWindowPositions();
  clearPadCanvases();
  seedInitialPadDrawing();
  updateHudUI();
  logPacket("DESK", "Workspace windows reset to default positions");
});

// Auto-Demo Choreography
function stopAutoDemoIfUserInteracts() {
  if (!state.autoDemoRunning) return;
  state.autoDemoRunning = false;
  clearInterval(state.autoDemoTimer);
  state.autoDemoTimer = null;
  autoDemoBtn.textContent = "▶ Run Auto-Demo";
}

autoDemoBtn.addEventListener("click", () => {
  if (state.autoDemoRunning) {
    stopAutoDemoIfUserInteracts();
    return;
  }
  state.connected = true;
  state.topology = "extended";
  state.targetMonitor = "DISPLAY12";
  hudMonitorSelect.value = "DISPLAY12";
  state.windows = INITIAL_WINDOWS.map((w) => ({ ...w }));
  applyPreset("tablet", false);
  syncWindowPositions();
  updateHudUI();

  state.autoDemoRunning = true;
  autoDemoBtn.textContent = "⏹ Stop Auto-Demo";
  logPacket("AUTO_DEMO", "Started guided AirExtend showcase");

  const startMs = performance.now();
  const editorWin = state.windows.find((w) => w.id === "editor");

  state.autoDemoTimer = setInterval(() => {
    if (!state.autoDemoRunning) return;
    const elapsed = (performance.now() - startMs) / 1000;

    if (elapsed < 3.2) {
      // Phase 1: Slide Code Editor across screen boundary onto DISPLAY12
      const t = Math.min(1, elapsed / 3.0);
      const ease = 1 - Math.pow(1 - t, 3);
      if (editorWin) {
        editorWin.x = 4 + ease * 104;
        editorWin.y = 4 + ease * 19;
        focusWindow("editor");
      }
    } else if (elapsed < 5.6) {
      // Phase 2: Switch to Trackpad and sweep virtual cursor dot
      if (state.inputMode !== "trackpad") {
        state.inputMode = "trackpad";
        updateHudUI();
        logPacket("0x03 MOUSE", "Trackpad sweep across DISPLAY12");
      }
      const t = (elapsed - 3.2) / 2.4;
      cursorDot.style.left = `${22 + Math.sin(t * Math.PI * 2) * 32 + 25}%`;
      cursorDot.style.top = `${45 + Math.cos(t * Math.PI * 2) * 20}%`;
    } else if (elapsed < 8.0) {
      // Phase 3: Preview Android TV preset
      if (state.preset !== "tv") {
        applyPreset("tv", true);
        triggerKeyframeFlash();
      }
    } else if (elapsed < 10.2) {
      // Phase 4: Slide Editor back cleanly & return to Tablet Touch mode
      if (state.preset !== "tablet") {
        applyPreset("tablet", true);
      }
      const t = Math.min(1, (elapsed - 8.0) / 2.0);
      const ease = 1 - Math.pow(1 - t, 3);
      if (editorWin) {
        editorWin.x = 108 - ease * 104;
        editorWin.y = 23 - ease * 19;
        syncWindowPositions();
      }
    } else {
      stopAutoDemoIfUserInteracts();
      logPacket("AUTO_DEMO", "Showcase complete — try dragging or editing now!");
    }
  }, 32);
});

// Live Telemetry & Sparkline Engine
function tickTelemetry() {
  const cfg = PRESETS[state.preset];
  const jitter = (Math.random() - 0.5) * 1.4;
  const rtt = state.connected ? Math.max(2.6, cfg.baseRtt + jitter) : 0;
  const fps = state.connected
    ? Math.max(28, Math.round(state.fpsSetting - Math.random() * 1.3))
    : 0;

  if (state.connected) {
    state.rxPkts += Math.round(fps * 0.85);
    state.decPkts = state.rxPkts - Math.floor(Math.random() * 2);
    if (state.audioOn) state.aRxPkts += 25;
  }

  hudStats.textContent = state.connected
    ? `${fps} fps · ${rtt.toFixed(0)}ms · rx:${state.rxPkts}`
    : "Disconnected";

  telSummary.textContent = state.connected
    ? `${fps} fps · ${rtt.toFixed(1)} ms RTT · ${state.resSetting === "0" ? "Native" : state.resSetting + "px"}`
    : "Stream Paused";

  state.telemetryHistory.push({ fps, rtt });
  if (state.telemetryHistory.length > 42) state.telemetryHistory.shift();
  drawTelemetrySparkline();
}

function drawTelemetrySparkline() {
  const ctx = telemetryCanvas.getContext("2d");
  const w = telemetryCanvas.width;
  const h = telemetryCanvas.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle horizontal grid lines
  ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
  ctx.lineWidth = 1;
  [0.25, 0.5, 0.75].forEach((f) => {
    ctx.beginPath();
    ctx.moveTo(0, h * f);
    ctx.lineTo(w, h * f);
    ctx.stroke();
  });

  if (state.telemetryHistory.length < 2) return;

  const stepX = w / 41;

  // FPS curve (cyan)
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  state.telemetryHistory.forEach((pt, idx) => {
    const x = idx * stepX;
    const y = h - 10 - (pt.fps / 70) * (h - 22);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // RTT latency curve (indigo)
  ctx.strokeStyle = "#818cf8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  state.telemetryHistory.forEach((pt, idx) => {
    const x = idx * stepX;
    const y = h - 10 - Math.min(1, pt.rtt / 20) * (h - 24);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.fillStyle = "#94a3b8";
  ctx.font = "10.5px system-ui, sans-serif";
  ctx.fillText("Cyan: FPS (60 target)   |   Indigo: Glass Latency (ms)", 10, 15);
}

// Host Dashboard QR Code Renderer & Interactive Actions
const endpoints = [
  {
    stdUrl: "http://192.168.1.50:8787",
    tvUrl: "http://192.168.1.50:8787/?preset=tv&autoconnect=1",
    showingTv: false,
  },
  {
    stdUrl: "http://192.168.137.1:8787",
    tvUrl: "http://192.168.137.1:8787/?preset=tv&autoconnect=1",
    showingTv: false,
  },
];

function createDeterministicQrSvg(seedText) {
  const size = 21;
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  function isFinder(r, c) {
    const inCorner = (rr, cc) => rr >= 0 && rr < 7 && cc >= 0 && cc < 7;
    if (inCorner(r, c) || inCorner(r, c - (size - 7)) || inCorner(r - (size - 7), c)) {
      const lr = r >= size - 7 ? r - (size - 7) : r;
      const lc = c >= size - 7 ? c - (size - 7) : c;
      if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
      if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
      return false;
    }
    return null;
  }

  let rects = "";
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const f = isFinder(r, c);
      let dark = f;
      if (dark === null) {
        const bit = ((hash >>> ((r * 7 + c * 13) % 24)) ^ (r * 3 + c * 5)) & 1;
        dark = bit === 1;
      }
      if (dark) {
        rects += `<rect x="${c + 1}" y="${r + 1}" width="1" height="1" fill="#090b10"/>`;
      }
    }
  }
  return `<svg viewBox="0 0 ${size + 2} ${size + 2}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="QR code for ${seedText}"><rect width="${size + 2}" height="${size + 2}" fill="#ffffff"/>${rects}</svg>`;
}

function renderHostEndpoints() {
  endpoints.forEach((ep, idx) => {
    const url = ep.showingTv ? ep.tvUrl : ep.stdUrl;
    $(`qr-container-${idx}`).innerHTML = createDeterministicQrSvg(url);
    $(`ep-url-${idx}`).textContent = url;
    const toggleBtn = document.querySelector(`[data-toggle-tv="${idx}"]`);
    if (toggleBtn) {
      toggleBtn.textContent = ep.showingTv ? "Show Standard QR" : "Show Android TV QR";
      toggleBtn.classList.toggle("active", ep.showingTv);
    }
  });
}

document.querySelectorAll("[data-copy-ep]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const idx = Number(btn.dataset.copyEp);
    const ep = endpoints[idx];
    const url = ep.showingTv ? ep.tvUrl : ep.stdUrl;
    navigator.clipboard?.writeText(url).catch(() => {});
    const prev = btn.textContent;
    btn.textContent = "Copied!";
    setTimeout(() => {
      btn.textContent = prev;
    }, 1400);
    $("host-action-msg").textContent = `Copied ${url} to clipboard.`;
  });
});

document.querySelectorAll("[data-toggle-tv]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const idx = Number(btn.dataset.toggleTv);
    endpoints[idx].showingTv = !endpoints[idx].showingTv;
    renderHostEndpoints();
  });
});

document.querySelectorAll("[data-open-client]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const idx = Number(btn.dataset.openClient);
    const ep = endpoints[idx];
    state.connected = true;
    applyPreset(ep.showingTv ? "tv" : "tablet", true);
    updateHudUI();
    $("live-desk").scrollIntoView({ behavior: "smooth" });
    triggerKeyframeFlash();
  });
});

$("host-open-local-btn").addEventListener("click", () => {
  state.connected = true;
  updateHudUI();
  $("live-desk").scrollIntoView({ behavior: "smooth" });
  triggerKeyframeFlash();
});

const HOST_ACTION_MESSAGES = {
  "open-display-settings":
    "Launched ms-settings:display — arrange DISPLAY12 beside DISPLAY1 & choose 'Extend these displays'.",
  "open-vdd":
    "Opened Virtual Display Driver Control — toggle DISPLAY12 resolution or refresh rate (60Hz / 120Hz).",
  "create-shortcut":
    "Created Desktop shortcut 'AirExtend.lnk' pointing to Start-AirExtend.bat.",
  refresh:
    "Refreshed Windows displays & network adapters: 2 monitors (DISPLAY1, DISPLAY12 ★), 2 IPv4 endpoints ready.",
};

document.querySelectorAll("[data-host-action]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const action = btn.dataset.hostAction;
    $("host-action-msg").textContent = HOST_ACTION_MESSAGES[action] || "Action executed.";
    logPacket("HOST_API", `POST /api/action/${action} -> 200 OK`);
  });
});

// Initialize Everything
createAllWindows();
applyPreset("tablet", false);
renderHostEndpoints();
for (let i = 0; i < 20; i += 1) tickTelemetry();
setInterval(tickTelemetry, 650);
requestAnimationFrame(renderAudioVisualizers);

logPacket("WEBRTC", "ICE connected · VP8 PT=104 · Opus PT=111");
logPacket("WASAPI", "Audio loopback ready (44.1kHz -> 48kHz)");
logPacket("VIRTUAL_DISP", "DISPLAY12 active @ (2560, 0) 1920x1080");
