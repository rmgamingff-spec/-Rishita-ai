#!/usr/bin/env node
/**
 * Patches a freshly generated Capacitor 6 `android/` directory with:
 * - All required runtime permissions, `<uses-feature android:required="false">`,
 *   `<queries>` (Android 11+ package visibility), security attributes
 *   (`allowBackup="false"`, `usesCleartextTraffic="false"`), and native services.
 * - Kotlin Android Gradle plugin + stdlib matching AGP 8.2 / Gradle 8.2 / JDK 17.
 *
 * Fails loudly if any expected file or anchor is missing.
 */
import fs from 'node:fs';
import path from 'node:path';

const androidRoot = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve('android');
const KOTLIN_VERSION = '1.9.24';

function fail(message) {
  console.error(`[prepare-android] ERROR: ${message}`);
  process.exit(1);
}

function readRequired(filePath) {
  if (!fs.existsSync(filePath)) fail(`Missing required file: ${filePath}`);
  return fs.readFileSync(filePath, 'utf8');
}

function ensureReplaceOnce(content, anchor, replacement, label) {
  if (!content.includes(anchor)) {
    fail(`Could not find expected anchor "${anchor}" in ${label}`);
  }
  return content.replace(anchor, replacement);
}

// 1) Patch AndroidManifest.xml
const manifestPath = path.join(androidRoot, 'app/src/main/AndroidManifest.xml');
let manifest = readRequired(manifestPath);

const permissions = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
  'android.permission.CAMERA',
  'android.permission.CALL_PHONE',
  'android.permission.SEND_SMS',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  'android.permission.WAKE_LOCK',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'com.android.alarm.permission.SET_ALARM',
];

const features = [
  'android.hardware.microphone',
  'android.hardware.camera',
  'android.hardware.telephony',
];

const manifestExtras = [];

for (const perm of permissions) {
  if (!manifest.includes(`android:name="${perm}"`)) {
    manifestExtras.push(`    <uses-permission android:name="${perm}" />`);
  }
}

for (const feat of features) {
  if (!manifest.includes(`android:name="${feat}"`)) {
    manifestExtras.push(`    <uses-feature android:name="${feat}" android:required="false" />`);
  }
}

if (!manifest.includes('<queries>')) {
  manifestExtras.push(`    <queries>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
        <intent>
            <action android:name="android.intent.action.DIAL" />
            <data android:scheme="tel" />
        </intent>
        <intent>
            <action android:name="android.intent.action.CALL" />
            <data android:scheme="tel" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SENDTO" />
            <data android:scheme="smsto" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="geo" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SET_ALARM" />
        </intent>
    </queries>`);
}

if (manifestExtras.length > 0) {
  manifest = ensureReplaceOnce(
    manifest,
    '</manifest>',
    `${manifestExtras.join('\n')}\n</manifest>`,
    manifestPath,
  );
}

// Enforce security flags on <application ...>
const appTagMatch = manifest.match(/<application\b[^>]*>/);
if (!appTagMatch) fail(`Could not find <application> tag in ${manifestPath}`);
let appTag = appTagMatch[0];
if (appTag.includes('android:allowBackup="true"')) {
  appTag = appTag.replace('android:allowBackup="true"', 'android:allowBackup="false"');
} else if (!appTag.includes('android:allowBackup=')) {
  appTag = appTag.replace('<application', '<application\n        android:allowBackup="false"');
}
if (appTag.includes('android:usesCleartextTraffic="true"')) {
  appTag = appTag.replace('android:usesCleartextTraffic="true"', 'android:usesCleartextTraffic="false"');
} else if (!appTag.includes('android:usesCleartextTraffic=')) {
  appTag = appTag.replace('<application', '<application\n        android:usesCleartextTraffic="false"');
}
manifest = manifest.replace(appTagMatch[0], appTag);

// Add Wake Word and Accessibility services
if (!manifest.includes('com.rishita.ai.RishitaWakeWordService')) {
  const servicesXml = `
        <service
            android:name="com.rishita.ai.RishitaWakeWordService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="microphone" />
        <service
            android:name="com.rishita.ai.RishitaAccessibilityService"
            android:exported="false"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_service_config" />
        </service>`;
  manifest = ensureReplaceOnce(
    manifest,
    '</application>',
    `${servicesXml}\n    </application>`,
    manifestPath,
  );
}

fs.writeFileSync(manifestPath, manifest);
console.log(`[prepare-android] Patched ${manifestPath}`);

// 2) Enable Kotlin Android Gradle plugin in root build.gradle
const rootGradlePath = path.join(androidRoot, 'build.gradle');
let rootGradle = readRequired(rootGradlePath);
if (!rootGradle.includes('kotlin-gradle-plugin')) {
  rootGradle = ensureReplaceOnce(
    rootGradle,
    'dependencies {',
    `dependencies {\n        classpath "org.jetbrains.kotlin:kotlin-gradle-plugin:${KOTLIN_VERSION}"`,
    rootGradlePath,
  );
  fs.writeFileSync(rootGradlePath, rootGradle);
  console.log(`[prepare-android] Added Kotlin Gradle plugin ${KOTLIN_VERSION} to ${rootGradlePath}`);
}

// 3) Enable kotlin-android plugin, jvmTarget 17, and kotlin-stdlib in app/build.gradle
const appGradlePath = path.join(androidRoot, 'app/build.gradle');
let appGradle = readRequired(appGradlePath);
if (!appGradle.includes('kotlin-android')) {
  const pluginAnchor = appGradle.includes("apply plugin: 'com.android.application'")
    ? "apply plugin: 'com.android.application'"
    : 'apply plugin: "com.android.application"';
  appGradle = ensureReplaceOnce(
    appGradle,
    pluginAnchor,
    `${pluginAnchor}\napply plugin: 'kotlin-android'`,
    appGradlePath,
  );
}
if (!appGradle.includes('kotlinOptions')) {
  appGradle = ensureReplaceOnce(
    appGradle,
    'android {',
    `android {\n    kotlinOptions {\n        jvmTarget = '17'\n    }`,
    appGradlePath,
  );
}
if (!appGradle.includes('kotlin-stdlib')) {
  appGradle = ensureReplaceOnce(
    appGradle,
    'dependencies {',
    `dependencies {\n    implementation "org.jetbrains.kotlin:kotlin-stdlib:${KOTLIN_VERSION}"`,
    appGradlePath,
  );
}
fs.writeFileSync(appGradlePath, appGradle);
console.log(`[prepare-android] Patched ${appGradlePath}`);
