# AirExtend iPhone Host (ReplayKit Wireless Mirroring)

## Important iOS Platform Reality
- **Mirroring Only:** Unlike macOS, Windows, and Shizuku-enabled Android, iOS does **not** allow third-party apps to create a system-wide virtual extended display or inject touch/mouse events back into other apps.
- **What Works:** Wireless mirroring of your iPhone screen + app audio to any iPad, Android, TV, or laptop browser using `RPBroadcastSampleHandler` (ReplayKit Broadcast Upload Extension) + hardware `VideoToolbox` H.264 encoding over the same AirExtend WebRTC protocol.
- **DRM Note:** Protected streams (Netflix, Apple TV+, Disney+) automatically render black during ReplayKit capture per Apple DRM enforcement.

## Xcode Setup
1. Create a new iOS App target (`PadBridgeApp`) and add a **Broadcast Upload Extension** target (`BroadcastExtension`).
2. Enable the **App Groups** capability on both targets (e.g., `group.com.padbridge.iphonehost`) so the extension and app share the local WebSocket/WebRTC bridge.
3. Add the files in `PadBridgeApp/` and `BroadcastExtension/` to their respective targets, link `WebRTC` (e.g. `stasel/WebRTC` SPM package), and deploy to your iPhone.
4. Tap the Broadcast Picker inside the app (or long-press Screen Recording in Control Center → select **AirExtend**) and open the displayed URL/QR on your receiver.
