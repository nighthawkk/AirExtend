# AirExtend — Wireless Secondary Monitor for Any Screen

Turn **any device** — **iPad, iPhone, Android tablet/phone, Android TV, or laptop** — into a wireless extended secondary monitor (bringing an Apple Mac Sidecar / Continuity-style second-screen experience to Windows, Android, and iOS).

> **Try it live in your browser (no install):** [**Launch AirExtend Interactive Demo →**](https://nighthawkk.github.io/AirExtend/)

<p align="center">
  <a href="https://nighthawkk.github.io/AirExtend/">
    <img src="docs/demo-preview.gif" alt="AirExtend Interactive Live Demo (9:16)" width="360" />
  </a>
</p>

---

## 2-Step Zero-Terminal Quickstart (Windows 10/11)

1. **Install once:** Double-click [`Install-AirExtend.bat`](Install-AirExtend.bat)  
   *(Installs FFmpeg, signed Virtual Display Driver, WASAPI system audio loopback, firewall rule for port `8787`, and creates an **AirExtend** Desktop shortcut.)*
2. **Start & connect:** Double-click **AirExtend** on your Desktop (or [`Start-AirExtend.bat`](Start-AirExtend.bat))  
   - The **AirExtend Host Dashboard** opens automatically in your browser with a live 4-step readiness checklist, 1-click buttons for Display Settings / Virtual Display Control, and scannable QR codes.
   - Scan the QR code (or open the shown URL like `http://192.168.x.x:8787`) on your **iPad, iPhone, Android, Android TV, or laptop** and tap **Connect Display**.

---

## Supported Receivers (`packages/web-client`)

AirExtend automatically detects your receiver and picks the best preset (or you can choose one / pass `?preset=...` in the URL):

| Device | Preset | Default Behavior |
| :--- | :--- | :--- |
| **iPad / Android Tablet** | `tablet` | Direct Touch + Keyboard + 60fps + Fullscreen Home Screen PWA (`Share → Add to Home Screen` on Safari) |
| **iPhone / Android Phone** | `phone` | Trackpad cursor mode + 2-finger scroll + iOS Silent-Switch audio unlock |
| **Android TV / Smart TV** | `tv` (`?preset=tv&autoconnect=1`) | View-only + D-Pad remote focus + auto-hiding top HUD after 4s |
| **Laptop / Desktop Browser** | `laptop` | Mouse + physical keyboard forwarding |

---

## Supported Host Platforms

| Host Platform | True Extended Display? | Touch / Mouse / Keyboard Back? | Underlying Stack | Location |
| :--- | :--- | :--- | :--- | :--- |
| **Windows 10/11** | **Yes (100% Sidecar-class)** | **Yes** | Signed IddCx Virtual Display Driver + FFmpeg (`ddagrab`/`gdigrab` + `libvpx`/`nvenc`/`x264`) + `PyAudioWPatch` WASAPI loopback + `werift` WebRTC + Win32 `SendInput` | [`hosts/windows`](hosts/windows) |
| **Android 14–16+** | **Yes (via Shizuku, no root)** *(Mirror fallback without it)* | **Yes (via Shizuku)** | Shizuku `DisplayManager.createVirtualDisplay` + Desktop Windowing + `MediaCodec` + `InputManager.injectInputEvent` | [`hosts/android`](hosts/android) |
| **iPhone (iOS)** | **Mirroring only** *(Apple OS restriction)* | **No** *(Bluetooth HID workaround)* | ReplayKit `RPBroadcastSampleHandler` + `VideoToolbox` H.264 + `NWListener` signaling | [`hosts/iphone`](hosts/iphone) |

---

## Tips & Troubleshooting

- **Audio only on your iPad/TV (silent on PC):** AirExtend mirrors your default Windows output device. To hear sound *only* on your iPad/TV, mute your physical speaker knob or switch Windows Sound Output to an unused virtual speaker (e.g., `Steam Streaming Speakers`) before connecting.
- **No Wi-Fi router (on the go):** Enable **Windows Mobile Hotspot** and connect your device to `192.168.137.1:8787`, or run [`scripts/usb-hotspot-helper.ps1`](scripts/usb-hotspot-helper.ps1) to inspect active LAN/Hotspot/USB addresses.
- **Manual CLI commands (developers):**
  ```powershell
  npm install
  npm run build
  npm test
  npm run start:windows
  ```

---

## Native Projects
- **Android Host:** [`hosts/android/README.md`](hosts/android/README.md) (Android Studio + Shizuku Wireless Debugging)
- **iPhone Host:** [`hosts/iphone/README.md`](hosts/iphone/README.md) (Xcode + Broadcast Upload Extension)
- **Native Swift/Metal iPadOS Client:** [`clients/ipad-native/README.md`](clients/ipad-native/README.md) (`VideoToolbox` + `CVMetalTextureCache` 120Hz ProMotion + `WiFiAware`)
