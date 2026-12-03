// Build-only staging never belongs to Gradle's source asset tree.
export const WEB_STAGING_PATH = ".android-tools/web-assets/www";
export const WEB_LEGAL_FILES = ["LICENSE", "NOTICE.md", "THIRD-PARTY-NOTICES.md"];
export const SERVER_CLI_PLUGINS = [
  "node-repl-host",
  "browser-use-plugin",
  "lemon-workflow-plugin",
  "lcode-cua-plugin",
];
export const SERVER_EXTRA_PLUGINS = [
  "lcode-guide-plugin",
  "plugin-creator-plugin",
  "skill-creator-plugin",
  "lemon-video-studio-plugin",
];
