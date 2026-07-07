const fs = require("fs");

const p = "app.json";
let raw = fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "");
const j = JSON.parse(raw);
const expo = j.expo || j;

const current = String(expo.version || "1.0.0");
const parts = current.split(".").map(n => Number(n) || 0);
while (parts.length < 3) parts.push(0);
parts[2] += 1;

expo.version = parts.join(".");

expo.android = expo.android || {};
expo.ios = expo.ios || {};

expo.android.versionCode = Number(expo.android.versionCode || 0) + 1;
expo.ios.buildNumber = String(Number(expo.ios.buildNumber || 0) + 1);

fs.writeFileSync(p, JSON.stringify(j, null, 2), "utf8");

const gradlePath = "android/app/build.gradle";
if (fs.existsSync(gradlePath)) {
  let gradle = fs.readFileSync(gradlePath, "utf8").replace(/^\uFEFF/, "");
  gradle = gradle
    .replace(/versionCode\s+\d+/, `versionCode ${expo.android.versionCode}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${expo.version}"`);
  fs.writeFileSync(gradlePath, gradle, "utf8");
}

console.log("Version bumped:");
console.log("version:", expo.version);
console.log("android versionCode:", expo.android.versionCode);
console.log("ios buildNumber:", expo.ios.buildNumber);
