# AirExtend Android Host (Extended Display via Shizuku + Mirror Fallback)

Turns an Android 14–16+ phone/tablet into a wireless host for your iPad, iPhone, Android tablet, Android TV, or laptop **without root**:

- **Extended Secondary Display Mode (Shizuku):** Uses `Shizuku` + Android's `DisplayManager` / `Desktop Windowing` (`VIRTUAL_DISPLAY_FLAG_PUBLIC | VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY | VIRTUAL_DISPLAY_FLAG_PRESENTATION` + hidden desktop flags) to spin up an independent virtual screen, encodes it with `MediaCodec` (`H.264 Baseline`), and injects iPad touch/mouse/keyboard events straight into that `displayId` via `InputManager.injectInputEvent`.
- **Mirror Fallback Mode (`MediaProjection`):** If Shizuku is not enabled, seamlessly falls back to standard `MediaProjection` screen mirroring.
- **Same Protocol:** Serves the AirExtend WebSocket signaling (`/ws`) + static web client bundle so any receiver connects identically to Windows.

## Setup
1. Install **Shizuku** on your Android phone (Play Store / GitHub).
2. Enable **Developer Options → Wireless debugging** (and **Desktop Windowing / Freeform** on Android 15/16) and pair Shizuku.
3. Open `hosts/android` in **Android Studio**, copy `packages/web-client/dist/*` into `app/src/main/assets/pwa/` (optional if connecting from a hosted web client or native iPad client), and build/run onto your device.
4. For USB zero-latency tethering over ADB:
   ```powershell
   adb reverse tcp:8787 tcp:8787
   ```
