<div align="center">

# AirExtend

### Sidecar-Class Wireless Second Screen — For Any Device

Turn **any device** — **iPad, iPhone, Android tablet/phone, Android TV, or laptop** — into a **60fps wireless extended secondary monitor** with touch, trackpad, keyboard, and live system audio (bringing Apple Mac Sidecar / Continuity-style second-screen workflows to Windows, Android, and iOS).

[![Try Live Interactive Demo](https://img.shields.io/badge/Live_Demo-Try_in_Browser-38bdf8?style=for-the-badge&logo=googlechrome&logoColor=white)](https://nighthawkk.github.io/AirExtend/)
[![Download v1.0.0](https://img.shields.io/github/v/release/nighthawkk/AirExtend?label=Download&style=for-the-badge&color=f59e0b)](https://github.com/nighthawkk/AirExtend/releases/latest)
[![GitHub Stars](https://img.shields.io/github/stars/nighthawkk/AirExtend?style=for-the-badge&color=6366f1)](https://github.com/nighthawkk/AirExtend/stargazers)
[![MIT License](https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge)](LICENSE)
[![Install](https://img.shields.io/badge/Install-Zero%20App%20Store-0f172a?style=for-the-badge)](https://nighthawkk.github.io/AirExtend/)

[![AirExtend Interactive Live Demo](docs/demo-preview.gif)](https://nighthawkk.github.io/AirExtend/)

> **[Launch Interactive Live Demo in Browser →](https://nighthawkk.github.io/AirExtend/)** *(Zero install — drag windows across `DISPLAY1` → `DISPLAY12`, test presets & Host QR dashboard)*

</div>

---

## Why AirExtend?

| Feature | **AirExtend (Free & Open Source)** | **Apple Sidecar** | **Duet Display** | **spacedesk** |
| :--- | :---: | :---: | :---: | :---: |
| **Price** | **100% Free (MIT)** | Mac + iPad only | Subscription | Free / Paid commercial |
| **Windows 10/11 Host** | **Yes** | No | Yes | Yes |
| **Any Receiver (iPad, iPhone, Android, TV, Laptop)** | **Yes (via Browser / PWA)** | iPad only | App required | App required |
| **App Store / Play Store Install Needed?** | **No — scan QR code** | Built-in | Yes | Yes |
| **True Extended Monitor (`DISPLAY12`)** | **Yes (Signed IddCx)** | Yes | Yes | Yes |
| **Touch + Trackpad + Keyboard + Live Audio** | **Yes** | Yes | Paid tiers | Partial |

---

## 2-Step Zero-Terminal Quickstart (Windows 10/11)

1. **Install once:** Download [`AirExtend-v1.0.0.zip`](https://github.com/nighthawkk/AirExtend/releases/latest), unzip, and double-click [`Install-AirExtend.bat`](Install-AirExtend.bat)  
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

---

<div align="center">

### Like AirExtend?

[**Try the Live Interactive Demo**](https://nighthawkk.github.io/AirExtend/) · [**Give it a Star on GitHub**](https://github.com/nighthawkk/AirExtend) · **MIT Licensed**

</div>
