"use client";

import { useEffect, useRef, useState } from "react";

export interface RenderedScene {
  narration: string;
  imagePrompt: string;
  imageUrl: string;
  audioUrl: string;
}

interface Props {
  title: string;
  aspectRatio: string;
  scenes: RenderedScene[];
}

function getCanvasSize(aspectRatio: string) {
  if (aspectRatio === "16:9") return { width: 1280, height: 720 };
  if (aspectRatio === "1:1") return { width: 1080, height: 1080 };
  return { width: 720, height: 1280 }; // 9:16 TikTok / Reels
}

function getSceneMotion(sceneIndex: number, progress: number) {
  const mode = sceneIndex % 4;
  if (mode === 0) {
    // Smooth Zoom In
    return { zoom: 1.0 + progress * 0.12, panX: 0 };
  }
  if (mode === 1) {
    // Smooth Pan Left -> Right
    return { zoom: 1.12, panX: -1 + progress * 2 };
  }
  if (mode === 2) {
    // Smooth Zoom Out
    return { zoom: 1.12 - progress * 0.12, panX: 0 };
  }
  // Smooth Pan Right -> Left
  return { zoom: 1.12, panX: 1 - progress * 2 };
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  canvasW: number,
  canvasH: number,
  zoom: number,
  panX = 0,
  alpha = 1
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const baseScale = Math.max(canvasW / img.width, canvasH / img.height);
  const scale = baseScale * zoom;
  const drawW = img.width * scale;
  const drawH = img.height * scale;
  const slackX = Math.max(0, (drawW - canvasW) / 2);
  const x = (canvasW - drawW) / 2 + panX * slackX;
  const y = (canvasH - drawH) / 2;
  ctx.drawImage(img, x, y, drawW, drawH);
  ctx.restore();
}

function drawTikTokCaptions(
  ctx: CanvasRenderingContext2D,
  text: string,
  canvasW: number,
  canvasH: number,
  progress: number
) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return;

  const activeIndex = Math.min(
    words.length - 1,
    Math.floor(Math.max(0, Math.min(0.999, progress)) * words.length)
  );

  const fontSize = Math.round(canvasW * 0.052);
  ctx.font = `900 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  // Subtle bottom dark gradient so captions always pop
  const grad = ctx.createLinearGradient(0, canvasH * 0.5, 0, canvasH);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.72)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, canvasH * 0.5, canvasW, canvasH * 0.5);

  const maxWidth = canvasW * 0.84;
  const spaceWidth = ctx.measureText(" ").width;

  type WordToken = { word: string; index: number; width: number };
  const lines: WordToken[][] = [];
  let currentLine: WordToken[] = [];
  let currentWidth = 0;

  words.forEach((word, index) => {
    const w = ctx.measureText(word).width;
    const added = currentLine.length === 0 ? w : spaceWidth + w;
    if (currentWidth + added > maxWidth && currentLine.length > 0) {
      lines.push(currentLine);
      currentLine = [{ word, index, width: w }];
      currentWidth = w;
    } else {
      currentLine.push({ word, index, width: w });
      currentWidth += added;
    }
  });
  if (currentLine.length > 0) lines.push(currentLine);

  const lineHeight = fontSize * 1.32;
  // Positioned at ~72% height (TikTok safe zone above bottom UI)
  const centerY = canvasH * 0.72;
  const startY = centerY - ((lines.length - 1) * lineHeight) / 2;

  lines.forEach((line, lineIdx) => {
    const totalLineWidth =
      line.reduce((sum, item) => sum + item.width, 0) +
      spaceWidth * Math.max(0, line.length - 1);

    let cursorX = (canvasW - totalLineWidth) / 2;
    const y = startY + lineIdx * lineHeight;

    line.forEach((item, wIdx) => {
      const isSpoken = item.index <= activeIndex;

      ctx.lineWidth = Math.max(7, fontSize * 0.24);
      ctx.strokeStyle = "rgba(0,0,0,0.95)";
      ctx.lineJoin = "round";
      ctx.strokeText(item.word, cursorX, y);

      ctx.fillStyle = isSpoken ? "#fde047" : "#ffffff";
      ctx.fillText(item.word, cursorX, y);

      cursorX += item.width + (wIdx < line.length - 1 ? spaceWidth : 0);
    });
  });
}

export default function VideoStudioPlayer({ title, aspectRatio, scenes }: Props) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [sceneProgress, setSceneProgress] = useState(0);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportError, setExportError] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playingRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      playingRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      audioRef.current?.pause();
    };
  }, [scenes]);

  function stopPreview() {
    playingRef.current = false;
    setIsPlaying(false);
    setSceneProgress(0);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }

  function playSceneAt(index: number) {
    if (index >= scenes.length) {
      stopPreview();
      setActiveIndex(0);
      return;
    }

    setActiveIndex(index);
    setSceneProgress(0);

    const audio = new Audio(scenes[index].audioUrl);
    audioRef.current = audio;

    const tick = () => {
      if (!playingRef.current) return;
      if (audio.duration > 0) {
        setSceneProgress(Math.min(1, audio.currentTime / audio.duration));
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    audio.onplay = () => {
      rafRef.current = requestAnimationFrame(tick);
    };

    audio.onended = () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (playingRef.current) {
        playSceneAt(index + 1);
      }
    };

    audio.play().catch(() => {
      stopPreview();
    });
  }

  function togglePlay() {
    if (isPlaying) {
      stopPreview();
    } else {
      playingRef.current = true;
      setIsPlaying(true);
      playSceneAt(activeIndex);
    }
  }

  async function handleExportVideo() {
    stopPreview();
    setExportError("");
    setExportProgress(1);

    try {
      const { width, height } = getCanvasSize(aspectRatio);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas not supported in this browser.");

      const audioCtx = new AudioContext();
      const loaded = await Promise.all(
        scenes.map(async (scene) => {
          const img = new Image();
          img.src = scene.imageUrl;
          await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
          });

          const res = await fetch(scene.audioUrl);
          const arrBuf = await res.arrayBuffer();
          const audioBuffer = await audioCtx.decodeAudioData(arrBuf);
          return { img, audioBuffer, narration: scene.narration };
        })
      );

      const stream = canvas.captureStream(30);
      const dest = audioCtx.createMediaStreamDestination();
      const combinedStream = new MediaStream([
        ...stream.getVideoTracks(),
        ...dest.stream.getAudioTracks(),
      ]);

      const mimeCandidates = [
        "video/mp4;codecs=avc1,mp4a.40.2",
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm",
      ];
      const mimeType =
        mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";

      const recorder = mimeType
        ? new MediaRecorder(combinedStream, {
            mimeType,
            videoBitsPerSecond: 5_000_000,
          })
        : new MediaRecorder(combinedStream);

      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      let totalDuration = 0;
      const timeline = loaded.map((item, index) => {
        const start = totalDuration;
        const duration = item.audioBuffer.duration + 0.25;
        totalDuration += duration;
        return { ...item, index, start, duration };
      });

      drawCoverImage(ctx, timeline[0].img, width, height, 1, 0, 1);
      drawTikTokCaptions(ctx, timeline[0].narration, width, height, 0);

      const recordingDone = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          const extType = mimeType.includes("mp4") ? "video/mp4" : "video/webm";
          resolve(new Blob(chunks, { type: extType }));
        };
      });

      recorder.start(200);
      const baseTime = audioCtx.currentTime + 0.05;

      for (const item of timeline) {
        const source = audioCtx.createBufferSource();
        source.buffer = item.audioBuffer;
        source.connect(dest);
        source.start(baseTime + item.start);
      }

      const fadeDuration = 0.35;

      await new Promise<void>((resolve) => {
        const interval = setInterval(() => {
          const elapsed = audioCtx.currentTime - baseTime;
          if (elapsed >= totalDuration) {
            clearInterval(interval);
            resolve();
            return;
          }

          const current =
            timeline.find(
              (t) => elapsed >= t.start && elapsed < t.start + t.duration
            ) || timeline[timeline.length - 1];

          const localElapsed = Math.max(0, elapsed - current.start);
          const localProgress = Math.min(1, localElapsed / current.duration);
          const motion = getSceneMotion(current.index, localProgress);

          ctx.clearRect(0, 0, width, height);

          // Smooth crossfade from previous scene during first 0.35s
          if (current.index > 0 && localElapsed < fadeDuration) {
            const prev = timeline[current.index - 1];
            const prevMotion = getSceneMotion(prev.index, 1);
            const alpha = localElapsed / fadeDuration;
            drawCoverImage(
              ctx,
              prev.img,
              width,
              height,
              prevMotion.zoom,
              prevMotion.panX,
              1
            );
            drawCoverImage(
              ctx,
              current.img,
              width,
              height,
              motion.zoom,
              motion.panX,
              alpha
            );
          } else {
            drawCoverImage(
              ctx,
              current.img,
              width,
              height,
              motion.zoom,
              motion.panX,
              1
            );
          }

          drawTikTokCaptions(
            ctx,
            current.narration,
            width,
            height,
            localProgress
          );

          setExportProgress(
            Math.min(99, Math.round((elapsed / totalDuration) * 100))
          );
        }, 1000 / 30);
      });

      recorder.stop();
      const blob = await recordingDone;
      await audioCtx.close();

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const ext = blob.type.includes("mp4") ? "mp4" : "webm";
      a.href = url;
      a.download = `${
        title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "coined-ai-video"
      }.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      setExportProgress(null);
    } catch (err) {
      console.error(err);
      setExportError(
        err instanceof Error ? err.message : "Video export failed."
      );
      setExportProgress(null);
    }
  }

  const aspectClass =
    aspectRatio === "16:9"
      ? "aspect-video max-w-2xl"
      : aspectRatio === "1:1"
      ? "aspect-square max-w-md"
      : "aspect-[9/16] max-w-xs";

  const currentScene = scenes[activeIndex] || scenes[0];
  const words = currentScene.narration.trim().split(/\s+/).filter(Boolean);
  const activeWordIdx = isPlaying
    ? Math.min(words.length - 1, Math.floor(sceneProgress * words.length))
    : -1;

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">{title}</h3>
          <p className="text-xs text-zinc-400">
            Scene {activeIndex + 1} of {scenes.length} • {aspectRatio} • TikTok
            Safe Captions
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={togglePlay}
            className="rounded-xl bg-zinc-800 hover:bg-zinc-700 px-4 py-2 text-sm font-semibold text-white transition cursor-pointer"
          >
            {isPlaying ? "Stop Preview" : "Play Preview"}
          </button>
          <button
            onClick={handleExportVideo}
            disabled={exportProgress !== null}
            className="rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-4 py-2 text-sm font-bold text-zinc-950 transition cursor-pointer"
          >
            {exportProgress !== null
              ? `Rendering ${exportProgress}%...`
              : "Download Video"}
          </button>
        </div>
      </div>

      {exportError && (
        <p className="rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-2 text-xs text-red-300">
          {exportError}
        </p>
      )}

      {/* Live Preview Stage */}
      <div
        className={`relative mx-auto w-full overflow-hidden rounded-xl border border-zinc-700 bg-black ${aspectClass}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={currentScene.imageUrl}
          alt={currentScene.narration}
          className={`h-full w-full object-cover transition-transform duration-[5000ms] ease-linear ${
            isPlaying
              ? activeIndex % 2 === 0
                ? "scale-110"
                : "scale-105 translate-x-2"
              : "scale-100"
          }`}
        />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-5 pb-14 pt-20 text-center">
          <p className="text-sm sm:text-base font-black leading-snug drop-shadow-[0_2px_4px_rgba(0,0,0,0.98)]">
            {words.map((word, idx) => (
              <span
                key={idx}
                className={
                  idx <= activeWordIdx ? "text-yellow-300" : "text-white"
                }
              >
                {word}{" "}
              </span>
            ))}
          </p>
        </div>
      </div>

      {/* Scene Thumbnails */}
      <div className="grid grid-cols-4 gap-2">
        {scenes.map((scene, idx) => (
          <button
            key={idx}
            onClick={() => {
              stopPreview();
              setActiveIndex(idx);
            }}
            className={`overflow-hidden rounded-lg border-2 transition cursor-pointer ${
              idx === activeIndex
                ? "border-emerald-400"
                : "border-zinc-800 opacity-70 hover:opacity-100"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={scene.imageUrl}
              alt={`Scene ${idx + 1}`}
              className="h-16 w-full object-cover"
            />
          </button>
        ))}
      </div>
    </div>
  );
}