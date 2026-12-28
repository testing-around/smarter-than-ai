# Sideload the Android APK

This is a **standalone** build of Smarter Then AI (`com.smarterthanai.game`), not Expo Go. Microphone and speech recognition ship inside the APK.

## Install on a phone

1. Download `SmarterThenAI-1.1.7-preview.apk` (versionName **1.1.7**, versionCode **15**, Smarter Then AI branding, Host QR Game on Home, Game Mode at the top of Setup, Multi-Device QR play, 726 playable questions) from https://github.com/testing-around/smarter-than-ai/releases/download/v1.1.7-preview/SmarterThenAI-1.1.7-preview.apk (SHA-256 `21f175958ce9eef2e089ac389306065bd881e165b81a572a552e273cf34e45d8`, 70632733 bytes). Previous: `SmarterThenAI-1.1.6-preview.apk` (1.1.6 / 14).
2. Open the file. If Android blocks it, allow **Install unknown apps** / **Install from this source** for Files, Chrome, or Drive — whichever you used to open the APK.
3. Tap **Install**, then **Open**.

You do not need Expo Go. First launch may ask for microphone / speech permissions if you use shout-out; tap answers always work without the mic.

## Rebuild

**Local (this repo, no Expo login):**

```bash
export ANDROID_HOME="$HOME/android-sdk"
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
npx expo prebuild --platform android --no-install
cd android && ./gradlew assembleRelease
# APK: android/app/build/outputs/apk/release/app-release.apk
```

Use `assembleRelease`, not `assembleDebug`. React Native debug APKs skip the JS bundle (`debuggableVariants`) and need Metro. Release embeds the bundle so the APK is sideloadable without a computer.

**EAS (needs `eas login` or `EXPO_TOKEN`):**

```bash
npx eas-cli build -p android --profile preview
```

The `preview` profile in `eas.json` requests an **APK** (`buildType: apk`), not an AAB.
