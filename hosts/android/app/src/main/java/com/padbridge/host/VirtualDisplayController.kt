package com.padbridge.host

import android.content.Context
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.view.Surface
import rikka.shizuku.Shizuku

/**
 * Creates a true extended secondary display on Android 14–16+ without root using Shizuku.
 * When Shizuku is granted, DisplayManager creates a presentation/desktop VirtualDisplay
 * with its own displayId, enabling multi-window desktop apps on the iPad while keeping
 * the phone screen independent.
 */
class VirtualDisplayController(private val context: Context) {
    private var virtualDisplay: VirtualDisplay? = null

    fun isShizukuReady(): Boolean {
        return try {
            Shizuku.pingBinder() &&
                Shizuku.checkSelfPermission() == android.content.pm.PackageManager.PERMISSION_GRANTED
        } catch (_: Throwable) {
            false
        }
    }

    fun createExtendedDisplay(
        width: Int,
        height: Int,
        dpi: Int,
        surface: Surface
    ): Int? {
        release()
        if (!isShizukuReady()) return null

        val dm = context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
        // VIRTUAL_DISPLAY_FLAG_PUBLIC (1) | OWN_CONTENT_ONLY (8) | PRESENTATION (2) | SUPPORTS_TOUCH (1 << 6)
        // Plus hidden VIRTUAL_DISPLAY_FLAG_TRUSTED (1 << 10) + SHOULD_SHOW_SYSTEM_DECORATIONS (1 << 9) when Shizuku is active
        val baseFlags = DisplayManager.VIRTUAL_DISPLAY_FLAG_PUBLIC or
            DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or
            DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION
        val extendedFlags = baseFlags or (1 shl 6) or (1 shl 9) or (1 shl 10)

        virtualDisplay = try {
            dm.createVirtualDisplay(
                "PadBridge-Extended",
                width,
                height,
                dpi,
                surface,
                extendedFlags
            )
        } catch (_: SecurityException) {
            dm.createVirtualDisplay(
                "PadBridge-Extended",
                width,
                height,
                dpi,
                surface,
                baseFlags
            )
        }

        return virtualDisplay?.display?.displayId
    }

    fun release() {
        virtualDisplay?.release()
        virtualDisplay = null
    }
}
