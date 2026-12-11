package com.padbridge.host

import android.annotation.SuppressLint
import android.hardware.input.InputManager
import android.os.SystemClock
import android.view.InputDevice
import android.view.InputEvent
import android.view.KeyEvent
import android.view.MotionEvent
import rikka.shizuku.ShizukuBinderWrapper
import rikka.shizuku.SystemServiceHelper
import java.lang.reflect.Method

/**
 * Injects touch, mouse, and keyboard events specifically into the extended virtual displayId
 * using Shizuku-privileged IInputManager.injectInputEvent().
 */
class InputInjector {
    private var downTimeMs = 0L
    private var cachedInputManager: Any? = null
    private var injectMethod: Method? = null
    private var setDisplayIdMethod: Method? = null

    init {
        try {
            setDisplayIdMethod = InputEvent::class.java.getMethod("setDisplayId", Int::class.javaPrimitiveType)
        } catch (_: Throwable) {
            setDisplayIdMethod = null
        }
    }

    fun inject(packet: DecodedInput, displayId: Int, width: Int, height: Int) {
        when (packet) {
            is DecodedInput.Touch -> {
                val px = packet.x * width
                val py = packet.y * height
                val now = SystemClock.uptimeMillis()
                val action = when (packet.phase) {
                    0 -> {
                        downTimeMs = now
                        MotionEvent.ACTION_DOWN
                    }
                    1 -> MotionEvent.ACTION_MOVE
                    2 -> MotionEvent.ACTION_UP
                    else -> MotionEvent.ACTION_CANCEL
                }
                val event = MotionEvent.obtain(downTimeMs, now, action, px, py, 0)
                event.source = InputDevice.SOURCE_TOUCHSCREEN
                dispatchToDisplay(event, displayId)
                event.recycle()
            }
            is DecodedInput.MouseMove -> {
                val now = SystemClock.uptimeMillis()
                val event = MotionEvent.obtain(now, now, MotionEvent.ACTION_HOVER_MOVE, packet.x * width, packet.y * height, 0)
                event.source = InputDevice.SOURCE_MOUSE
                dispatchToDisplay(event, displayId)
                event.recycle()
            }
            is DecodedInput.MouseButton -> {
                val now = SystemClock.uptimeMillis()
                if (packet.pressed) downTimeMs = now
                val action = if (packet.pressed) MotionEvent.ACTION_DOWN else MotionEvent.ACTION_UP
                val event = MotionEvent.obtain(downTimeMs, now, action, packet.x * width, packet.y * height, 0)
                event.source = InputDevice.SOURCE_MOUSE
                dispatchToDisplay(event, displayId)
                event.recycle()
            }
            is DecodedInput.Key -> {
                val keyCode = mapDomCodeToAndroidKey(packet.code) ?: return
                val now = SystemClock.uptimeMillis()
                val action = if (packet.pressed) KeyEvent.ACTION_DOWN else KeyEvent.ACTION_UP
                val event = KeyEvent(now, now, action, keyCode, 0)
                dispatchToDisplay(event, displayId)
            }
            is DecodedInput.MouseWheel,
            is DecodedInput.Text,
            is DecodedInput.Ping -> Unit
        }
    }

    @SuppressLint("PrivateApi")
    private fun dispatchToDisplay(event: InputEvent, displayId: Int) {
        try {
            setDisplayIdMethod?.invoke(event, displayId)
            if (cachedInputManager == null) {
                val binder = ShizukuBinderWrapper(SystemServiceHelper.getSystemService("input"))
                val stubClass = Class.forName("android.hardware.input.IInputManager\$Stub")
                val asInterface = stubClass.getMethod("asInterface", android.os.IBinder::class.java)
                cachedInputManager = asInterface.invoke(null, binder)
                injectMethod = cachedInputManager?.javaClass?.getMethod(
                    "injectInputEvent",
                    InputEvent::class.java,
                    Int::class.javaPrimitiveType
                )
            }
            // INJECT_INPUT_EVENT_MODE_ASYNC = 0
            injectMethod?.invoke(cachedInputManager, event, 0)
        } catch (_: Throwable) {
            // Fallback silently if Shizuku permission is revoked
        }
    }

    private fun mapDomCodeToAndroidKey(code: String): Int? = when (code) {
        "Enter", "NumpadEnter" -> KeyEvent.KEYCODE_ENTER
        "Backspace" -> KeyEvent.KEYCODE_DEL
        "Tab" -> KeyEvent.KEYCODE_TAB
        "Space" -> KeyEvent.KEYCODE_SPACE
        "Escape" -> KeyEvent.KEYCODE_ESCAPE
        "ArrowUp" -> KeyEvent.KEYCODE_DPAD_UP
        "ArrowDown" -> KeyEvent.KEYCODE_DPAD_DOWN
        "ArrowLeft" -> KeyEvent.KEYCODE_DPAD_LEFT
        "ArrowRight" -> KeyEvent.KEYCODE_DPAD_RIGHT
        else -> {
            if (code.startsWith("Key") && code.length == 4) {
                KeyEvent.KEYCODE_A + (code[3] - 'A')
            } else if (code.startsWith("Digit") && code.length == 6) {
                KeyEvent.KEYCODE_0 + (code[5] - '0')
            } else null
        }
    }
}
