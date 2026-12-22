package com.rishita.ai

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.provider.AlarmClock
import android.provider.Settings
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat

enum class MicStatusCode {
    MIC_READY,
    MIC_PERMISSION_DENIED,
    MIC_PERM_PERMANENTLY_DENIED,
    MIC_AUDIO_FOCUS_GRANTED,
    MIC_AUDIO_FOCUS_LOST,
    MIC_BUSY,
    WAKE_PAUSED_FOR_TTS,
    WAKE_RESUMED_AFTER_TTS,
    CALL_PERMISSION_DENIED,
    LOCATION_PERMISSION_DENIED,
    NOTIFICATION_PERMISSION_DENIED,
}

class RishitaAndroidBridge(
    private val activity: ComponentActivity,
    private val onStatus: (MicStatusCode, String) -> Unit = { _, _ -> },
    private val onPauseWakeWord: () -> Unit = {},
    private val onResumeWakeWord: () -> Unit = {},
) {
    private val tag = "RishitaBridge"
    private val audioManager by lazy {
        activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    }
    private var activeFocusRequest: AudioFocusRequest? = null
    private var isTtsSpeaking = false
    private var isVoiceCaptureActive = false

    private fun emit(code: MicStatusCode, detail: String) {
        Log.d(tag, "[${code.name}] $detail")
        onStatus(code, detail)
    }

    private val multiPermLauncher = activity.registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        results.forEach { (perm, granted) ->
            if (!granted) {
                val permanent = !activity.shouldShowRequestPermissionRationale(perm)
                when (perm) {
                    Manifest.permission.RECORD_AUDIO -> {
                        emit(
                            if (permanent) MicStatusCode.MIC_PERM_PERMANENTLY_DENIED else MicStatusCode.MIC_PERMISSION_DENIED,
                            "RECORD_AUDIO denied (permanent=$permanent)."
                        )
                        if (permanent) openAppSettings()
                    }
                    Manifest.permission.CALL_PHONE ->
                        emit(MicStatusCode.CALL_PERMISSION_DENIED, "CALL_PHONE denied; ACTION_DIAL fallback active.")
                    Manifest.permission.ACCESS_FINE_LOCATION ->
                        emit(MicStatusCode.LOCATION_PERMISSION_DENIED, "GPS denied; SMS will omit coordinates.")
                    Manifest.permission.POST_NOTIFICATIONS ->
                        emit(MicStatusCode.NOTIFICATION_PERMISSION_DENIED, "POST_NOTIFICATIONS denied.")
                }
            } else if (perm == Manifest.permission.RECORD_AUDIO) {
                emit(MicStatusCode.MIC_READY, "RECORD_AUDIO granted.")
            }
        }
    }

    fun requestCorePermissions() {
        val perms = mutableListOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.CALL_PHONE,
            Manifest.permission.ACCESS_FINE_LOCATION,
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val missing = perms.filter {
            ContextCompat.checkSelfPermission(activity, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) emit(MicStatusCode.MIC_READY, "All core runtime permissions granted.")
        else multiPermLauncher.launch(missing.toTypedArray())
    }

    fun openAppSettings() {
        runCatching {
            activity.startActivity(
                Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", activity.packageName, null)
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        }
    }

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_LOSS,
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                emit(MicStatusCode.MIC_AUDIO_FOCUS_LOST, "Focus lost ($change); pausing wake word.")
                onPauseWakeWord()
            }
            AudioManager.AUDIOFOCUS_GAIN -> {
                if (!isTtsSpeaking && !isVoiceCaptureActive) {
                    emit(MicStatusCode.WAKE_RESUMED_AFTER_TTS, "Focus regained; resuming wake word.")
                    onResumeWakeWord()
                }
            }
        }
    }

    fun pauseWakeWordForTts() {
        isTtsSpeaking = true
        onPauseWakeWord()
        emit(MicStatusCode.WAKE_PAUSED_FOR_TTS, "Paused wake word for TTS.")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .setOnAudioFocusChangeListener(focusListener)
                .build()
            activeFocusRequest = req
            val res = audioManager.requestAudioFocus(req)
            emit(
                if (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) MicStatusCode.MIC_AUDIO_FOCUS_GRANTED else MicStatusCode.MIC_BUSY,
                "requestAudioFocus=$res"
            )
        }
    }

    fun resumeWakeWordAfterTts() {
        isTtsSpeaking = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            activeFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
            activeFocusRequest = null
        }
        if (!isVoiceCaptureActive) {
            emit(MicStatusCode.WAKE_RESUMED_AFTER_TTS, "Resumed wake word after TTS.")
            onResumeWakeWord()
        }
    }

    fun placeEmergencyOrApprovedCall(rawPhone: String) {
        val clean = rawPhone.filter { it.isDigit() || it == '+' }
        if (clean.isEmpty()) return
        val uri = Uri.parse("tel:$clean")
        val hasCall = ContextCompat.checkSelfPermission(
            activity, Manifest.permission.CALL_PHONE
        ) == PackageManager.PERMISSION_GRANTED
        val intent = Intent(if (hasCall) Intent.ACTION_CALL else Intent.ACTION_DIAL, uri)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { activity.startActivity(intent) }
            .onFailure { Log.w(tag, "Unable to launch dialer: ${it.message}") }
    }

    fun toggleFlashlight(enabled: Boolean) {
        runCatching {
            val cm = activity.getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val id = cm.cameraIdList.firstOrNull() ?: return
            cm.setTorchMode(id, enabled)
        }.onFailure { Log.w(tag, "Flashlight toggle failed: ${it.message}") }
    }

    fun openWifiPanel() {
        val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
            Settings.Panel.ACTION_WIFI else Settings.ACTION_WIFI_SETTINGS
        runCatching {
            activity.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.onFailure { Log.w(tag, "Unable to open Wi-Fi panel: ${it.message}") }
    }

    fun adjustVolume(direction: String) {
        val op = when (direction) {
            "down" -> AudioManager.ADJUST_LOWER
            "mute" -> AudioManager.ADJUST_MUTE
            else -> AudioManager.ADJUST_RAISE
        }
        audioManager.adjustStreamVolume(AudioManager.STREAM_MUSIC, op, AudioManager.FLAG_SHOW_UI)
    }

    fun launchApp(packageName: String) {
        runCatching {
            val intent = activity.packageManager.getLaunchIntentForPackage(packageName)
            intent?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (intent != null) activity.startActivity(intent)
        }.onFailure { Log.w(tag, "Unable to launch $packageName: ${it.message}") }
    }

    fun setAlarm(hour: Int, minute: Int, label: String) {
        val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
            putExtra(AlarmClock.EXTRA_HOUR, hour)
            putExtra(AlarmClock.EXTRA_MINUTES, minute)
            putExtra(AlarmClock.EXTRA_MESSAGE, label)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { activity.startActivity(intent) }
            .onFailure { Log.w(tag, "Unable to set alarm: ${it.message}") }
    }

    fun openMaps(query: String) {
        val uri = Uri.parse("geo:0,0?q=${Uri.encode(query)}")
        runCatching {
            activity.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.onFailure { Log.w(tag, "Unable to open Maps: ${it.message}") }
    }
}
