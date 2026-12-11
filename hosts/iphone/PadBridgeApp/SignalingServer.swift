import Foundation
import Network

/// Lightweight local HTTP/WebSocket signaling server using Network.framework (NWListener)
/// implementing the shared PadBridge hello/welcome/start-stream/answer protocol.
final class SignalingServer: ObservableObject {
    @Published var localUrl: String?
    @Published var statusText: String = "Starting listener..."

    private let port: UInt16
    private var listener: NWListener?

    init(port: UInt16 = 8787) {
        self.port = port
    }

    func start() {
        do {
            let params = NWParameters.tcp
            let wsOptions = NWProtocolWebSocket.Options()
            params.defaultProtocolStack.applicationProtocols.insert(wsOptions, at: 0)

            let nwPort = NWEndpoint.Port(rawValue: port) ?? 8787
            let listener = try NWListener(using: params, on: nwPort)
            listener.stateUpdateHandler = { [weak self] state in
                DispatchQueue.main.async {
                    switch state {
                    case .ready:
                        let ip = Self.primaryIpv4Address() ?? "iphone-ip"
                        self?.localUrl = "http://\(ip):\(self?.port ?? 8787)"
                        self?.statusText = "Ready on port \(self?.port ?? 8787). Start Broadcast above."
                    case .failed(let err):
                        self?.statusText = "Listener failed: \(err.localizedDescription)"
                    default:
                        break
                    }
                }
            }
            listener.newConnectionHandler = { [weak self] conn in
                self?.handleConnection(conn)
            }
            listener.start(queue: .global(qos: .userInitiated))
            self.listener = listener
        } catch {
            statusText = "Failed to bind port \(port): \(error.localizedDescription)"
        }
    }

    private func handleConnection(_ conn: NWConnection) {
        conn.start(queue: .global(qos: .userInitiated))
        receiveNext(conn)
    }

    private func receiveNext(_ conn: NWConnection) {
        conn.receiveMessage { [weak self] data, context, _, error in
            if let data, let text = String(data: data, encoding: .utf8) {
                self?.handleSignalingText(text, on: conn)
            }
            if error == nil {
                self?.receiveNext(conn)
            }
        }
    }

    private func handleSignalingText(_ text: String, on conn: NWConnection) {
        guard
            let jsonData = text.data(using: .utf8),
            let obj = try? JSONSerialization.jsonObject(with: jsonData) as? [String: Any],
            let type = obj["type"] as? String
        else { return }

        if type == "hello" {
            let welcome: [String: Any] = [
                "type": "welcome",
                "hostName": UIDevice.current.name,
                "platform": "ios",
                "monitors": [[
                    "id": "IPHONE_MIRROR",
                    "index": 0,
                    "name": "iPhone Screen (Mirror)",
                    "primary": true,
                    "virtual": false,
                    "left": 0,
                    "top": 0,
                    "width": Int(UIScreen.main.nativeBounds.width),
                    "height": Int(UIScreen.main.nativeBounds.height),
                ]],
                "activeMonitorId": "IPHONE_MIRROR",
                "audioAvailable": true,
                "encoderName": "VideoToolbox-H264",
                "requiresPin": false,
            ]
            if let out = try? JSONSerialization.data(withJSONObject: welcome) {
                let meta = NWProtocolWebSocket.Metadata(opcode: .text)
                let ctx = NWConnection.ContentContext(identifier: "ws", metadata: [meta])
                conn.send(content: out, contentContext: ctx, isComplete: true, completion: .idempotent)
            }
        }
    }

    private static func primaryIpv4Address() -> String? {
        var addrPtr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&addrPtr) == 0, let first = addrPtr else { return nil }
        defer { freeifaddrs(addrPtr) }

        var ptr: UnsafeMutablePointer<ifaddrs>? = first
        while let current = ptr {
            let flags = Int32(current.pointee.ifa_flags)
            if (flags & IFF_UP) != 0, (flags & IFF_LOOPBACK) == 0,
               current.pointee.ifa_addr.pointee.sa_family == UInt8(AF_INET) {
                let name = String(cString: current.pointee.ifa_name)
                if name == "en0" || name.hasPrefix("bridge") {
                    var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                    getnameinfo(
                        current.pointee.ifa_addr,
                        socklen_t(current.pointee.ifa_addr.pointee.sa_len),
                        &host,
                        socklen_t(host.count),
                        nil,
                        0,
                        NI_NUMERICHOST
                    )
                    return String(cString: host)
                }
            }
            ptr = current.pointee.ifa_next
        }
        return nil
    }
}
