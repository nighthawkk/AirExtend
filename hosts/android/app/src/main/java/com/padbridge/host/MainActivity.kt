package com.padbridge.host

import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import rikka.shizuku.Shizuku
import java.net.Inet4Address
import java.net.NetworkInterface

class MainActivity : AppCompatActivity() {
    private lateinit var statusView: TextView

    private val shizukuListener = Shizuku.OnRequestPermissionResultListener { _, grantResult ->
        updateStatus(grantResult == PackageManager.PERMISSION_GRANTED)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Shizuku.addRequestPermissionResultListener(shizukuListener)

        statusView = TextView(this).apply {
            textSize = 16f
            setPadding(48, 64, 48, 32)
        }

        val shizukuBtn = Button(this).apply {
            text = "Grant Shizuku (Extended Display)"
            setOnClickListener {
                if (Shizuku.pingBinder()) {
                    Shizuku.requestPermission(100)
                }
            }
        }

        val startBtn = Button(this).apply {
            text = "Start AirExtend Host (:8787)"
            setOnClickListener {
                ContextCompat.startForegroundService(
                    this@MainActivity,
                    Intent(this@MainActivity, WebRtcHostService::class.java)
                )
                updateStatus()
            }
        }

        setContentView(
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(32, 48, 32, 32)
                addView(statusView)
                addView(shizukuBtn)
                addView(startBtn)
            }
        )
        updateStatus()
    }

    override fun onDestroy() {
        Shizuku.removeRequestPermissionResultListener(shizukuListener)
        super.onDestroy()
    }

    private fun updateStatus(grantedOverride: Boolean? = null) {
        val shizukuRunning = try { Shizuku.pingBinder() } catch (_: Throwable) { false }
        val granted = grantedOverride ?: (shizukuRunning && Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED)
        val ip = findLanIpv4() ?: "Connect Wi-Fi or Hotspot"
        statusView.text = buildString {
            appendLine("AirExtend Android Host")
            appendLine("Shizuku Extended Display: ${if (granted) "READY" else if (shizukuRunning) "Tap Grant Shizuku" else "Not running (Mirror fallback)"}")
            appendLine("Connect receiver to: $ip:8787")
        }
    }

    private fun findLanIpv4(): String? {
        val interfaces = NetworkInterface.getNetworkInterfaces() ?: return null
        for (iface in interfaces) {
            if (!iface.isUp || iface.isLoopback) continue
            for (addr in iface.inetAddresses) {
                if (addr is Inet4Address && !addr.isLoopbackAddress) {
                    return addr.hostAddress
                }
            }
        }
        return null
    }
}
