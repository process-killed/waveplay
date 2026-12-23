// WavePlay — build/distribution settings. Edit these after your first APK release.
export const APP_CONFIG = {
  // Filled automatically by the GitHub Actions release job; keep the "latest" form
  // so the link never changes between versions.
  apkUrl: "https://github.com/process-killed/waveplay/releases/latest/download/waveplay.apk",
  playStoreUrl: "",
  androidVersion: "1.12.0",
  androidMinSdk: "23 (Android 6)",
  androidSize: "~4 MB",
  repoUrl: "https://github.com/process-killed/waveplay",
};

export const hasApk = () => !!APP_CONFIG.apkUrl;
