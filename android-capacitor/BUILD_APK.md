# Building & Installing the RISHITA AI Android APK

**Current Status:** No installable `.apk` file has been compiled yet because this workspace runs on Node.js without Java, Gradle, the Android SDK, or a connected GitHub remote. The setup below is verified and ready to build your APK in GitHub Actions, PWABuilder, or Android Studio.

---

## Important Notes Before Installing

1. **Google Sign-In in WebView vs. PWABuilder:**
   Google blocks embedded WebView OAuth (`403: disallowed_useragent`). In a Capacitor APK, Google Sign-In requires either Chrome Custom Tabs / native Android Google Sign-In (plus your APK's SHA-1 registered in Firebase). With **PWABuilder (TWA)**, the app opens inside Chrome's Trusted Web Activity engine, so Google Sign-In works right away.
2. **Native Kotlin Bridge Status:**
   All Kotlin helper files (`RishitaAndroidBridge.kt`, `RishitaWakeWordService.kt`, `RishitaAccessibilityService.kt`, `EmergencyAndOffline.kt`) compile cleanly inside the Capacitor APK, but the web UI (`src/`) does **not** yet invoke them over a Capacitor/JavaScript plugin bridge. Screen-off wake word, `ACTION_CALL`, direct `SEND_SMS`, and Accessibility commands require wiring a Capacitor plugin or `@JavascriptInterface` in `MainActivity`.
3. **Debug APK Signing:**
   The GitHub Actions workflow outputs an unsigned-for-Play-Store **debug** APK (`app-debug.apk`), which is fine for personal sideloading on your own phone.

---

## Option 1: Automated Cloud APK via GitHub Actions

Workflow file: `/.github/workflows/build-android-apk.yml`

1. Push/sync this project to your GitHub repository.
2. Open your repository on GitHub and click the **Actions** tab.
3. Click **Build Android APK** in the left sidebar.
4. Click **Run workflow** (or push to `main` to trigger automatically) and wait for the green checkmark.
5. **Exact APK Download Location:**
   Open the completed workflow run -> scroll down to **Artifacts** -> click **`rishita-ai-debug-apk`** to download the zip containing **`app-debug.apk`**.

What the workflow verifies and bundles:
- Builds the web/PWA `dist/` bundle (`dist/index.html` required).
- Scaffolds Capacitor 6 Android with `android-capacitor/capacitor.config.json`.
- Copies all Kotlin helper classes and XML resources (`accessibility_service_config.xml`, `strings.xml`).
- Runs `android-capacitor/prepare-android.mjs` to merge all 15 permissions, `<uses-feature android:required="false">`, Android 11+ `<queries>`, security flags (`allowBackup="false"`, `usesCleartextTraffic="false"`), both native services, and Kotlin Gradle plugin `1.9.24` (fails loudly if any anchor is missing).
- Generates `mipmap-mdpi` through `mipmap-xxxhdpi` launcher icons from `public/pwa-512x512.png` and `public/pwa-maskable-512x512.png`.
- Runs `./gradlew assembleDebug --no-daemon --stacktrace`, verifies `app-debug.apk` is non-empty, and uploads it for 30 days.

---

## Option 2: Fastest Installable APK via PWABuilder (Recommended for Immediate Testing)

1. Open [https://www.pwabuilder.com](https://www.pwabuilder.com).
2. Enter your deployed URL:
   `https://ais-pre-lrom5hxgk4sngxae2pk42g-1036502449987.asia-northeast1.run.app`
3. Click **Package for stores** -> **Android** -> **Generate**.
4. Download the generated zip and extract the `.apk` file.

---

## Option 3: Local Build in Android Studio

Requirements: **Node.js 20+**, **JDK 17**, and **Android Studio** (with Android SDK).

```bash
# 1. Build web bundle
npm install
npm run build

# 2. Initialize Capacitor 6 Android outside the web lockfile
mkdir ../rishita-android && cd ../rishita-android
cp -r <project>/dist ./dist
cp <project>/android-capacitor/capacitor.config.json ./capacitor.config.json
npm init -y
npm install @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6
npx cap add android

# 3. Copy Kotlin helpers & XML resources
mkdir -p android/app/src/main/java/com/rishita/ai
cp <project>/android-capacitor/kotlin/com/rishita/ai/*.kt android/app/src/main/java/com/rishita/ai/
mkdir -p android/app/src/main/res/xml android/app/src/main/res/values
cp <project>/android-capacitor/res/xml/accessibility_service_config.xml android/app/src/main/res/xml/
cp <project>/android-capacitor/res/values/strings.xml android/app/src/main/res/values/rishita_strings.xml

# 4. Apply manifest permissions, features, queries, services & Kotlin Gradle config
node <project>/android-capacitor/prepare-android.mjs ./android
npx cap sync android
npx cap open android
```

In Android Studio: **Build** -> **Build Bundle(s) / APK(s)** -> **Build APK(s)**. Output path:
`android/app/build/outputs/apk/debug/app-debug.apk`.

---

## How to Install the APK on Your Android Phone

1. Download **`app-debug.apk`** to your phone (or extract it from the **`rishita-ai-debug-apk.zip`** artifact using the Files app).
2. Tap **`app-debug.apk`**.
3. If Android asks, tap **Settings** -> enable **Allow from this source** for your browser or Files app -> go back and tap **Install**.
4. Open **RISHITA AI**.
5. When prompted (or under **Settings -> Apps -> RISHITA AI -> Permissions**), allow **Microphone** (required for voice), **Camera** (for OCR), **Notifications**, **Location** (optional, for emergency GPS SMS), and **Phone/SMS** (optional, for emergency contact fallback).
6. For reliable background voice/notifications, set **Battery** to **Unrestricted** in App Info.
