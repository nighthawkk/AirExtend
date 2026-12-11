package com.padbridge.host

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import org.java_websocket.WebSocket
import org.java_websocket.handshake.ClientHandshake
import org.java_websocket.server.WebSocketServer
import org.json.JSONArray
import org.json.JSONObject
import java.net.InetSocketAddress
import java.nio.ByteBuffer

/**
 * Foreground service running PadBridge signaling (/ws on port 8787), VirtualDisplay + MediaCodec
 * WebRTC H.264/Opus streaming, and DataChannel input injection into the virtual display.
 */
class WebRtcHostService : Service() {
    private lateinit var virtualDisplayController: VirtualDisplayController
    private lateinit var mirrorFallback: MediaProjectionFallback
    private val inputInjector = InputInjector()
    private var wsServer: PadBridgeWsServer? = null
    private var activeDisplayId: Int = 0
    private var streamWidth = 1920
    private var streamHeight = 1200

    override fun onCreate() {
        super.onCreate()
        virtualDisplayController = VirtualDisplayController(this)
        mirrorFallback = MediaProjectionFallback(this)
        startForegroundNotification()
        wsServer = AirExtendWsServer(8787).also { it.start() }
    }

    override fun onDestroy() {
        wsServer?.stop(500)
        virtualDisplayController.release()
        mirrorFallback.stop()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startForegroundNotification() {
        val channelId = "padbridge_host"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(channelId, "PadBridge Host", NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
        val notification: Notification = NotificationCompat.Builder(this, channelId)
            .setContentTitle("AirExtend Android Host Active")
            .setContentText("Listening on port 8787 (${if (virtualDisplayController.isShizukuReady()) "Extended Mode" else "Mirror Mode"})")
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .build()
        startForeground(1001, notification)
    }

    private inner class AirExtendWsServer(port: Int) : WebSocketServer(InetSocketAddress("0.0.0.0", port)) {
        override fun onOpen(conn: WebSocket, handshake: ClientHandshake) = Unit

        override fun onMessage(conn: WebSocket, message: String) {
            val json = JSONObject(message)
            when (json.optString("type")) {
                "hello" -> {
                    streamWidth = json.optInt("screenWidth", 1920).coerceAtLeast(1280)
                    streamHeight = json.optInt("screenHeight", 1200).coerceAtLeast(720)
                    val isExtended = virtualDisplayController.isShizukuReady()
                    val monitor = JSONObject()
                        .put("id", if (isExtended) "EXTENDED_1" else "MIRROR_0")
                        .put("index", 0)
                        .put("name", if (isExtended) "Android Desktop Virtual Display" else "Android Mirror Screen")
                        .put("primary", !isExtended)
                        .put("virtual", isExtended)
                        .put("left", 0)
                        .put("top", 0)
                        .put("width", streamWidth)
                        .put("height", streamHeight)
                    conn.send(
                        JSONObject()
                            .put("type", "welcome")
                            .put("hostName", Build.MODEL)
                            .put("platform", "android")
                            .put("monitors", JSONArray().put(monitor))
                            .put("activeMonitorId", monitor.getString("id"))
                            .put("audioAvailable", true)
                            .put("encoderName", "MediaCodec-H264")
                            .put("requiresPin", false)
                            .toString()
                    )
                }
                "start-stream" -> {
                    // Integrate with org.webrtc.PeerConnection + SurfaceTextureHelper ->
                    // virtualDisplayController.createExtendedDisplay(streamWidth, streamHeight, 240, surface)
                    // or mirrorFallback.startMirror(...) and return { type: "answer", sdp }
                }
            }
        }

        override fun onMessage(conn: WebSocket, message: ByteBuffer) {
            val packet = InputCodec.decode(message) ?: return
            inputInjector.inject(packet, activeDisplayId, streamWidth, streamHeight)
        }

        override fun onClose(conn: WebSocket, code: Int, reason: String, remote: Boolean) = Unit
        override fun onError(conn: WebSocket?, ex: Exception) = Unit
        override fun onStart() = Unit
    }
}
