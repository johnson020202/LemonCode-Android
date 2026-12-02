import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { link, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const sizes = { "9:16": [720, 1280], "16:9": [1280, 720] };
const fps = 30;
const maxDuration = 120;
const maxClips = 20;
const stillFormats = new Set([".png", ".jpg", ".jpeg", ".webp", ".ppm"]);
const videoFormats = new Set([".mp4", ".mov", ".webm", ".mkv", ".m4v"]);
const formatWhitelist = "mov,matroska,webm,image2,png_pipe,jpeg_pipe,webp_pipe,ppm_pipe";

async function run(tool, args, cwd) {
  try {
    const { stdout } = await exec(tool, args, {
      cwd,
      windowsHide: true,
      timeout: 300_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`${tool} is required on PATH`);
    throw new Error(`${tool} failed: ${error.stderr?.trim().slice(-1000) || error.message}`);
  }
}

function assertWithinWorkspace(root, path) {
  const rel = relative(root, path);
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error("Path must stay within the workspace");
  }
}

function workspacePath(root, name) {
  if (typeof name !== "string" || !name.trim() || isAbsolute(name)) {
    throw new Error("Provide a relative workspace path");
  }
  const path = resolve(root, name);
  assertWithinWorkspace(root, path);
  return path;
}

async function inputFile(root, name) {
  const path = await realpath(workspacePath(root, name));
  assertWithinWorkspace(root, path);
  if (!(await stat(path)).isFile()) throw new Error("Expected a workspace file");
  return path;
}

async function probe(path, cwd) {
  const stdout = await run(
    "ffprobe",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file,pipe",
      "-format_whitelist",
      formatWhitelist,
      "-show_entries",
      "format=duration:stream=codec_type,codec_name,width,height,r_frame_rate",
      "-of",
      "json",
      path,
    ],
    cwd,
  );
  const result = JSON.parse(stdout);
  const duration = Number(result.format?.duration);
  const video = result.streams.find((stream) => stream.codec_type === "video");
  const audio = result.streams.find((stream) => stream.codec_type === "audio");
  if (!video) throw new Error("Expected media with a video or image stream");
  return { duration: Number.isFinite(duration) ? duration : null, video, audio };
}

function readTimeline(data) {
  if (
    !data ||
    typeof data.aspect !== "string" ||
    !Object.hasOwn(sizes, data.aspect) ||
    !Array.isArray(data.clips) ||
    !data.clips.length ||
    data.clips.length > maxClips
  ) {
    throw new Error("Timeline needs aspect 9:16 or 16:9 and 1–20 clips");
  }
  let frames = 0;
  const clips = data.clips.map((clip) => {
    const { source, start = 0, duration } = clip ?? {};
    if (!Number.isFinite(start) || start < 0 || !Number.isFinite(duration) || duration < 1 / fps) {
      throw new Error("Clip start or duration is invalid");
    }
    const clipFrames = Math.round(duration * fps);
    frames += clipFrames;
    const extension = typeof source === "string" ? extname(source).toLowerCase() : "";
    const still = stillFormats.has(extension);
    if ((!still && !videoFormats.has(extension)) || (still && start !== 0)) {
      throw new Error("Clip source must be a supported still or video; stills start at zero");
    }
    return { source, start, duration, clipFrames, still };
  });
  if (
    frames > maxDuration * fps ||
    clips.reduce((sum, clip) => sum + clip.duration, 0) > maxDuration
  ) {
    throw new Error("Timeline duration exceeds 120 seconds");
  }
  return { size: sizes[data.aspect], frames, clips };
}

async function timelineAt(root, name) {
  const file = await inputFile(root, name);
  if ((await stat(file)).size > 64 * 1024) throw new Error("Timeline file is too large");
  return readTimeline(JSON.parse(await readFile(file, "utf8")));
}

async function verifyMedia(path, cwd, expected) {
  const before = await stat(path, { bigint: true });
  const facts = await probe(path, cwd);
  const [rate, denominator] = String(facts.video.r_frame_rate).split("/").map(Number);
  const validSize = (expected ? [expected.size] : Object.values(sizes)).some(
    ([width, height]) => width === facts.video.width && height === facts.video.height,
  );
  if (
    !validSize ||
    facts.video.codec_name !== "h264" ||
    facts.audio?.codec_name !== "aac" ||
    rate / denominator !== fps ||
    facts.duration === null ||
    facts.duration <= 0 ||
    facts.duration > maxDuration + 0.15 ||
    (expected && Math.abs(facts.duration - expected.frames / fps) > 0.15)
  )
    throw new Error("Rendered MP4 failed size, codec or duration validation");
  // 探测元数据不能证明帧可解码；提交前和独立 QC 均完整解码，坏帧不能带着成功标记交付。
  await run(
    "ffmpeg",
    [
      "-v",
      "error",
      "-nostdin",
      "-xerror",
      "-err_detect",
      "explode",
      "-protocol_whitelist",
      "file,pipe",
      "-format_whitelist",
      formatWhitelist,
      "-i",
      path,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
      "-f",
      "null",
      "-",
    ],
    cwd,
  );
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  const after = await stat(path, { bigint: true });
  if (before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs)
    throw new Error("Media changed during validation");
  return { verified: true, ...facts, bytes: Number(after.size), sha256: hash.digest("hex") };
}

async function render(root, timelineName, outputName) {
  const {
    size: [width, height],
    frames,
    clips,
  } = await timelineAt(root, timelineName);
  const output = workspacePath(root, outputName);
  const outputDir = await realpath(dirname(output));
  assertWithinWorkspace(root, outputDir);
  if (extname(output).toLowerCase() !== ".mp4") throw new Error("Output must be an MP4");
  try {
    await stat(output);
    throw new Error("Output already exists");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const sources = await Promise.all(clips.map((clip) => inputFile(root, clip.source)));
  const metadata = [];
  for (const [index, source] of sources.entries()) {
    const facts = await probe(source, root);
    const clip = clips[index];
    if (
      !clip.still &&
      (facts.duration === null || clip.start + clip.duration > facts.duration + 0.001)
    ) {
      throw new Error(`Clip ${index + 1} exceeds its source duration`);
    }
    metadata.push(facts);
  }

  const scratch = await mkdtemp(join(outputDir, ".lemon-video-"));
  try {
    const parts = [];
    for (const [index, clip] of clips.entries()) {
      const audio = Boolean(metadata[index].audio) && !clip.still;
      const part = `part-${index}.mp4`;
      const duration = (clip.clipFrames / fps).toFixed(6);
      const videoFilter = [
        `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
        "setsar=1",
        `fps=${fps}`,
        "format=yuv420p",
        "tpad=stop_mode=clone:stop_duration=0.05",
      ].join(",");
      await run(
        "ffmpeg",
        [
          "-v",
          "error",
          "-nostdin",
          "-filter_threads",
          "1",
          ...(clip.still
            ? ["-f", "image2", "-pattern_type", "none", "-loop", "1", "-framerate", String(fps)]
            : ["-ss", String(clip.start)]),
          "-protocol_whitelist",
          "file,pipe",
          "-format_whitelist",
          formatWhitelist,
          "-i",
          sources[index],
          ...(!audio ? ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"] : []),
          "-map",
          "0:v:0",
          "-map",
          audio ? "0:a:0" : "1:a:0",
          "-vf",
          videoFilter,
          "-af",
          "apad",
          "-t",
          duration,
          "-c:v",
          "libx264",
          "-preset",
          "fast",
          "-threads",
          "2",
          "-c:a",
          "aac",
          "-ar",
          "48000",
          "-ac",
          "2",
          part,
        ],
        scratch,
      );
      parts.push(`file '${part}'`, `duration ${duration}`);
    }
    await writeFile(join(scratch, "parts.txt"), parts.join("\n") + "\n");
    await run(
      "ffmpeg",
      [
        "-v",
        "error",
        "-nostdin",
        "-f",
        "concat",
        "-safe",
        "1",
        "-i",
        "parts.txt",
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        "verified.mp4",
      ],
      scratch,
    );
    const verified = join(scratch, "verified.mp4");
    const facts = await verifyMedia(verified, scratch, { size: [width, height], frames });
    // 同一目录使用独占硬链接提交，避免并发渲染覆盖用户已有文件。
    await link(verified, join(outputDir, basename(output)));
    return { output: relative(root, output), ...facts };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

try {
  const [command, first, second, ...rest] = process.argv.slice(2);
  const root = await realpath(process.cwd());
  let result;
  if (command === "inspect" && first && !second) {
    result = await probe(await inputFile(root, first), root);
  } else if (command === "render" && first && second && !rest.length) {
    result = await render(root, first, second);
  } else if (command === "verify" && first && !rest.length) {
    result = await verifyMedia(
      await inputFile(root, first),
      root,
      second ? await timelineAt(root, second) : undefined,
    );
  } else {
    throw new Error(
      "Usage: video-studio.mjs inspect <media> | render <timeline.json> <output.mp4> | verify <media.mp4> [timeline.json]",
    );
  }
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
} catch (error) {
  process.stderr.write(error.message + "\n");
  process.exitCode = 1;
}
