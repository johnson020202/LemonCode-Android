# Android APK, single Web payload

AndroidRuntime starts the local server from the extracted payload and requires `server/www/index.html`. A top-level `assets/www` is staging history, not a second runtime frontend. Without authoritative payload validation, an intact unused copy could hide a broken served page.

```text
packages/web/dist → .android-tools/web-assets/www → runtime-payload.tar:server/www
                                       Gradle APK ← assets/runtime/runtime-payload.tar
                                                 ← assets/android-build.json
```

The Web build owns staging and can migrate a legacy staging directory only if the generated marker matches. The packager distributes one copy of the frontend, its legal files, the local server, Agent and previously bundled plugins. Debug and release verification rejects a duplicate top-level frontend, bad payload digest, missing index or local referenced chunks, missing legal/plugin/Agent entries, or source maps in either layer. No protocol, app ID, or runtime asset lookup changes.

In the existing 5.4.8 build, the unused APK copy has 3,802 entries with 17,901,925 bytes of compressed data (17.07 MiB, excluding ZIP metadata). Existing 5.4.9 measures 17,901,909 bytes. The 5.4.8 runtime payload already contains the actual HTML, Agent and all eight plugin manifests; it also contains 20 declaration-map/AppleDouble files, which have no runtime consumer and are excluded.
