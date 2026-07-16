"use strict";

import {
  decodeMusicCell,
  decodeSfxNote,
  readMusicCell,
  readSfxNote,
  readSfxProperties,
  validatePayload,
} from "./cart-format.js";

const NOTE_COUNT = 32;
const WAVE_TYPES = Object.freeze(["triangle", "sawtooth", "sawtooth", "square", "square", "sine", "noise", "sine"]);

function indexInRange(value, max, name) {
  if (!Number.isInteger(value) || value < 0 || value > max) throw new RangeError(`${name} must be between 0 and ${max}`);
  return value;
}

export function pitchFrequency(pitch) {
  return 65.40639132514966 * (2 ** (indexInRange(pitch, 63, "pitch") / 12));
}

export function buildSfxTimeline(payloadValue, sound, { startTime = 0 } = {}) {
  const payload = validatePayload(payloadValue);
  const sfx = indexInRange(sound, 63, "sfx");
  const properties = readSfxProperties(payload, sfx);
  const noteDuration = Math.max(1, properties.speed || 1) / 128;
  const notes = Array.from({ length: NOTE_COUNT }, (_, note) => {
    const decoded = decodeSfxNote(readSfxNote(payload, sfx, note));
    return {
      ...decoded,
      note,
      start: startTime + note * noteDuration,
      duration: noteDuration,
      frequency: pitchFrequency(decoded.pitch),
      waveform: WAVE_TYPES[decoded.instrument & 7],
    };
  });
  return {
    sound: sfx,
    properties,
    noteDuration,
    duration: noteDuration * NOTE_COUNT,
    audibleNotes: notes.filter(note => note.volume > 0).length,
    notes,
  };
}

export function buildMusicPatternTimeline(payloadValue, pattern) {
  const payload = validatePayload(payloadValue);
  const musicPattern = indexInRange(pattern, 63, "music pattern");
  const channels = Array.from({ length: 4 }, (_, channel) => {
    const cell = decodeMusicCell(readMusicCell(payload, musicPattern, channel));
    return {
      channel,
      ...cell,
      timeline: cell.disabled ? null : buildSfxTimeline(payload, cell.sfx),
    };
  });
  return {
    pattern: musicPattern,
    channels,
    voices: channels.filter(channel => channel.timeline).length,
    duration: channels.reduce((longest, channel) => Math.max(longest, channel.timeline?.duration || 0), 0),
  };
}

function defaultContextFactory() {
  const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioContext) throw new Error("Web Audio is unavailable in this browser");
  return new AudioContext();
}

export function createResourceAudioPreview({ contextFactory = defaultContextFactory } = {}) {
  let context = null;
  let activeNodes = [];
  let cleanupTimer = null;
  let playing = null;

  function stop() {
    if (cleanupTimer) clearTimeout(cleanupTimer);
    cleanupTimer = null;
    for (const node of activeNodes) {
      try { node.stop?.(); } catch {}
      try { node.disconnect?.(); } catch {}
    }
    activeNodes = [];
    playing = null;
  }

  function track(node) {
    activeNodes.push(node);
    return node;
  }

  function scheduleNoise(note, destination, start) {
    const frames = Math.max(1, Math.ceil(note.duration * context.sampleRate));
    const buffer = context.createBuffer(1, frames, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) samples[index] = Math.random() * 2 - 1;
    const source = track(context.createBufferSource());
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(Math.max(.25, note.frequency / 440), start);
    source.connect(destination);
    source.start(start);
    source.stop(start + note.duration);
  }

  function scheduleTone(note, destination, start) {
    const oscillator = track(context.createOscillator());
    oscillator.type = note.waveform === "noise" ? "square" : note.waveform;
    oscillator.frequency.setValueAtTime(note.frequency, start);
    if (note.effect === 1) oscillator.frequency.linearRampToValueAtTime(note.frequency * 1.05946, start + note.duration);
    else if (note.effect === 2) {
      oscillator.frequency.setValueAtTime(note.frequency * .99, start + note.duration * .25);
      oscillator.frequency.setValueAtTime(note.frequency * 1.01, start + note.duration * .5);
      oscillator.frequency.setValueAtTime(note.frequency, start + note.duration * .75);
    } else if (note.effect === 3) oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, note.frequency / 2), start + note.duration);
    else if (note.effect === 6 || note.effect === 7) {
      const steps = note.effect === 6 ? 4 : 2;
      for (let step = 1; step < steps; step += 1) oscillator.frequency.setValueAtTime(note.frequency * (2 ** ((step % 3) * 4 / 12)), start + note.duration * step / steps);
    }
    oscillator.connect(destination);
    oscillator.start(start);
    oscillator.stop(start + note.duration);
  }

  function scheduleTimeline(timeline, master, baseTime) {
    for (const note of timeline.notes) {
      if (!note.volume) continue;
      const start = baseTime + note.start;
      const end = start + note.duration;
      const gain = track(context.createGain());
      const level = note.volume / 7 * .16;
      gain.gain.setValueAtTime(note.effect === 4 ? 0 : level, start);
      if (note.effect === 4) gain.gain.linearRampToValueAtTime(level, end);
      else gain.gain.linearRampToValueAtTime(note.effect === 5 ? 0 : level * .75, end);
      gain.connect(master);
      if (note.waveform === "noise") scheduleNoise(note, gain, start);
      else scheduleTone(note, gain, start);
    }
  }

  async function playTimelines(timelines, descriptor) {
    stop();
    context ||= contextFactory();
    // Scheduling is valid while an AudioContext is resuming. Do not make the
    // editor UI wait on browsers that keep resume() pending until audio output
    // is fully available; the trusted Play click still starts the resume.
    if (context.state === "suspended") void context.resume?.().catch(() => {});
    const master = track(context.createGain());
    master.gain.setValueAtTime(.9, context.currentTime);
    master.connect(context.destination);
    const baseTime = context.currentTime + .02;
    for (const timeline of timelines) scheduleTimeline(timeline, master, baseTime);
    const duration = timelines.reduce((longest, timeline) => Math.max(longest, timeline.duration), 0);
    playing = { ...descriptor, duration };
    cleanupTimer = setTimeout(stop, Math.ceil((duration + .15) * 1000));
    return { ...playing };
  }

  async function playSfx(payload, sound) {
    const timeline = buildSfxTimeline(payload, sound);
    if (!timeline.audibleNotes) throw new Error(`SFX ${timeline.sound} is silent; raise a note's volume before previewing`);
    return playTimelines([timeline], { kind: "sfx", index: timeline.sound, voices: 1 });
  }

  async function playMusicPattern(payload, pattern) {
    const music = buildMusicPatternTimeline(payload, pattern);
    if (!music.voices) throw new Error("Enable at least one channel before previewing this pattern");
    const timelines = music.channels.filter(channel => channel.timeline?.audibleNotes).map(channel => channel.timeline);
    if (!timelines.length) throw new Error("Enabled channels point to silent SFX; raise a note's volume first");
    return playTimelines(timelines, { kind: "music", index: music.pattern, voices: timelines.length });
  }

  function snapshot() { return playing ? { ...playing } : { kind: null, index: null, duration: 0, voices: 0 }; }

  async function destroy() {
    stop();
    if (context?.close) await context.close();
    context = null;
  }

  return { playSfx, playMusicPattern, stop, snapshot, destroy };
}
