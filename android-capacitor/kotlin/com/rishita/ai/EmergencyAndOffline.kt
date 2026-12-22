package com.rishita.ai

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.telephony.SmsManager
import android.util.Log
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * Offline action queue backed by SharedPreferences with automatic sync callback
 * when internet connectivity returns, plus last-known GPS emergency SMS helper.
 *
 * Uses only standard Android SDK APIs (no Google Play Services dependency needed).
 */
class OfflineQueueManager(
    context: Context,
    private val onFlushRequested: (List<JSONObject>) -> Unit = {},
) {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val connectivityManager =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    @Synchronized
    fun enqueue(actionType: String, payload: JSONObject = JSONObject()) {
        val queue = readQueue()
        val item = JSONObject().apply {
            put("id", "act_${System.currentTimeMillis()}_${queue.length()}")
            put("type", actionType)
            put("payload", payload)
            put("createdAt", System.currentTimeMillis())
        }
        queue.put(item)
        while (queue.length() > MAX_QUEUE_SIZE) {
            queue.remove(0)
        }
        prefs.edit().putString(KEY_QUEUE, queue.toString()).apply()
        Log.d(TAG, "Queued offline action: $actionType (total=${queue.length()})")
    }

    @Synchronized
    fun pendingItems(): List<JSONObject> {
        val queue = readQueue()
        return List(queue.length()) { index -> queue.getJSONObject(index) }
    }

    @Synchronized
    fun clearQueue() {
        prefs.edit().remove(KEY_QUEUE).apply()
    }

    fun isOnline(): Boolean {
        val network = connectivityManager.activeNetwork ?: return false
        val caps = connectivityManager.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    fun startConnectivityMonitor() {
        if (networkCallback != null) return
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                val items = pendingItems()
                if (items.isNotEmpty()) {
                    Log.d(TAG, "Network restored; flushing ${items.size} queued actions.")
                    onFlushRequested(items)
                }
            }
        }
        networkCallback = callback
        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        connectivityManager.registerNetworkCallback(request, callback)
    }

    fun stopConnectivityMonitor() {
        networkCallback?.let {
            runCatching { connectivityManager.unregisterNetworkCallback(it) }
        }
        networkCallback = null
    }

    private fun readQueue(): JSONArray {
        val raw = prefs.getString(KEY_QUEUE, "[]") ?: "[]"
        return runCatching { JSONArray(raw) }.getOrElse { JSONArray() }
    }

    companion object {
        private const val TAG = "RishitaOfflineQueue"
        private const val PREFS_NAME = "rishita_offline_prefs"
        private const val KEY_QUEUE = "queued_actions"
        private const val MAX_QUEUE_SIZE = 100
    }
}

object EmergencyHelper {
    private const val TAG = "RishitaEmergency"

    fun getLastKnownLocation(context: Context): Location? {
        val fineGranted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val coarseGranted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        if (!fineGranted && !coarseGranted) return null

        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val providers = lm.getProviders(true)
        var best: Location? = null
        for (provider in providers) {
            val candidate = runCatching { lm.getLastKnownLocation(provider) }.getOrNull() ?: continue
            if (best == null || candidate.accuracy < best.accuracy) {
                best = candidate
            }
        }
        return best
    }

    fun sendEmergencySms(
        context: Context,
        rawPhone: String,
        messagePrefix: String = "Emergency from RISHITA AI — Papa needs help.",
    ): Boolean {
        val cleanPhone = rawPhone.filter { it.isDigit() || it == '+' }
        if (cleanPhone.isEmpty()) return false

        val location = getLastKnownLocation(context)
        val fullText = if (location != null) {
            "$messagePrefix Location: https://maps.google.com/?q=${location.latitude},${location.longitude}"
        } else {
            messagePrefix
        }

        val hasSmsPermission = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.SEND_SMS
        ) == PackageManager.PERMISSION_GRANTED

        return if (hasSmsPermission) {
            runCatching {
                val smsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    context.getSystemService(SmsManager::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    SmsManager.getDefault()
                }
                val parts = smsManager.divideMessage(fullText)
                smsManager.sendMultipartTextMessage(cleanPhone, null, parts, null, null)
                Log.d(TAG, "Emergency SMS sent to $cleanPhone")
                true
            }.getOrElse { err ->
                Log.w(TAG, "Direct SMS failed, opening SMS composer: ${err.message}")
                openSmsComposer(context, cleanPhone, fullText)
                false
            }
        } else {
            openSmsComposer(context, cleanPhone, fullText)
            false
        }
    }

    private fun openSmsComposer(context: Context, phone: String, body: String) {
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$phone")).apply {
            putExtra("sms_body", body)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { context.startActivity(intent) }
    }
}
