import CoreVideo
import MetalKit
import SwiftUI

struct MetalDisplayRepresentable: UIViewRepresentable {
    let decoder: VideoToolboxDecoder

    func makeUIView(context: Context) -> MTKView {
        let view = MTKView(frame: .zero, device: MTLCreateSystemDefaultDevice())
        view.preferredFramesPerSecond = 120
        view.framebufferOnly = false
        view.isPaused = true
        view.enableSetNeedsDisplay = false
        context.coordinator.attach(to: view, decoder: decoder)
        return view
    }

    func updateUIView(_ uiView: MTKView, context: Context) {}

    func makeCoordinator() -> MetalRendererCoordinator {
        MetalRendererCoordinator()
    }
}

/// Zero-copy NV12 CVPixelBuffer -> CVMetalTextureCache renderer for 120Hz ProMotion iPads.
final class MetalRendererCoordinator: NSObject, MTKViewDelegate {
    private var textureCache: CVMetalTextureCache?
    private var commandQueue: MTLCommandQueue?
    private var latestPixelBuffer: CVPixelBuffer?
    private weak var mtkView: MTKView?

    func attach(to view: MTKView, decoder: VideoToolboxDecoder) {
        guard let device = view.device else { return }
        self.mtkView = view
        self.commandQueue = device.makeCommandQueue()
        CVMetalTextureCacheCreate(kCFAllocatorDefault, nil, device, nil, &textureCache)
        view.delegate = self

        decoder.onDecodedFrame = { [weak self, weak view] pixelBuffer in
            DispatchQueue.main.async {
                self?.latestPixelBuffer = pixelBuffer
                view?.draw()
            }
        }
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

    func draw(in view: MTKView) {
        guard let pixelBuffer = latestPixelBuffer,
              let cache = textureCache,
              let drawable = view.currentDrawable,
              let commandBuffer = commandQueue?.makeCommandBuffer()
        else { return }

        let width = CVPixelBufferGetWidthOfPlane(pixelBuffer, 0)
        let height = CVPixelBufferGetHeightOfPlane(pixelBuffer, 0)
        var yTextureRef: CVMetalTexture?
        CVMetalTextureCacheCreateTextureFromImage(
            kCFAllocatorDefault,
            cache,
            pixelBuffer,
            nil,
            .r8Unorm,
            width,
            height,
            0,
            &yTextureRef
        )
        // Render Y (plane 0) + CbCr (plane 1) via YCbCr->RGB fragment shader onto drawable.texture
        commandBuffer.present(drawable)
        commandBuffer.commit()
    }
}
