import SwiftUI

@main
struct PadBridgeClientApp: App {
    @StateObject private var transport = SignalingAndTransport()

    var body: some Scene {
        WindowGroup {
            ZStack {
                Color.black.ignoresSafeArea()
                if transport.isConnected {
                    MetalDisplayRepresentable(decoder: transport.decoder)
                        .ignoresSafeArea()
                        .overlay {
                            InputCaptureRepresentable { bytes in
                                transport.sendInput(bytes)
                            }
                            .ignoresSafeArea()
                        }
                } else {
                    VStack(spacing: 16) {
                        Text("AirExtend Native iPad Client")
                            .font(.title.bold())
                            .foregroundStyle(.white)
                        TextField("Host IP:Port (e.g. 192.168.1.50:8787)", text: $transport.hostAddress)
                            .textFieldStyle(.roundedBorder)
                            .frame(maxWidth: 360)
                        Button("Connect") {
                            transport.connect()
                        }
                        .buttonStyle(.borderedProminent)
                        Text(transport.statusMessage)
                            .font(.caption)
                            .foregroundStyle(.gray)
                    }
                    .padding()
                }
            }
        }
    }
}
