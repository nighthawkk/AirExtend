# AirExtend Native iPadOS Client (Swift + VideoToolbox + Metal)

This is the native Phase 2 iPadOS receiver implementing the exact same AirExtend signaling and binary DataChannel protocol as `packages/web-client`, upgraded to:

- **Sub-15ms Decode & 120Hz ProMotion:** `VTDecompressionSession` outputting NV12 `CVPixelBuffer` directly into `CVMetalTextureCache` → `CAMetalLayer` (zero CPU frame copy).
- **Apple Pencil & Hardware Keyboard:** Native `UITouch` + `UIPencilInteraction` + `GCKeyboard` mapped to AirExtend's 5–8 byte binary packets.
- **Zero-Router P2P:** `Network.framework` (`NWBrowser` mDNS `_airextend._tcp` + optional iPadOS 26 `WiFiAware` NAN discovery).

## Building in Xcode (Requires macOS)
1. Open `clients/ipad-native/Package.swift` in Xcode (or embed the sources into an iPadOS App target).
2. Set iPadOS deployment target (`iOS 17.0+`, or `iOS 26.0+` to enable the `WiFiAware` conditional block).
3. Build & deploy to your iPad via Xcode / TestFlight / AltStore.
