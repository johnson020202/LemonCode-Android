import { appendFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import defaults from "../../apps/android/version.json" with { type: "json" };

const versionCodeMax = 2_100_000_000;
const signedVersionName =
  /^(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)(?:\.([1-9][0-9]?))?$/u;

function getVersionCode(value) {
  if (!/^[1-9][0-9]{0,9}$/u.test(value) || Number(value) > versionCodeMax) {
    throw new Error("ANDROID_VERSION_CODE must be an integer from 1 to 2100000000");
  }
  return Number(value);
}

export function androidBuildVersion(env) {
  const versionName = env.ANDROID_VERSION_NAME ?? defaults.versionName;
  if (!versionName.trim() || versionName.length > 100 || /\p{Cc}/u.test(versionName)) {
    throw new Error(
      "ANDROID_VERSION_NAME must be a nonempty printable version (max 100 characters)",
    );
  }
  const versionCode = getVersionCode(env.ANDROID_VERSION_CODE ?? defaults.versionCode);
  return { versionName, versionCode };
}

function versionNameParts(value) {
  const parts = signedVersionName.exec(value);
  if (!parts || parts[0] !== value) {
    throw new Error("Android version must be MAJOR.MINOR.PATCH[.REVISION] without leading zeros");
  }
  return parts.slice(1).map((part) => Number(part ?? 0));
}

export function resolveReleaseVersion(env) {
  if (env.GITHUB_EVENT_NAME === "push") {
    const tag = env.GITHUB_REF_NAME;
    if (!tag?.startsWith("android-v"))
      throw new Error("Android version tag must start with android-v");
    const versionName = tag.slice("android-v".length);
    const [major, minor, patch, revision] = versionNameParts(versionName);
    const versionCode = major * 1_000_000 + minor * 10_000 + patch * 100 + revision;
    if (versionCode < 1 || versionCode > versionCodeMax) {
      throw new Error("Android version tag resolves outside the valid versionCode range");
    }
    return { versionName, versionCode };
  }
  const versionName = env.INPUT_NAME;
  const versionCode = env.INPUT_CODE;
  if (!versionName && !versionCode) return androidBuildVersion({});
  if (!versionName || !versionCode) throw new Error("Specify both Android version name and code");
  versionNameParts(versionName);
  return { versionName, versionCode: getVersionCode(versionCode) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { versionName, versionCode } = resolveReleaseVersion(process.env);
  await appendFile(process.env.GITHUB_OUTPUT, `name=${versionName}\ncode=${versionCode}\n`);
}
