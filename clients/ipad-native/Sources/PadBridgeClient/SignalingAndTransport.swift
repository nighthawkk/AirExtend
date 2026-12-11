import Foundation
import Network
#if canImport(WiFiAware)
import WiFiAware
#endif

final class SignalingAndTransport: ObservableObject {
    @Published var hostAddress: String = "192.168.1.50:8787"
    @Published var isConnected: Bool = false
    @Published var statusMessage: String = "Ready (LAN, Hotspot, or Wi-Fi Aware)"

    let decoder = VideoToolboxDecoder()
    private var webSocketTask: URLSessionWebSocketTask?
    private var mdnsBrowser: NWBrowser?

    func connect() {
        let clean = hostAddress.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: "ws://\(clean)/ws") else {
            statusMessage = "Invalid host address"
            return
        }
        statusMessage = "Connecting to \(url.absoluteString)..."
        let task = URLSession.shared.webSocketTask(with: url)
        self.webSocketTask = task
        task.resume()

        let hello: [String: Any] = [
            "type": "hello",
            "clientName": "AirExtend Native iPad",
            "screenWidth": 2360,
            "screenHeight": 1640,
            "devicePixelRatio": 2,
            "maxFps": 120,
            "supportsAudio": true,
        ]
        if let data = try? JSONSerialization.data(withJSONObject: hello),
           let json = String(data: data, encoding: .utf8) {
            task.send(.string(json)) { [weak self] err in
                if let err {
                    DispatchQueue.main.async {
                        self?.statusMessage = "Connect failed: \(err.localizedDescription)"
                    }
                }
            }
        }
        listen()
    }

    func sendInput(_ bytes: Data) {
        webSocketTask?.send(.data(bytes)) { _ in }
    }

    func startDiscovery() {
        let browser = NWBrowser(for: .bonjour(type: "_airextend._tcp", domain: nil), using: .tcp)
        browser.browseResultsChangedHandler = { [weak self] results, _ in
            if let first = results.first {
                DispatchQueue.main.async {
                    self?.statusMessage = "Discovered: \(first.endpoint)"
                }
            }
        }
        browser.start(queue: .main)
        self.mdnsBrowser = browser
    }

    private func listen() {
        webSocketTask?.receive { [weak self] result in
            switch result {
            case .success(let message):
                if case .string(let text) = message,
                   let data = text.data(using: .utf8),
                   let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   obj["type"] as? String == "welcome" {
                    DispatchQueue.main.async {
                        self?.isConnected = true
                        self?.statusMessage = "Connected"
                    }
                }
                self?.listen()
            case .failure(let error):
                DispatchQueue.main.async {
                    self?.isConnected = false
                    self?.statusMessage = "Disconnected: \(error.localizedDescription)"
                }
            }
        }
    }
}
