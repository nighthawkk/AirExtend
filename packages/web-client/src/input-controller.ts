import {
  InputPacketType,
  KeyModifiers,
  encodeInputPacket,
} from "@airextend/protocol";

export type InputMode = "touch" | "trackpad" | "view-only";

export class InputController {
  private mode: InputMode = "touch";
  private cursorX = 0.5;
  private cursorY = 0.5;
  private activePointers = new Map<number, { x: number; y: number }>();
  private trackpadLastPos: { x: number; y: number; downTime: number; moved: boolean } | null = null;
  private twoFingerLastY: number | null = null;

  constructor(
    private readonly surface: HTMLElement,
    private readonly video: HTMLVideoElement,
    private readonly cursorDot: HTMLElement,
    private readonly virtualKeyboardInput: HTMLInputElement,
    private readonly sendPacket: (bytes: Uint8Array) => void
  ) {
    this.bindPointerEvents();
    this.bindKeyboardEvents();
  }

  public setMode(mode: InputMode): void {
    this.mode = mode;
    this.activePointers.clear();
    this.trackpadLastPos = null;
    this.twoFingerLastY = null;
    if (mode === "trackpad") {
      this.updateCursorDot();
      this.cursorDot.classList.remove("hidden");
    } else {
      this.cursorDot.classList.add("hidden");
    }
  }

  public getMode(): InputMode {
    return this.mode;
  }

  public focusVirtualKeyboard(): void {
    this.virtualKeyboardInput.focus();
  }

  private bindPointerEvents(): void {
    this.surface.addEventListener("contextmenu", (e) => e.preventDefault());

    this.surface.addEventListener("pointerdown", (e) => {
      if (this.mode === "view-only") return;
      e.preventDefault();
      this.surface.setPointerCapture(e.pointerId);

      if (e.pointerType === "mouse") {
        const norm = this.clientToNormalized(e.clientX, e.clientY);
        const button = e.button === 1 ? 1 : e.button === 2 ? 2 : 0;
        this.sendPacket(
          encodeInputPacket({
            type: InputPacketType.MouseButton,
            button,
            pressed: true,
            x: norm.x,
            y: norm.y,
          })
        );
        return;
      }

      if (this.mode === "touch") {
        const norm = this.clientToNormalized(e.clientX, e.clientY);
        this.activePointers.set(e.pointerId, norm);
        this.sendPacket(
          encodeInputPacket({
            type: InputPacketType.Touch,
            phase: 0,
            pointerId: e.pointerId & 0xffff,
            x: norm.x,
            y: norm.y,
          })
        );
      } else {
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.activePointers.size === 1) {
          this.trackpadLastPos = {
            x: e.clientX,
            y: e.clientY,
            downTime: performance.now(),
            moved: false,
          };
        } else if (this.activePointers.size === 2) {
          this.twoFingerLastY = e.clientY;
        }
      }
    });

    this.surface.addEventListener("pointermove", (e) => {
      if (this.mode === "view-only") return;
      if (e.pointerType === "mouse") {
        const norm = this.clientToNormalized(e.clientX, e.clientY);
        this.sendPacket(
          encodeInputPacket({
            type: InputPacketType.MouseMove,
            x: norm.x,
            y: norm.y,
          })
        );
        return;
      }

      if (!this.activePointers.has(e.pointerId)) return;

      if (this.mode === "touch") {
        const norm = this.clientToNormalized(e.clientX, e.clientY);
        this.activePointers.set(e.pointerId, norm);
        this.sendPacket(
          encodeInputPacket({
            type: InputPacketType.Touch,
            phase: 1,
            pointerId: e.pointerId & 0xffff,
            x: norm.x,
            y: norm.y,
          })
        );
      } else {
        if (this.activePointers.size === 2 && this.twoFingerLastY !== null) {
          const dy = Math.round((e.clientY - this.twoFingerLastY) * 2.5);
          this.twoFingerLastY = e.clientY;
          if (Math.abs(dy) >= 2) {
            this.sendPacket(
              encodeInputPacket({
                type: InputPacketType.MouseWheel,
                dx: 0,
                dy,
              })
            );
          }
          return;
        }

        if (this.trackpadLastPos && this.activePointers.size === 1) {
          const dx = e.clientX - this.trackpadLastPos.x;
          const dy = e.clientY - this.trackpadLastPos.y;
          if (Math.hypot(dx, dy) > 2) {
            this.trackpadLastPos.moved = true;
          }
          this.trackpadLastPos.x = e.clientX;
          this.trackpadLastPos.y = e.clientY;

          const rect = this.getVideoDisplayRect();
          const sensitivity = 1.45;
          this.cursorX = Math.min(1, Math.max(0, this.cursorX + (dx * sensitivity) / Math.max(1, rect.width)));
          this.cursorY = Math.min(1, Math.max(0, this.cursorY + (dy * sensitivity) / Math.max(1, rect.height)));
          this.updateCursorDot();

          this.sendPacket(
            encodeInputPacket({
              type: InputPacketType.MouseMove,
              x: this.cursorX,
              y: this.cursorY,
            })
          );
        }
      }
    });

    const handleUpOrCancel = (e: PointerEvent, phase: 2 | 3) => {
      if (this.mode === "view-only") return;
      if (e.pointerType === "mouse") {
        const norm = this.clientToNormalized(e.clientX, e.clientY);
        const button = e.button === 1 ? 1 : e.button === 2 ? 2 : 0;
        this.sendPacket(
          encodeInputPacket({
            type: InputPacketType.MouseButton,
            button,
            pressed: false,
            x: norm.x,
            y: norm.y,
          })
        );
        return;
      }

      if (!this.activePointers.has(e.pointerId)) return;

      if (this.mode === "touch") {
        const norm = this.clientToNormalized(e.clientX, e.clientY);
        this.activePointers.delete(e.pointerId);
        this.sendPacket(
          encodeInputPacket({
            type: InputPacketType.Touch,
            phase,
            pointerId: e.pointerId & 0xffff,
            x: norm.x,
            y: norm.y,
          })
        );
      } else {
        const pointerCountBefore = this.activePointers.size;
        this.activePointers.delete(e.pointerId);
        this.twoFingerLastY = null;

        if (
          phase === 2 &&
          this.trackpadLastPos &&
          !this.trackpadLastPos.moved &&
          performance.now() - this.trackpadLastPos.downTime < 260
        ) {
          const button = pointerCountBefore >= 2 ? 2 : 0;
          this.sendPacket(
            encodeInputPacket({
              type: InputPacketType.MouseButton,
              button,
              pressed: true,
              x: this.cursorX,
              y: this.cursorY,
            })
          );
          this.sendPacket(
            encodeInputPacket({
              type: InputPacketType.MouseButton,
              button,
              pressed: false,
              x: this.cursorX,
              y: this.cursorY,
            })
          );
        }
        if (this.activePointers.size === 0) {
          this.trackpadLastPos = null;
        }
      }
    };

    this.surface.addEventListener("pointerup", (e) => handleUpOrCancel(e, 2));
    this.surface.addEventListener("pointercancel", (e) => handleUpOrCancel(e, 3));

    this.surface.addEventListener(
      "wheel",
      (e) => {
        if (this.mode === "view-only") return;
        e.preventDefault();
        this.sendPacket(
          encodeInputPacket({
            type: InputPacketType.MouseWheel,
            dx: Math.round(-e.deltaX),
            dy: Math.round(-e.deltaY),
          })
        );
      },
      { passive: false }
    );
  }

  private bindKeyboardEvents(): void {
    const handleKey = (e: KeyboardEvent, pressed: boolean) => {
      if (this.mode === "view-only") return;
      if (e.target === this.virtualKeyboardInput && e.key === "Unidentified") {
        return;
      }
      if (e.target !== this.virtualKeyboardInput && (e.target as HTMLElement)?.tagName === "INPUT") {
        return;
      }
      e.preventDefault();
      let modifiers = 0;
      if (e.shiftKey) modifiers |= KeyModifiers.Shift;
      if (e.ctrlKey) modifiers |= KeyModifiers.Ctrl;
      if (e.altKey) modifiers |= KeyModifiers.Alt;
      if (e.metaKey) modifiers |= KeyModifiers.Meta;

      this.sendPacket(
        encodeInputPacket({
          type: InputPacketType.Key,
          pressed,
          modifiers,
          code: e.code || e.key,
        })
      );
    };

    window.addEventListener("keydown", (e) => handleKey(e, true));
    window.addEventListener("keyup", (e) => handleKey(e, false));

    this.virtualKeyboardInput.addEventListener("input", () => {
      if (this.mode === "view-only") return;
      const value = this.virtualKeyboardInput.value;
      if (value) {
        this.sendPacket(
          encodeInputPacket({
            type: InputPacketType.Text,
            text: value,
          })
        );
        this.virtualKeyboardInput.value = "";
      }
    });
  }

  private getVideoDisplayRect(): { left: number; top: number; width: number; height: number } {
    const surfaceRect = this.surface.getBoundingClientRect();
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    if (!vw || !vh || !surfaceRect.width || !surfaceRect.height) {
      return {
        left: surfaceRect.left,
        top: surfaceRect.top,
        width: surfaceRect.width || 1,
        height: surfaceRect.height || 1,
      };
    }

    const containerRatio = surfaceRect.width / surfaceRect.height;
    const videoRatio = vw / vh;
    let width = surfaceRect.width;
    let height = surfaceRect.height;
    let left = surfaceRect.left;
    let top = surfaceRect.top;

    if (videoRatio > containerRatio) {
      height = surfaceRect.width / videoRatio;
      top += (surfaceRect.height - height) / 2;
    } else {
      width = surfaceRect.height * videoRatio;
      left += (surfaceRect.width - width) / 2;
    }

    return { left, top, width, height };
  }

  private clientToNormalized(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.getVideoDisplayRect();
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  }

  private updateCursorDot(): void {
    const rect = this.getVideoDisplayRect();
    const px = rect.left + this.cursorX * rect.width;
    const py = rect.top + this.cursorY * rect.height;
    this.cursorDot.style.left = `${px}px`;
    this.cursorDot.style.top = `${py}px`;
  }
}
