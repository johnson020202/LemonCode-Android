# Lemon Video Studio

An opt-in creator plugin for cutting and assembling short videos from workspace media. Enable it in the plugin manager and run `/video-studio` with the sources, target duration and aspect ratio.

The local CLI requires Node, FFmpeg and ffprobe. Run `inspect <media>`, `render <timeline.json> <output.mp4>`, or `verify <media.mp4> [timeline.json]` from the media workspace. Rendering and verify perform full decoding and return the file's SHA-256. The timeline format is documented in the [skill](skills/video-studio/SKILL.md).

The inspect → timeline → render → verify workflow was informed by [Z.ai Video Agent Kit](https://github.com/zai-org/zcode-plugins/tree/0cc58d6aa29644f50af1d7ac2fa4c4eb7ada95d9/plugins/video-agent-kit). The implementation and packaging here are authored for LCode.
