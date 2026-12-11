package com.padbridge.host

import android.content.Context
import android.content.Intent
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.view.Surface

/**
 * Standard Android mirror fallback when Shizuku / Wireless Debugging is not paired.
 */
class MediaProjectionFallback(private val context: Context) {
    private var projection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null

    fun startMirror(
        resultCode: Int,
        data: Intent,
        width: Int,
        height: Int,
        dpi: Int,
        surface: Surface
    ) {
        stop()
        val mgr = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        projection = mgr.getMediaProjection(resultCode, data)
        virtualDisplay = projection?.createVirtualDisplay(
            "PadBridge-Mirror",
            width,
            height,
            dpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            surface,
            null,
            null
        )
    }

    fun stop() {
        virtualDisplay?.release()
        virtualDisplay = null
        projection?.stop()
        projection = null
    }
}
