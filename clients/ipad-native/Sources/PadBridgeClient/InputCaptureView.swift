import SwiftUI
import UIKit

struct InputCaptureRepresentable: UIViewRepresentable {
    let onPacket: (Data) -> Void

    func makeUIView(context: Context) -> InputCaptureUIView {
        let view = InputCaptureUIView()
        view.onPacket = onPacket
        return view
    }

    func updateUIView(_ uiView: InputCaptureUIView, context: Context) {}
}

/// Captures multi-touch + Apple Pencil and encodes PadBridge binary packets (0x04 Touch).
final class InputCaptureUIView: UIView {
    var onPacket: ((Data) -> Void)?

    override init(frame: CGRect) {
        super.init(frame: frame)
        isMultipleTouchEnabled = true
        backgroundColor = .clear
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        emit(touches: touches, phase: 0)
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
        emit(touches: touches, phase: 1)
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
        emit(touches: touches, phase: 2)
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
        emit(touches: touches, phase: 3)
    }

    private func emit(touches: Set<UITouch>, phase: UInt8) {
        let w = max(1.0, bounds.width)
        let h = max(1.0, bounds.height)
        for touch in touches {
            let loc = touch.location(in: self)
            let nx = UInt16(min(65535, max(0, (loc.x / w) * 65535)))
            let ny = UInt16(min(65535, max(0, (loc.y / h) * 65535)))
            let pointerId = UInt16(truncatingIfNeeded: ObjectIdentifier(touch).hashValue)

            var data = Data(capacity: 8)
            data.append(0x04)
            data.append(phase)
            var pidBE = pointerId.bigEndian
            var xBE = nx.bigEndian
            var yBE = ny.bigEndian
            data.append(Data(bytes: &pidBE, count: 2))
            data.append(Data(bytes: &xBE, count: 2))
            data.append(Data(bytes: &yBE, count: 2))
            onPacket?(data)
        }
    }
}
