"use strict";

import {
  buildMusicPatternTimeline,
  buildSfxTimeline,
  pitchFrequency,
  renderMusicPatternPcm,
  renderSfxPcm,
} from "./pico-audio-engine.js";

export { buildMusicPatternTimeline, buildSfxTimeline, pitchFrequency };

function defaultContextFactory() {
  const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioContext) throw new Error("Web Audio is unavailable in this browser");
  return new AudioContext();
}

export function createResourceAudioPreview({ contextFactory = defaultContextFactory, sampleRate = 22050 } = {}) {
  let context = null;
  let source = null;
  let playing = null;

  function stop() {
    try { source?.stop(); } catch {}
    try { source?.disconnect(); } catch {}
    source = null;
    playing = null;
  }

  async function playPcm(pcm, descriptor) {
    stop();
    context ||= contextFactory();
    if (context.state === "suspended") void context.resume?.().catch(() => {});
    const buffer = context.createBuffer(1, pcm.samples.length, pcm.sampleRate);
    buffer.getChannelData(0).set(pcm.samples);
    source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => { source = null; playing = null; };
    source.start(context.currentTime + 0.02);
    playing = { ...descriptor, duration: pcm.duration, sampleRate: pcm.sampleRate, frames: pcm.samples.length };
    return { ...playing };
  }

  async function playSfx(payload, sound) {
    const pcm = renderSfxPcm(payload, sound, { sampleRate });
    if (!pcm.timeline.audibleNotes) throw new Error(`SFX ${pcm.index} is silent; raise a note's volume before previewing`);
    return playPcm(pcm, { kind: "sfx", index: pcm.index, voices: 1 });
  }

  async function playMusicPattern(payload, pattern) {
    const pcm = renderMusicPatternPcm(payload, pattern, { sampleRate });
    if (!pcm.voices) throw new Error("Enable at least one audible channel before previewing this pattern");
    return playPcm(pcm, { kind: "music", index: pcm.index, voices: pcm.voices });
  }

  function snapshot() {
    return playing ? { ...playing } : { kind: null, index: null, duration: 0, voices: 0, sampleRate, frames: 0 };
  }

  async function destroy() {
    stop();
    if (context?.close) await context.close();
    context = null;
  }

  return { playSfx, playMusicPattern, stop, snapshot, destroy };
}
