# AirExtend — Day-1 Viral Launch Kit

Everything ready to copy, paste, and post across every high-leverage developer & tech channel.

---

## 0. Pre-Flight Checklist & Best Posting Windows

1. **Upload GitHub Social Preview (30 seconds):**
   - Go to `https://github.com/nighthawkk/AirExtend/settings` → **Social preview → Edit → Upload an image** → select [`docs/og-preview.png`](../docs/og-preview.png).
2. **Verify your live links before posting:**
   - **GitHub Repo:** `https://github.com/nighthawkk/AirExtend`
   - **Interactive Browser Demo:** `https://nighthawkk.github.io/AirExtend/`
   - **Direct v1.0.0 Download:** `https://github.com/nighthawkk/AirExtend/releases/latest`
3. **Best Posting Windows (Tue–Thu are strongest; avoid late Friday/Saturday):**
   - **Hacker News (`Show HN`):** `6:30–8:30 PM IST` (`9:00–11:00 AM US Eastern`)
   - **Reddit (`r/iPad`, `r/Windows11`, `r/selfhosted`):** `7:00–9:30 PM IST` (`9:30 AM–12:00 PM US Eastern`)
   - **X (Twitter):** `7:30–9:30 PM IST` (`10:00 AM–12:00 PM US Eastern`)
   - **YouTube Shorts / Reels / TikTok:** Evening local peak (`7:00–9:30 PM`)

---

## 1. Hacker News — `Show HN`

*Note: HN rewards calm, honest technical engineering details and dislikes hype/emojis. Submit the GitHub URL directly, then post the comment below immediately.*

- **URL:** `https://github.com/nighthawkk/AirExtend`
- **Title:**
  `Show HN: AirExtend – Open-source wireless secondary monitor for Windows (iPad/TV)`

### First Author Comment (paste right after submitting)
```text
Hi HN — I built AirExtend because I wanted an Apple Sidecar-like extended second display for Windows using devices I already had around (an iPad, a phone, and an Android TV) without installing paid App Store clients.

How it works on Windows 10/11:
- Virtual Display: Uses the signed IddCx Virtual Display Driver (`DISPLAY12`) so Windows extends onto a real secondary desktop rather than just mirroring.
- Video Pipeline: FFmpeg (`ddagrab` Desktop Duplication with `gdigrab` fallback) -> multi-threaded VP8 (`libvpx`) or H.264 (`h264_nvenc` / `libx264`) -> RTP over `werift` WebRTC.
- Audio Pipeline: `PyAudioWPatch` captures WASAPI loopback audio, resamples 44.1kHz -> 48kHz with 20ms silence keepalive frames, and streams Opus over WebRTC (with synchronous Safari `AudioSession` + silent WAV unlock inside the click handler so iOS/iPadOS Safari plays audio reliably).
- Input Back: Touch, trackpad, mouse, and keyboard events travel over a compact binary WebRTC DataChannel (`@airextend/protocol`) and inject into Windows via DPI-aware Win32 `SendInput` scaled across negative-offset virtual monitors.
- Receiver (`packages/web-client`): Pure browser PWA with auto-detected presets (`tablet`, `phone`, `tv` with D-Pad HUD auto-hide, `laptop`) + a local `/host` dashboard showing LAN & Windows Mobile Hotspot QR codes.

The repo also includes experimental Android (Shizuku virtual display, no root), iPhone (ReplayKit broadcast — mirroring only due to iOS restrictions), and native Swift/Metal iPadOS client code.

There's a zero-install interactive simulation of the desk, presets, Web Audio routing, and `/host` QR dashboard here if you want to poke at it in the browser:
https://nighthawkk.github.io/AirExtend/

Happy to answer any questions about WebRTC quirks, Safari H.264/VP8 negotiation, or Windows virtual displays!
```

---

## 2. Reddit Launch Posts (4 Subreddits)

*Tip: On Reddit, **upload [`AirExtend-Demo-16x9.mp4`](AirExtend-Demo-16x9.mp4) as a native Video post** whenever the sub allows video — native video gets 3–5× higher feed autoplay than external links. Drop the links in the top comment right after posting.*

### A. `r/iPad`
- **Title:** `I made an open-source tool that lets an iPad act as a wireless extended second monitor for Windows (just Safari, no App Store app needed)`
- **Body / Top Comment:**
```markdown
I got tired of seeing Mac Sidecar work effortlessly while Windows users needed paid/subscription apps on their iPad.

So I built **AirExtend** (free & MIT open source):
- **Zero iPad install:** Scan a QR code in Safari (tap *Share → Add to Home Screen* for edge-to-edge fullscreen).
- **True extended display:** Uses a signed Windows Virtual Display Driver so you drag windows across from your PC monitor onto your iPad.
- **Touch, Trackpad & Keyboard + Live Audio:** Draw/tap directly on the screen, toggle trackpad mode, open keyboard input, and stream PC audio to your iPad at 60 FPS over Wi-Fi or Windows Mobile Hotspot.

- **Try the live browser simulation:** https://nighthawkk.github.io/AirExtend/
- **GitHub & 1-click Windows ZIP:** https://github.com/nighthawkk/AirExtend/releases/latest
```

### B. `r/Windows11`
- **Title:** `AirExtend – Turn any iPad, Android tablet, phone, or TV into a 60fps wireless second monitor for Windows 11 (Free & Open Source)`
- **Body / Top Comment:**
```markdown
Built a free, MIT-licensed wireless extended display host for Windows 10/11 (**AirExtend**):

- **2-Step Zero-Terminal Setup:** Download the release ZIP, run `Install-AirExtend.bat` once (sets up FFmpeg, signed Virtual Display Driver, WASAPI audio loopback, firewall port `8787`, Desktop shortcut), then launch `AirExtend`.
- **Works in any browser:** An interactive `/host` dashboard opens with QR codes for both your Wi-Fi LAN and Windows Mobile Hotspot (`192.168.137.1` for travel/no router).
- **True extended desktop (`DISPLAY12`)** at 60 FPS with WASAPI system audio and DPI-aware `SendInput` touch/mouse/keyboard return.

- **Try Interactive Demo (zero install):** https://nighthawkk.github.io/AirExtend/
- **Download & Source:** https://github.com/nighthawkk/AirExtend
```

### C. `r/selfhosted`
- **Title:** `AirExtend: Self-hosted WebRTC wireless secondary monitor for Windows/Android -> any browser or Android TV (zero cloud, LAN/Hotspot only)`
- **Body / Top Comment:**
```markdown
Sharing **AirExtend** — an open-source, 100% local LAN / hotspot WebRTC wireless extended display server (MIT licensed, zero telemetry, zero cloud relays):

- Host runs locally on Windows (`ddagrab` + VP8/NVENC + `PyAudioWPatch` WASAPI -> Opus + Win32 `SendInput`) with a local `/host` dashboard on port `8787`.
- Any LAN device (iPad, iPhone, Android tablet, laptop, or **Android TV** via `?preset=tv&autoconnect=1`) connects over WebRTC with auto-detected presets and QR pairing.
- Android 14–16+ host support (via Shizuku `createVirtualDisplay`, no root) is also in the repo.

- **Live interactive UI demo:** https://nighthawkk.github.io/AirExtend/
- **GitHub:** https://github.com/nighthawkk/AirExtend
```

### D. `r/SideProject` / `r/opensource`
- **Title:** `I built an open-source alternative to Apple Sidecar & Duet Display that runs on any tablet, phone, or TV via a QR code`
- **Body / Top Comment:**
```markdown
Sidecar only works between a Mac and an iPad. Paid alternatives lock audio, touch, or resolution behind subscriptions and App Store downloads.

**AirExtend** lets your Windows PC (plus experimental Android/iOS hosts) extend onto **any screen with a browser** — iPad, iPhone, Android phone/tablet, Android TV, or spare laptop — at 60fps over WebRTC with touch, trackpad, keyboard, and system audio.

- **Interactive Demo:** https://nighthawkk.github.io/AirExtend/
- **Source & v1.0.0 Windows ZIP:** https://github.com/nighthawkk/AirExtend
```

---

## 3. X (Twitter) 4-Tweet Launch Thread

*Important: Keep **Tweet 1** free of external links (attach [`AirExtend-Demo-16x9.mp4`](AirExtend-Demo-16x9.mp4) natively) so X doesn't suppress reach. Put links in Tweet 2!*

- **Tweet 1 (+ attach `AirExtend-Demo-16x9.mp4`):**
```text
Apple Sidecar only works on Mac.

So I built AirExtend — turn ANY iPad, iPhone, Android, Android TV, or spare laptop into a 60fps wireless extended second monitor for Windows.

• Zero App Store install (just scan a QR code)
• Touch, Trackpad, Keyboard + Live PC Audio
• 100% Free & Open Source (MIT)

Thread + live demo 👇
```

- **Tweet 2 (Reply to Tweet 1 — attach links here):**
```text
Try the interactive demo right in your browser (no install):
👉 https://nighthawkk.github.io/AirExtend/

Grab the 1-click Windows v1.0.0 ZIP & full source on GitHub:
👉 https://github.com/nighthawkk/AirExtend
```

- **Tweet 3 (Reply to Tweet 2 — tech deep dive):**
```text
Under the hood on Windows:

• Signed IddCx Virtual Display Driver (true extended monitor, not just mirror)
• FFmpeg ddagrab + multi-thread VP8 / NVENC -> WebRTC
• WASAPI loopback resampled 48kHz Opus audio (+ Safari autoplay unlock)
• DPI-aware Win32 SendInput over binary DataChannel
```

- **Tweet 4 (Reply to Tweet 3 — CTA):**
```text
Works on home Wi-Fi or Windows Mobile Hotspot when traveling with no router.

Star the repo if you find it useful — and tell me what device you'd turn into your second monitor first: iPad, old Android tablet, or TV? 👇
```

---

## 4. YouTube Shorts / Instagram Reels / TikTok

- **Upload File:** [`AirExtend-Reel-9x16.mp4`](AirExtend-Reel-9x16.mp4)
- **Title (Shorts):** `Turn your iPad or TV into a FREE wireless 2nd monitor for Windows! #ipad #windows11 #tech`
- **Caption:**
```text
Mac users get Sidecar. Windows users get paid subscriptions… until now.

Meet AirExtend — turn your iPad, iPhone, Android tablet, or even Android TV into a 60 FPS wireless extended monitor for Windows.

✅ Drag windows onto your iPad/TV live
✅ Touch, Trackpad, Keyboard & Live PC Audio
✅ No App Store download — just scan a QR code
✅ Free & Open Source (MIT)

Link in pinned comment 👇

#tech #windows11 #ipad #apple #sidecar #productivity #opensource #coding #desksetup #androidtv #techhacks
```
- **Pinned Comment:**
```text
Try the live interactive demo or download AirExtend free on GitHub:
👉 Live Demo: https://nighthawkk.github.io/AirExtend/
👉 Download / Source: https://github.com/nighthawkk/AirExtend/releases/latest
```

---

## 5. FAQ Quick-Reply Bank (For Comment Sections)

- **"What's the latency like?"**
  > Over 5 GHz Wi-Fi or Windows Mobile Hotspot on the `1280px` VP8 preset, end-to-end latency sits around ~5–15ms at 60 FPS — plenty fast for code editors, docs, timelines, dashboards, and videos. You can also switch up to `1600px` or Native / `H.264 NVENC` right from the client screen.
- **"Does it work without a Wi-Fi router when traveling?"**
  > Yes! Turn on Windows Mobile Hotspot on your laptop, connect your iPad/phone to the hotspot, and scan the second QR code (`192.168.137.1:8787`) shown on the Host Dashboard.
- **"Can I play audio ONLY on the iPad/TV and keep my PC silent?"**
  > AirExtend mirrors your default Windows output via WASAPI loopback. Just mute your physical speaker knob or switch Windows Sound Output to an unused virtual audio device before connecting.
- **"Why not spacedesk / Duet Display?"**
  > Both require installing proprietary client apps (or subscriptions for full features). AirExtend is 100% MIT open source, runs in any mobile/TV browser via QR code with zero App Store install, and includes full local Host QR + Hotspot workflows.
