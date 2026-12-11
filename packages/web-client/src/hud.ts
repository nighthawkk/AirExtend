import type { MonitorInfo } from "@airextend/protocol";
import type { InputMode } from "./input-controller.js";

export type HudAudioState = "muted" | "on" | "tap-to-enable";

export interface HudActions {
  onToggleFullscreen: () => void;
  onToggleAudio: () => void;
  onToggleInputMode: () => void;
  onOpenKeyboard: () => void;
  onRefreshVideo: () => void;
  onSwitchMonitor: (monitorId: string) => void;
  onDisconnect: () => void;
}

export class FloatingHud {
  private collapsed = false;
  private autoHidden = false;
  private audioState: HudAudioState = "muted";
  private inputMode: InputMode = "touch";
  private monitors: MonitorInfo[] = [];
  private activeMonitorId = "";
  private statsText = "Connecting...";

  constructor(
    private readonly root: HTMLElement,
    private readonly actions: HudActions
  ) {
    this.render();
  }

  public setMonitors(monitors: MonitorInfo[], activeMonitorId: string): void {
    this.monitors = monitors;
    this.activeMonitorId = activeMonitorId;
    this.render();
  }

  public setAudioMuted(muted: boolean): void {
    this.audioState = muted ? "muted" : "on";
    this.render();
  }

  public setAudioState(state: HudAudioState): void {
    this.audioState = state;
    this.render();
  }

  public setInputMode(mode: InputMode): void {
    this.inputMode = mode;
    this.render();
  }

  public setAutoHidden(hidden: boolean): void {
    if (this.autoHidden === hidden) return;
    this.autoHidden = hidden;
    this.root.classList.toggle("auto-hidden", hidden);
  }

  public setStats(statsText: string): void {
    this.statsText = statsText;
    const el = this.root.querySelector<HTMLElement>(".hud-stats");
    if (el) {
      el.textContent = statsText;
    }
  }

  private render(): void {
    const classes = ["hud"];
    if (this.collapsed) classes.push("collapsed");
    if (this.autoHidden) classes.push("auto-hidden");
    this.root.className = classes.join(" ");
    this.root.replaceChildren();

    const toggleBtn = document.createElement("button");
    toggleBtn.textContent = this.collapsed ? "AirExtend ▾" : "Hide ▴";
    toggleBtn.onclick = () => {
      this.collapsed = !this.collapsed;
      this.render();
    };
    this.root.appendChild(toggleBtn);

    const stats = document.createElement("span");
    stats.className = "hud-stats";
    stats.textContent = this.statsText;
    this.root.appendChild(stats);

    if (this.collapsed) return;

    if (this.monitors.length > 0) {
      const select = document.createElement("select");
      for (const m of this.monitors) {
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = `${m.name} (${m.width}x${m.height})${m.virtual ? " ★" : ""}`;
        opt.selected = m.id === this.activeMonitorId;
        select.appendChild(opt);
      }
      select.onchange = () => {
        this.activeMonitorId = select.value;
        this.actions.onSwitchMonitor(select.value);
      };
      this.root.appendChild(select);
    }

    const modeBtn = document.createElement("button");
    modeBtn.className = this.inputMode !== "touch" ? "active" : "";
    modeBtn.textContent =
      this.inputMode === "touch"
        ? "Mode: Touch"
        : this.inputMode === "trackpad"
          ? "Mode: Trackpad"
          : "Mode: View Only";
    modeBtn.onclick = () => this.actions.onToggleInputMode();
    this.root.appendChild(modeBtn);

    const audioBtn = document.createElement("button");
    audioBtn.className = this.audioState !== "muted" ? "active" : "";
    audioBtn.textContent =
      this.audioState === "tap-to-enable"
        ? "Tap for Audio"
        : this.audioState === "on"
          ? "Audio: On"
          : "Audio: Muted";
    audioBtn.onclick = () => this.actions.onToggleAudio();
    this.root.appendChild(audioBtn);

    const kbBtn = document.createElement("button");
    kbBtn.textContent = "Keyboard";
    kbBtn.onclick = () => this.actions.onOpenKeyboard();
    this.root.appendChild(kbBtn);

    const fsBtn = document.createElement("button");
    fsBtn.textContent = "Fullscreen";
    fsBtn.onclick = () => this.actions.onToggleFullscreen();
    this.root.appendChild(fsBtn);

    const refreshBtn = document.createElement("button");
    refreshBtn.textContent = "Refresh";
    refreshBtn.onclick = () => this.actions.onRefreshVideo();
    this.root.appendChild(refreshBtn);

    const disconnectBtn = document.createElement("button");
    disconnectBtn.className = "danger";
    disconnectBtn.textContent = "Disconnect";
    disconnectBtn.onclick = () => this.actions.onDisconnect();
    this.root.appendChild(disconnectBtn);
  }
}
