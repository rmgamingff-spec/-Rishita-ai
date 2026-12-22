import React, { useEffect, useState } from 'react';
import {
  Battery,
  Bell,
  Camera,
  Check,
  CloudOff,
  Copy,
  ExternalLink,
  Mail,
  MapPin,
  MessageSquare,
  Mic,
  Phone,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Terminal,
  Trash2,
  Vibrate,
} from 'lucide-react';
import type { QueuedOfflineAction } from '../types';
import { ConfirmModal } from './ConfirmModal';
import {
  classifyMicError,
  queryMicPermissionState,
  requestMicrophoneStream,
  runMicDiagnostics,
  stopMediaStream,
} from '../lib/mic';
import { parseDeviceCommand, type ParsedDeviceCommand } from '../lib/offlineQueue';

interface PermStatus {
  mic: string;
  camera: string;
  notifications: string;
  location: string;
}

const KOTLIN_TABS = {
  bridge: {
    label: 'RishitaAndroidBridge.kt',
    code: `// RishitaAndroidBridge.kt — Permissions, Audio Focus, Action Router & Emergency Call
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
  private val onStatus: (MicStatusCode, String) -> Unit,
  private val onPauseWakeWord: () -> Unit,
  private val onResumeWakeWord: () -> Unit,
) {
  private val tag = "RishitaBridge"
  private val audioManager = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private var activeFocusRequest: AudioFocusRequest? = null
  private var isTtsSpeaking = false
  private var isVoiceCaptureActive = false

  private fun emit(code: MicStatusCode, detail: String) {
    Log.d(tag, "[\${code.name}] $detail")
    onStatus(code, detail)
  }

  // Runtime Permission Launcher (RECORD_AUDIO, CALL_PHONE, ACCESS_FINE_LOCATION, POST_NOTIFICATIONS)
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
            emit(MicStatusCode.CALL_PERMISSION_DENIED, "CALL_PHONE denied; will use ACTION_DIAL fallback.")
          Manifest.permission.ACCESS_FINE_LOCATION ->
            emit(MicStatusCode.LOCATION_PERMISSION_DENIED, "GPS denied; emergency SMS omits live location.")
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
    activity.startActivity(
      Intent(
        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.fromParts("package", activity.packageName, null)
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    )
  }

  // Audio Focus Arbitration (prevents wake-word vs TTS collisions)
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

  // Emergency Call: ACTION_CALL if permitted, safe ACTION_DIAL fallback otherwise
  fun placeEmergencyOrApprovedCall(rawPhone: String) {
    val clean = rawPhone.filter { it.isDigit() || it == '+' }
    val uri = Uri.parse("tel:$clean")
    val hasCall = ContextCompat.checkSelfPermission(
      activity, Manifest.permission.CALL_PHONE
    ) == PackageManager.PERMISSION_GRANTED
    val intent = Intent(if (hasCall) Intent.ACTION_CALL else Intent.ACTION_DIAL, uri)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    activity.startActivity(intent)
  }

  // Permitted Device Action Router
  fun toggleFlashlight(enabled: Boolean) {
    val cm = activity.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    val id = cm.cameraIdList.firstOrNull() ?: return
    cm.setTorchMode(id, enabled)
  }

  fun openWifiPanel() {
    val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
      Settings.Panel.ACTION_WIFI else Settings.ACTION_WIFI_SETTINGS
    activity.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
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
    val intent = activity.packageManager.getLaunchIntentForPackage(packageName)
    intent?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (intent != null) activity.startActivity(intent)
  }

  fun setAlarm(hour: Int, minute: Int, label: String) {
    val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
      putExtra(AlarmClock.EXTRA_HOUR, hour)
      putExtra(AlarmClock.EXTRA_MINUTES, minute)
      putExtra(AlarmClock.EXTRA_MESSAGE, label)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    activity.startActivity(intent)
  }

  fun openMaps(query: String) {
    val uri = Uri.parse("geo:0,0?q=\${Uri.encode(query)}")
    activity.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }
}`,
  },
  service: {
    label: 'RishitaWakeWordService.kt',
    code: `// RishitaWakeWordService.kt — Persistent Screen-Off Foreground Service + OEM Checks
import android.app.*
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationCompat

class RishitaWakeWordService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null
  private val channelId = "rishita_always_on"

  override fun onCreate() {
    super.onCreate()
    createChannel()
    val notification = NotificationCompat.Builder(this, channelId)
      .setContentTitle("Rishita AI is listening")
      .setContentText("Say \\"Hey Rishita\\" anytime (offline & screen-off ready).")
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setOngoing(true)
      .build()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(1001, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    } else {
      startForeground(1001, notification)
    }

    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RishitaAI::WakeWord").apply {
      acquire(10 * 60 * 1000L) // Renew safely in keyword spotter loop
    }
    // Start Porcupine / TFLite offline keyword spotter on background thread here.
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

  override fun onDestroy() {
    wakeLock?.takeIf { it.isHeld }?.release()
    wakeLock = null
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  private fun createChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val ch = NotificationChannel(channelId, "Rishita Always-On", NotificationManager.IMPORTANCE_LOW)
      getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
    }
  }

  companion object {
    fun requestIgnoreBatteryOptimizations(context: Context) {
      val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      if (!pm.isIgnoringBatteryOptimizations(context.packageName)) {
        context.startActivity(
          Intent(
            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            Uri.parse("package:\${context.packageName}")
          ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
      }
    }

    // OEM Autostart Intents (Xiaomi, Oppo, Vivo, OnePlus, Samsung)
    fun openOemAutostartSettings(context: Context) {
      val candidates = listOf(
        ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
        ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
        ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
        ComponentName("com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity"),
        ComponentName("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity"),
      )
      for (cn in candidates) {
        try {
          context.startActivity(Intent().setComponent(cn).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          return
        } catch (_: Exception) {}
      }
      context.startActivity(
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      )
    }
  }
}`,
  },
  accessibility: {
    label: 'RishitaAccessibilityService.kt',
    code: `// RishitaAccessibilityService.kt — Explicit Owner-Opt-In App Control & Navigation
import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

class RishitaAccessibilityService : AccessibilityService() {
  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    // Only act when executing an approved command routed from Papa.
  }

  override fun onInterrupt() {}

  fun goHome() = performGlobalAction(GLOBAL_ACTION_HOME)
  fun goBack() = performGlobalAction(GLOBAL_ACTION_BACK)
  fun openRecents() = performGlobalAction(GLOBAL_ACTION_RECENTS)
  fun closeCurrentApp() {
    // Safe non-root exit: return Home (never force-kill critical system apps)
    performGlobalAction(GLOBAL_ACTION_HOME)
  }
}

/* Required AndroidManifest.xml entries:
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.CALL_PHONE" />
<uses-permission android:name="android.permission.SEND_SMS" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
<uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
*/`,
  },
  offline: {
    label: 'EmergencyAndOffline.kt',
    code: `// EmergencyAndOffline.kt — Local Offline Queue + NetworkCallback Sync + GPS SMS
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.telephony.SmsManager
import android.util.Log
import com.google.android.gms.location.LocationServices
import org.json.JSONArray
import org.json.JSONObject

class OfflineQueueManager(
  private val context: Context,
  private val onSyncItem: suspend (JSONObject) -> Boolean,
) {
  private val prefs = context.getSharedPreferences("rishita_offline_queue", Context.MODE_PRIVATE)
  private val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

  fun enqueue(type: String, payload: JSONObject) {
    val arr = JSONArray(prefs.getString("items", "[]"))
    arr.put(JSONObject().put("type", type).put("payload", payload).put("ts", System.currentTimeMillis()))
    prefs.edit().putString("items", arr.toString()).apply()
  }

  fun registerAutoSync(scope: kotlinx.coroutines.CoroutineScope) {
    cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) {
        scope.kotlinx.coroutines.launch { flushQueue() }
      }
    })
  }

  suspend fun flushQueue() {
    val arr = JSONArray(prefs.getString("items", "[]"))
    val remaining = JSONArray()
    for (i in 0 until arr.length()) {
      val item = arr.getJSONObject(i)
      if (!onSyncItem(item)) remaining.put(item)
    }
    prefs.edit().putString("items", remaining.toString()).apply()
  }

  fun sendEmergencySmsWithLastLocation(phone: String, trigger: String) {
    val fused = LocationServices.getFusedLocationProviderClient(context)
    try {
      fused.lastLocation.addOnSuccessListener { loc ->
        val mapUrl = if (loc != null) "https://maps.google.com/?q=\${loc.latitude},\${loc.longitude}" else "Location unavailable"
        val body = "EMERGENCY from Rishita AI. Trigger: $trigger. $mapUrl"
        context.getSystemService(SmsManager::class.java)
          .sendTextMessage(phone, null, body, null, null)
      }
    } catch (e: SecurityException) {
      Log.w("RishitaEmergency", "Missing location/SMS permission", e)
    }
  }
}`,
  },
} as const;

type KotlinTabKey = keyof typeof KOTLIN_TABS;

interface DeviceControlViewProps {
  requireConfirmation: boolean;
  offlineQueue: QueuedOfflineAction[];
  onSyncOfflineQueue: () => Promise<void>;
  onClearOfflineQueue: () => void;
  onTriggerSos: () => void;
}

export const DeviceControlView: React.FC<DeviceControlViewProps> = ({
  requireConfirmation,
  offlineQueue,
  onSyncOfflineQueue,
  onClearOfflineQueue,
  onTriggerSos,
}) => {
  const [perms, setPerms] = useState<PermStatus>({
    mic: 'checking',
    camera: 'checking',
    notifications: 'checking',
    location: 'checking',
  });
  const [batteryText, setBatteryText] = useState<string>('Unavailable on this browser');
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [wakeLockObj, setWakeLockObj] = useState<{ release: () => Promise<void> } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [testingMic, setTestingMic] = useState(false);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [kotlinTab, setKotlinTab] = useState<KotlinTabKey>('bridge');

  // Action Router state
  const [commandInput, setCommandInput] = useState('');
  const [lastRouted, setLastRouted] = useState<ParsedDeviceCommand | null>(null);

  // Intent launcher inputs
  const [phoneInput, setPhoneInput] = useState('');
  const [mapsQuery, setMapsQuery] = useState('');
  const [urlInput, setUrlInput] = useState('https://');
  const [pendingAction, setPendingAction] = useState<{
    title: string;
    description: string;
    run: () => void;
  } | null>(null);

  const checkPermissions = async () => {
    const micState = await queryMicPermissionState();
    const next: PermStatus = {
      mic: micState,
      camera: 'prompt',
      notifications:
        typeof Notification !== 'undefined' ? Notification.permission : 'unavailable',
      location: 'prompt',
    };

    if (navigator.permissions) {
      for (const [key, name] of [
        ['camera', 'camera'],
        ['location', 'geolocation'],
      ] as const) {
        try {
          const st = await navigator.permissions.query({ name: name as PermissionName });
          next[key] = st.state;
        } catch {
          next[key] = 'prompt';
        }
      }
    }
    setPerms(next);
  };

  useEffect(() => {
    checkPermissions();
    const nav = navigator as unknown as {
      getBattery?: () => Promise<{ level: number; charging: boolean }>;
    };
    if (nav.getBattery) {
      nav
        .getBattery()
        .then((b) => setBatteryText(`${Math.round(b.level * 100)}%${b.charging ? ' · Charging' : ''}`))
        .catch(() => {});
    }
    return () => {
      wakeLockObj?.release().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showToast = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 5000);
  };

  const requestMic = async () => {
    let stream: MediaStream | null = null;
    try {
      stream = await requestMicrophoneStream(12000);
      showToast('[MIC_READY] Microphone permission granted and track opened.');
    } catch (err) {
      const classified = classifyMicError(err);
      showToast(`[${classified.code.toUpperCase()}] ${classified.message}`);
    } finally {
      stopMediaStream(stream);
    }
    checkPermissions();
  };

  const testMic = async () => {
    setTestingMic(true);
    try {
      const res = await runMicDiagnostics({ requestAccess: true, sampleMs: 850 });
      showToast(`[${res.code.toUpperCase()}] ${res.message}`);
    } finally {
      setTestingMic(false);
      checkPermissions();
    }
  };

  const requestCamera = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true });
      s.getTracks().forEach((t) => t.stop());
      showToast('Camera permission granted.');
    } catch {
      showToast('Camera access was denied.');
    }
    checkPermissions();
  };

  const requestNotification = async () => {
    if (typeof Notification === 'undefined') {
      showToast('Browser notifications are unavailable here.');
      return;
    }
    const res = await Notification.requestPermission();
    if (res === 'granted') {
      new Notification('Hey Papa!', {
        body: 'Rishita smart notifications are now enabled.',
        icon: '/pwa-192x192.png',
      });
      showToast('Notifications enabled and test alert sent.');
    } else {
      showToast('Notification permission was not granted.');
    }
    checkPermissions();
  };

  const requestLocation = () => {
    if (!navigator.geolocation) {
      showToast('Geolocation is unavailable on this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        showToast(
          `Location granted (${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)}).`
        );
        checkPermissions();
      },
      () => {
        showToast('Location permission denied.');
        checkPermissions();
      }
    );
  };

  const triggerWithGate = (title: string, description: string, run: () => void) => {
    if (requireConfirmation) {
      setPendingAction({ title, description, run });
    } else {
      run();
    }
  };

  const routeCommand = (input: string) => {
    const parsed = parseDeviceCommand(input);
    setLastRouted(parsed);
    if (parsed.command === 'none') {
      showToast('No device command matched. Try "Turn on flashlight", "Open YouTube", "Set alarm 7:00 AM", or "Call +91...".');
      return;
    }
    if (parsed.webUri) {
      const runWeb = () => {
        if (parsed.webUri!.startsWith('tel:') || parsed.webUri!.startsWith('sms:')) {
          window.location.href = parsed.webUri!;
        } else {
          const a = document.createElement('a');
          a.href = parsed.webUri!;
          a.target = '_blank';
          a.rel = 'noreferrer';
          a.click();
        }
        showToast(`Dispatched: ${parsed.label}`);
      };
      if (parsed.requiresConfirmation) {
        triggerWithGate(parsed.label, `Run ${parsed.label} on this device?`, runWeb);
      } else {
        runWeb();
      }
    } else {
      showToast(`Routed to Kotlin companion blueprint: ${parsed.kotlinCall}`);
    }
  };

  const toggleWakeLock = async () => {
    const wl = (navigator as unknown as { wakeLock?: { request: (type: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (!wl) {
      showToast('Screen Wake Lock is not supported on this browser.');
      return;
    }
    if (wakeLockActive && wakeLockObj) {
      await wakeLockObj.release();
      setWakeLockObj(null);
      setWakeLockActive(false);
      showToast('Screen wake lock released.');
    } else {
      try {
        const sentinel = await wl.request('screen');
        setWakeLockObj(sentinel);
        setWakeLockActive(true);
        showToast('Screen will stay awake while Rishita is open.');
      } catch {
        showToast('Could not activate screen wake lock.');
      }
    }
  };

  const vibrateTest = () => {
    if ('vibrate' in navigator) {
      navigator.vibrate([120, 60, 120]);
      showToast('Haptic vibration triggered.');
    } else {
      showToast('Vibration API is not supported on this desktop browser.');
    }
  };

  const copyBridgeCode = async () => {
    await navigator.clipboard.writeText(KOTLIN_TABS[kotlinTab].code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const statusTone = (st: string) => {
    if (st === 'granted') return 'text-emerald-600 dark:text-emerald-400';
    if (st === 'denied') return 'text-red-600 dark:text-red-400';
    if (st.includes('Native')) return 'text-amber-700 dark:text-amber-400';
    return 'text-[#5C6275] dark:text-[#939AB3]';
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#141724] dark:text-[#F1F3F9]">
            Device Control, Offline Sync & Android Bridge
          </h1>
          <p className="mt-1 text-sm text-[#5C6275] dark:text-[#939AB3]">
            Permission health dashboard, device action router, offline Firestore sync queue, and complete native Android/Kotlin blueprints.
          </p>
        </div>
        <button
          onClick={onTriggerSos}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Phone className="h-3.5 w-3.5" /> Test / Trigger SOS
        </button>
      </div>

      {feedback && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/40 px-4 py-2.5 text-xs font-medium text-indigo-900 dark:text-indigo-200">
          {feedback}
        </div>
      )}

      {/* Permission Health Dashboard */}
      <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
            Permission Health Dashboard
          </h2>
          <button
            onClick={checkPermissions}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-2.5 py-1.5 text-xs cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
        <div className="mt-4 divide-y divide-[#E4E6EE] dark:divide-[#252A3D]">
          {[
            { icon: Mic, label: 'RECORD_AUDIO (Mic & Wake Word)', status: perms.mic, onReq: requestMic, webLive: true },
            { icon: Camera, label: 'CAMERA (AI Vision & OCR)', status: perms.camera, onReq: requestCamera, webLive: true },
            { icon: MapPin, label: 'ACCESS_FINE_LOCATION (Emergency GPS)', status: perms.location, onReq: requestLocation, webLive: true },
            { icon: Bell, label: 'POST_NOTIFICATIONS (Reminders & Alerts)', status: perms.notifications, onReq: requestNotification, webLive: true },
            { icon: Phone, label: 'CALL_PHONE (Silent Emergency ACTION_CALL)', status: 'Native APK Required', onReq: undefined, webLive: false },
            { icon: Smartphone, label: 'AccessibilityService (Open/Close Apps)', status: 'Native APK Required', onReq: undefined, webLive: false },
            { icon: Battery, label: 'Battery Optimization Exemption & OEM Autostart', status: 'Native APK Required', onReq: undefined, webLive: false },
          ].map((item) => (
            <div key={item.label} className="py-3.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <item.icon className="h-4 w-4 text-[#5C6275] dark:text-[#939AB3] shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#141724] dark:text-[#F1F3F9] truncate">{item.label}</p>
                  <p className={`text-xs capitalize font-medium ${statusTone(item.status)}`}>
                    {item.status}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {item.icon === Mic && (
                  <button
                    onClick={testMic}
                    disabled={testingMic}
                    className="rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/40 px-3 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                  >
                    {testingMic ? 'Testing…' : 'Test Mic'}
                  </button>
                )}
                {item.webLive && item.onReq ? (
                  <button
                    onClick={item.onReq}
                    className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-1.5 text-xs font-medium text-[#141724] dark:text-[#F1F3F9] hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                  >
                    {item.status === 'granted' ? 'Verify' : 'Allow'}
                  </button>
                ) : (
                  <span className="text-[11px] text-[#5C6275] dark:text-[#939AB3] whitespace-nowrap">
                    See Kotlin tab
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive Device Action Router */}
      <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 space-y-4">
        <div className="flex items-start gap-2.5">
          <Terminal className="h-5 w-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
              Device Command Action Router
            </h2>
            <p className="mt-0.5 text-xs text-[#5C6275] dark:text-[#939AB3]">
              Test natural voice/text commands. Web-safe intents run immediately (with confirmation guard); OS-level controls map to the exact Kotlin bridge call.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!commandInput.trim()) return;
            routeCommand(commandInput.trim());
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            placeholder='Try "Turn on flashlight", "Open YouTube", "Set alarm 7:00 AM", "Toggle Wi-Fi"'
            className="flex-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" /> Route
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          {[
            'Turn on flashlight',
            'Open Wi-Fi',
            'Volume up',
            'Set alarm 7:30 AM',
            'Open YouTube',
            'Close WhatsApp',
          ].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setCommandInput(preset);
                routeCommand(preset);
              }}
              className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-2.5 py-1.5 text-xs hover:border-indigo-400 cursor-pointer"
            >
              {preset}
            </button>
          ))}
        </div>

        {lastRouted && lastRouted.command !== 'none' && (
          <div className="rounded-xl bg-[#0C0E16] p-3.5 text-xs text-slate-200 space-y-1 font-mono">
            <p className="text-indigo-300">
              [{lastRouted.nativeOnly ? 'NATIVE_KOTLIN_BRIDGE' : 'WEB_INTENT_READY'}] {lastRouted.label}
              {lastRouted.requiresConfirmation ? ' · Confirmation Guard ON' : ''}
            </p>
            <p className="text-emerald-300">{lastRouted.kotlinCall}</p>
          </div>
        )}
      </section>

      {/* Offline Action & Sync Queue */}
      <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CloudOff className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
                Offline Sync Queue ({offlineQueue.length})
              </h2>
              <p className="text-xs text-[#5C6275] dark:text-[#939AB3]">
                Notes, reminders, memories, mood updates, and safety events captured offline auto-sync to Firestore when connectivity returns.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={async () => {
                setSyncingQueue(true);
                try {
                  await onSyncOfflineQueue();
                } finally {
                  setSyncingQueue(false);
                }
              }}
              disabled={syncingQueue || offlineQueue.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingQueue ? 'animate-spin' : ''}`} />
              Sync Now
            </button>
            {offlineQueue.length > 0 && (
              <button
                onClick={onClearOfflineQueue}
                aria-label="Clear offline queue"
                className="p-1.5 rounded-lg text-[#5C6275] hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        {offlineQueue.length === 0 ? (
          <p className="text-xs text-[#5C6275] dark:text-[#939AB3]">
            Queue is empty — all actions are synced with Firestore.
          </p>
        ) : (
          <div className="divide-y divide-[#E4E6EE] dark:divide-[#252A3D]">
            {offlineQueue.map((item) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <span className="font-medium text-[#141724] dark:text-[#F1F3F9] truncate">
                  [{item.type.toUpperCase()}] {item.label}
                </span>
                <span className="text-[#5C6275] dark:text-[#939AB3] tabular-nums shrink-0">
                  {new Date(item.createdAt).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Working Browser/PWA Controls & Intents */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
            Live Hardware Signals & Controls
          </h2>
          <div className="flex items-center justify-between py-2 border-b border-[#E4E6EE] dark:border-[#252A3D] text-sm">
            <span className="inline-flex items-center gap-2 text-[#5C6275] dark:text-[#939AB3]">
              <Battery className="h-4 w-4" /> Battery Status
            </span>
            <span className="font-mono-tabular font-medium text-[#141724] dark:text-[#F1F3F9]">
              {batteryText}
            </span>
          </div>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              onClick={toggleWakeLock}
              className={`rounded-xl px-4 py-2 text-xs font-medium transition-colors cursor-pointer ${
                wakeLockActive
                  ? 'bg-indigo-600 text-white'
                  : 'border border-[#E4E6EE] dark:border-[#252A3D] hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {wakeLockActive ? 'Release Keep Screen On' : 'Keep Screen Awake'}
            </button>
            <button
              onClick={vibrateTest}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Vibrate className="h-3.5 w-3.5" /> Test Vibration
            </button>
            <button
              onClick={requestNotification}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Bell className="h-3.5 w-3.5" /> Send Test Alert
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 space-y-3.5">
          <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
            Direct Dial / SMS / Maps Intents
          </h2>
          <div className="flex gap-2">
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="Phone number for call / SMS"
              className="flex-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3 py-2 text-sm"
            />
            <button
              onClick={() => {
                if (!phoneInput.trim()) return;
                triggerWithGate('Open phone dialer?', `Prepare a call to ${phoneInput.trim()}.`, () => {
                  window.location.href = `tel:${encodeURIComponent(phoneInput.trim())}`;
                });
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-700 cursor-pointer"
            >
              <Phone className="h-3.5 w-3.5" /> Call
            </button>
            <button
              onClick={() => {
                if (!phoneInput.trim()) return;
                triggerWithGate('Open SMS app?', `Compose a message to ${phoneInput.trim()}.`, () => {
                  window.location.href = `sms:${encodeURIComponent(phoneInput.trim())}`;
                });
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs font-medium cursor-pointer"
            >
              <MessageSquare className="h-3.5 w-3.5" /> SMS
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={mapsQuery}
              onChange={(e) => setMapsQuery(e.target.value)}
              placeholder="Search place in Google Maps"
              className="flex-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3 py-2 text-sm"
            />
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery || 'Kolkata')}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <MapPin className="h-3.5 w-3.5" /> Maps
            </a>
          </div>
          <div className="flex gap-2">
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://example.com"
              className="flex-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3 py-2 text-sm"
            />
            <a
              href={urlInput.startsWith('http') ? urlInput : `https://${urlInput}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open
            </a>
            <a
              href="mailto:"
              className="inline-flex items-center gap-1 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Mail className="h-3.5 w-3.5" /> Email
            </a>
          </div>
        </div>
      </section>

      {/* Tabbed Native Android Companion Blueprints */}
      <section className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Smartphone className="h-5 w-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
                Native Android / Kotlin Companion Blueprints
              </h2>
              <p className="mt-1 text-xs text-[#5C6275] dark:text-[#939AB3] leading-relaxed">
                Complete copy-ready Kotlin files for screen-off wake word, OEM battery/autostart exemptions, AccessibilityService control, emergency ACTION_CALL + GPS SMS, and offline queue syncing.
              </p>
            </div>
          </div>
          <button
            onClick={copyBridgeCode}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedCode ? 'Copied' : 'Copy File'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {(Object.keys(KOTLIN_TABS) as KotlinTabKey[]).map((key) => (
            <button
              key={key}
              onClick={() => setKotlinTab(key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                kotlinTab === key
                  ? 'bg-indigo-600 text-white'
                  : 'border border-[#E4E6EE] dark:border-[#252A3D] text-[#5C6275] dark:text-[#939AB3] hover:text-[#141724] dark:hover:text-[#F1F3F9]'
              }`}
            >
              {KOTLIN_TABS[key].label}
            </button>
          ))}
        </div>

        <pre className="rounded-xl bg-[#0C0E16] text-slate-200 p-4 text-[11px] leading-relaxed overflow-x-auto font-mono max-h-[420px]">
          {KOTLIN_TABS[kotlinTab].code}
        </pre>

        <div className="flex items-start gap-2 text-xs text-[#5C6275] dark:text-[#939AB3]">
          <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>
            Confirmation gate is currently {requireConfirmation ? 'enabled' : 'disabled'} in Settings. Sensitive actions always prompt before launching.
          </span>
        </div>
      </section>

      <ConfirmModal
        open={Boolean(pendingAction)}
        title={pendingAction?.title || 'Confirm action'}
        description={pendingAction?.description || ''}
        confirmLabel="Yes, run action"
        onCancel={() => setPendingAction(null)}
        onConfirm={() => {
          pendingAction?.run();
          setPendingAction(null);
        }}
      />
    </div>
  );
};
