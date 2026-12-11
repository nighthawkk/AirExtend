import ReplayKit
import SwiftUI

struct ContentView: View {
    @StateObject private var server = SignalingServer(port: 8787)

    var body: some View {
        VStack(spacing: 20) {
            Text("AirExtend iPhone Host")
                .font(.title2.bold())

            Text("Wireless Mirroring via ReplayKit\n(iOS does not allow third-party extended displays)")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)

            BroadcastPickerRepresentable(preferredExtension: "com.padbridge.iphonehost.BroadcastExtension")
                .frame(width: 72, height: 72)

            if let url = server.localUrl {
                VStack(spacing: 6) {
                    Text("Open on iPad Safari:")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Text(url)
                        .font(.headline.monospaced())
                        .textSelection(.enabled)
                }
                .padding()
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 14))
            }

            Text(server.statusText)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding()
        .onAppear {
            server.start()
        }
    }
}

struct BroadcastPickerRepresentable: UIViewRepresentable {
    let preferredExtension: String

    func makeUIView(context: Context) -> RPSystemBroadcastPickerView {
        let picker = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 72, height: 72))
        picker.preferredExtension = preferredExtension
        picker.showsMicrophoneButton = false
        return picker
    }

    func updateUIView(_ uiView: RPSystemBroadcastPickerView, context: Context) {}
}
