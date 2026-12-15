# AirWave Intercom

Talk phone-to-phone over Wi-Fi without entering a room code. Includes both the **instant web / PWA app** and a **native Android Jetpack Compose project** ready to build an `.apk` automatically on GitHub (`rudysoobran/AirWave-Intercom`).

## Automatic APK Build on GitHub (No Android Studio Needed)

1. Save or upload all files in this project to your GitHub repository (`rudysoobran/AirWave-Intercom`), making sure the `.github/workflows/build-apk.yml` file and the `android/` folder are included.
2. Open your repository on GitHub and click the **Actions** tab.
3. Select **Build Android APK** (it starts automatically on every push to `main` or `master`, or click **Run workflow** manually).
4. Once the build completes (~1–2 minutes):
   - Download **`AirWave-Intercom-APK`** from the workflow run's **Artifacts** section, or
   - Download **`AirWave-Intercom-debug.apk`** directly from the repository's **Releases** page (`latest`).
5. Transfer the `.apk` file to each Android phone (such as a Samsung Galaxy S20), open it, and allow **Install unknown apps** when prompted.

## Using the Native Android App

- Connect both phones to the **same Wi-Fi network** (or connect one phone to the other phone's mobile hotspot).
- Open **AirWave Intercom** on both phones and allow **Microphone** permission.
- Phones discover each other automatically over Wi-Fi (`NSD` + UDP broadcast)—no pairing code needed.
- Hold **HOLD TO TALK** for walkie-talkie mode, or switch to **Live Call** for hands-free two-way audio.

## Building Locally in Android Studio (Optional)

1. Open the `/android` folder in **Android Studio**.
2. Let Gradle sync (`JDK 17`, `compileSdk 34`).
3. Choose **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

## Running the Web & PWA Version

```bash
npm install
npm run dev
```
