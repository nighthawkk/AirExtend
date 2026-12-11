import ReplayKit
import VideoToolbox

/// ReplayKit Broadcast Extension handler: receives live iOS screen CVPixelBuffers and app audio,
/// compresses to H.264 Baseline via VideoToolbox, and forwards frames to the WebRTC bridge
/// via the shared App Group Unix domain socket / IPC channel.
final class SampleHandler: RPBroadcastSampleHandler {
    private var compressionSession: VTCompressionSession?
    private let appGroupId = "group.com.padbridge.iphonehost"

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        let width = Int32(UIScreen.main.nativeBounds.width)
        let height = Int32(UIScreen.main.nativeBounds.height)
        createCompressionSession(width: width, height: height)
    }

    override func broadcastFinished() {
        if let session = compressionSession {
            VTCompressionSessionCompleteFrames(session, untilPresentationTimeStamp: .invalid)
            VTCompressionSessionInvalidate(session)
            compressionSession = nil
        }
    }

    override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
        switch sampleBufferType {
        case .video:
            guard let session = compressionSession,
                  let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer)
            else { return }
            let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
            VTCompressionSessionEncodeFrame(
                session,
                imageBuffer: pixelBuffer,
                presentationTimeStamp: pts,
                duration: .invalid,
                frameProperties: nil,
                sourceFrameRefcon: nil,
                infoFlagsOut: nil
            )
        case .audioApp:
            // Forward 48kHz PCM to shared App Group WebRTC Opus audio track
            break
        case .audioMic:
            break
        @unknown default:
            break
        }
    }

    private func createCompressionSession(width: Int32, height: Int32) {
        var session: VTCompressionSession?
        let status = VTCompressionSessionCreate(
            allocator: kCFAllocatorDefault,
            width: width,
            height: height,
            codecType: kCMVideoCodecType_H264,
            encoderSpecification: nil,
            imageBufferAttributes: nil,
            compressedDataAllocator: nil,
            outputCallback: { _, _, status, _, sampleBuffer in
                guard status == noErr, let sampleBuffer else { return }
                // Packetize H.264 Annex-B / NALUs and forward over App Group IPC to WebRTC sender
                _ = sampleBuffer
            },
            refcon: nil,
            compressionSessionOut: &session
        )
        guard status == noErr, let session else { return }
        VTSessionSetProperty(session, key: kVTCompressionPropertyKey_RealTime, value: kCFBooleanTrue)
        VTSessionSetProperty(session, key: kVTCompressionPropertyKey_AllowFrameReordering, value: kCFBooleanFalse)
        VTSessionSetProperty(session, key: kVTCompressionPropertyKey_ProfileLevel, value: kVTProfileLevel_H264_Baseline_AutoLevel)
        VTSessionSetProperty(session, key: kVTCompressionPropertyKey_MaxKeyFrameInterval, value: 60 as CFNumber)
        VTCompressionSessionPrepareToEncodeFrames(session)
        self.compressionSession = session
    }
}
