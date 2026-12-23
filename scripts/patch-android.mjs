// Adjust the generated Android project before Gradle runs:
//  - versionCode from the CI run number, versionName from package.json
//  - release builds signed with the debug key so the APK can be sideloaded
//    (Play Store uploads must use a real keystore — see DEPLOYMENT.md)
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const gradlePath = process.argv[2] || "android/app/build.gradle";
if (!existsSync(gradlePath)) {
  console.error(`[patch-android] not found: ${gradlePath}`);
  process.exit(1);
}

const pkg = JSON.parse(await readFile("package.json", "utf8"));
const versionName = pkg.version || "1.0.0";
const versionCode = String(process.env.GITHUB_RUN_NUMBER || Date.now()).slice(0, 9);

let s = await readFile(gradlePath, "utf8");
const before = s;

s = s.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
s = s.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);

if (!/release\s*\{[^}]*signingConfig\s+signingConfigs\.debug/s.test(s)) {
  s = s.replace(/release\s*\{/, "release {\n            signingConfig signingConfigs.debug");
}

await writeFile(gradlePath, s);
console.log(`[patch-android] versionCode=${versionCode} versionName=${versionName} signed=${s !== before}`);
