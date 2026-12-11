package com.padbridge.host

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.StandardCharsets

sealed interface DecodedInput {
    data class MouseMove(val x: Float, val y: Float) : DecodedInput
    data class MouseButton(val button: Int, val pressed: Boolean, val x: Float, val y: Float) : DecodedInput
    data class MouseWheel(val dx: Int, val dy: Int) : DecodedInput
    data class Touch(val phase: Int, val pointerId: Int, val x: Float, val y: Float) : DecodedInput
    data class Key(val pressed: Boolean, val modifiers: Int, val code: String) : DecodedInput
    data class Text(val text: String) : DecodedInput
    data class Ping(val seq: Long, val clientTsMs: Double) : DecodedInput
}

object InputCodec {
    fun decode(buffer: ByteBuffer): DecodedInput? {
        val view = buffer.duplicate().order(ByteOrder.BIG_ENDIAN)
        if (!view.hasRemaining()) return null

        return when (view.get().toInt() and 0xFF) {
            0x01 -> {
                if (view.remaining() < 4) return null
                DecodedInput.MouseMove(
                    x = (view.short.toInt() and 0xFFFF) / 65535f,
                    y = (view.short.toInt() and 0xFFFF) / 65535f
                )
            }
            0x02 -> {
                if (view.remaining() < 6) return null
                DecodedInput.MouseButton(
                    button = view.get().toInt() and 0xFF,
                    pressed = view.get().toInt() != 0,
                    x = (view.short.toInt() and 0xFFFF) / 65535f,
                    y = (view.short.toInt() and 0xFFFF) / 65535f
                )
            }
            0x03 -> {
                if (view.remaining() < 4) return null
                DecodedInput.MouseWheel(
                    dx = view.short.toInt(),
                    dy = view.short.toInt()
                )
            }
            0x04 -> {
                if (view.remaining() < 7) return null
                DecodedInput.Touch(
                    phase = view.get().toInt() and 0xFF,
                    pointerId = view.short.toInt() and 0xFFFF,
                    x = (view.short.toInt() and 0xFFFF) / 65535f,
                    y = (view.short.toInt() and 0xFFFF) / 65535f
                )
            }
            0x05 -> {
                if (view.remaining() < 3) return null
                val pressed = view.get().toInt() != 0
                val modifiers = view.get().toInt() and 0xFF
                val len = view.get().toInt() and 0xFF
                if (view.remaining() < len) return null
                val bytes = ByteArray(len)
                view.get(bytes)
                DecodedInput.Key(pressed, modifiers, String(bytes, StandardCharsets.UTF_8))
            }
            0x06 -> {
                if (view.remaining() < 2) return null
                val len = view.short.toInt() and 0xFFFF
                if (view.remaining() < len) return null
                val bytes = ByteArray(len)
                view.get(bytes)
                DecodedInput.Text(String(bytes, StandardCharsets.UTF_8))
            }
            0x07 -> {
                if (view.remaining() < 12) return null
                DecodedInput.Ping(
                    seq = view.int.toLong() and 0xFFFFFFFFL,
                    clientTsMs = view.double
                )
            }
            else -> null
        }
    }
}
