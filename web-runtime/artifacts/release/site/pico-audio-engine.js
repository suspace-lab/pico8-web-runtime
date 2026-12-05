"use strict";

import {
  decodeMusicCell,
  decodeSfxNote,
  readMusicCell,
  readSfxNote,
  readSfxProperties,
  validatePayload,
} from "./cart-format.js";

export const DEFAULT_SAMPLE_RATE = 22050;
export const PICO_SAMPLES_PER_SPEED = 183;
export const PICO_TICKS_PER_SECOND = DEFAULT_SAMPLE_RATE / PICO_SAMPLES_PER_SPEED;
export const SFX_TRANSITION_SAMPLES = 64;
const SFX_MASTER_VOLUME = 192;
const SYNTH_PITCH_TABLE = Object.freeze([523, 554, 587, 622, 659, 698, 740, 784, 831, 880, 932, 984, 1046]);
export const NOTE_COUNT = 32;
export const BUILTIN_WAVEFORMS = Object.freeze([
  "triangle", "tilted-saw", "saw", "square", "pulse", "organ", "noise", "phaser",
]);

const TAU = Math.PI * 2;

function integerInRange(value, min, max, name) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be between ${min} and ${max}`);
  }
  return value;
}

function finitePositive(value, name) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be positive`);
  return value;
}

function clamp(value, min = -1, max = 1) { return Math.max(min, Math.min(max, value)); }
function fract(value) { return value - Math.floor(value); }
function waveformToPcm(value, volume = 1) {
  return Math.max(-32768, Math.min(32767, Math.floor(clamp(value * volume * 0.738159) * 32768)));
}
function trunc(value) { return Math.trunc(value); }

export function resampleInt16Pcm(samplesValue, fromRate, toRate) {
  const sourceRate = Math.round(finitePositive(fromRate, "source sample rate"));
  const targetRate = Math.round(finitePositive(toRate, "target sample rate"));
  const source = samplesValue instanceof Int16Array ? samplesValue : Int16Array.from(samplesValue || []);
  if (sourceRate === targetRate) return new Int16Array(source);
  if (!source.length) return new Int16Array(0);
  const length = Math.max(1, Math.round(source.length * targetRate / sourceRate));
  const output = new Int16Array(length);
  for (let index = 0; index < length; index += 1) {
    const numerator = index * sourceRate;
    const left = Math.min(source.length - 1, Math.floor(numerator / targetRate));
    const remainder = numerator % targetRate;
    const right = Math.min(source.length - 1, left + 1);
    output[index] = trunc((source[left] * (targetRate - remainder) + source[right] * remainder) / targetRate);
  }
  return output;
}

function pcmResultAtRate(native, sampleRate) {
  const int16Samples = resampleInt16Pcm(native.int16Samples, DEFAULT_SAMPLE_RATE, sampleRate);
  const samples = new Float32Array(int16Samples.length);
  for (let index = 0; index < int16Samples.length; index += 1) {
    const pcm = int16Samples[index]; samples[index] = pcm < 0 ? pcm / 32768 : pcm / 32767;
  }
  return { ...native, sampleRate, duration: int16Samples.length / sampleRate, samples, int16Samples,
    adapter: { kind: "linear-resample", sourceSampleRate: DEFAULT_SAMPLE_RATE } };
}

function phaseIncrement(pitch, sampleRate) {
  const boundedPitch = Math.max(0, Math.min(63, pitch));
  const fixedPitch = trunc(boundedPitch * 65536);
  const fraction = fixedPitch & 65535;
  const wholePitch = fixedPitch >> 16;
  const pitchClass = ((wholePitch % 12) + 12) % 12;
  const octaveBand = trunc((wholePitch + 48) / 12) - 4;
  let native = trunc((SYNTH_PITCH_TABLE[pitchClass] * (65536 - fraction)
    + SYNTH_PITCH_TABLE[pitchClass + 1] * fraction) / DEFAULT_SAMPLE_RATE);
  let band = octaveBand;
  if (fixedPitch < 36 * 65536) {
    do {
      native = trunc(native / 2);
      band += 1;
    } while (band < 3);
  }
  if (band > 3) {
    do {
      native <<= 1;
      band -= 1;
    } while (band > 3);
  }
  return Math.max(8, Math.min(32768, trunc(native * DEFAULT_SAMPLE_RATE / sampleRate)));
}

function triangleRaw(phase) {
  return phase < 32768 ? phase * 3 - 49152 : (49152 - phase) * 3;
}

function builtinRawPcm(instrument, phase, volume, secondPhase = phase, volumeFixed = volume * 256) {
  const amplitude = trunc(volumeFixed * 3 / 2);
  let combined = 0;
  if (instrument === 0) {
    const wave = triangleRaw(phase);
    combined = trunc(wave / 4) + trunc(wave / 8);
  } else if (instrument === 1) {
    const falling = phase > 57343;
    const ramp = trunc((falling ? 65535 - phase : phase) * 24572 / (falling ? 8192 : 57344));
    combined = ramp - 12286 + trunc((ramp - 12286) / 2);
  } else if (instrument === 2) {
    const centered = phase - 32768;
    combined = trunc(trunc(centered / 4) / 2) + trunc(centered / 4);
  } else if (instrument === 3 || instrument === 4) {
    const threshold = instrument === 3 ? 32768 : 45056;
    combined = (phase < threshold ? -3071 : 3071) + (phase < threshold ? -6143 : 6143);
  } else if (instrument === 5) {
    const middle = Boolean(phase & 16384);
    let shape;
    if (!(phase & 32768)) shape = middle ? 32768 - phase : phase;
    else shape = trunc(((middle ? 65536 - phase : phase - 32768) * 2) / 3);
    combined = shape - 8192 + trunc((shape - 8192) / 2);
  } else if (instrument === 7) {
    const secondLow = secondPhase & 65535;
    combined = trunc(triangleRaw(phase) / 4) + trunc(triangleRaw(secondLow) / 8);
  } else {
    return null;
  }
  return trunc(combined * amplitude / 3072);
}

function masterPcm(raw) { return (raw * SFX_MASTER_VOLUME) >> 8; }

function nextPrng(limit, state) {
  const rotated = (state.a << 16) | (state.a >>> 16);
  const value = (rotated + state.b) | 0;
  state.a = value;
  state.b = (value + state.b) | 0;
  return (value >>> 0) % limit;
}

function noiseRawPcm(oscillator, prng, phase, increment, pitch, volumeFixed) {
  const rangeValue = increment > 78 ? increment * 8 + 1120 : (79 - increment) * -60 + 1752;
  const range = Math.max(0, rangeValue);
  oscillator.toggle ^= 1;
  if (oscillator.toggle) oscillator.value += nextPrng(range, prng) - (range >>> 1);
  const threshold = trunc((increment + 500) / 3);
  if ((Math.imul(phase + 101, phase + 317) & 8191) < threshold) {
    const impulse = nextPrng(12286, prng) - 6143;
    oscillator.value += trunc(impulse * volumeFixed / 1792);
  }
  const outputValue = oscillator.value;
  oscillator.value = Math.max(-6143, Math.min(6143, outputValue));
  const filter = trunc(2048 / (pitch < 48 ? 64 : pitch + 16)) + 48;
  const amplitude = trunc(volumeFixed * 3 / 2);
  return trunc(Math.imul(outputValue >> 6, amplitude) * Math.max(filter, 64) / 2048);
}

function generateNoiseRawBlock(oscillator, prng, count, increment, pitch, volumeFixed) {
  const output = new Int16Array(count);
  for (let index = 0; index < count; index += 1) {
    output[index] = noiseRawPcm(oscillator, prng, oscillator.phase, increment, pitch, volumeFixed);
    oscillator.phase = (oscillator.phase + increment) & 65535;
  }
  return output;
}

function builtinSecondIncrement(instrument, increment) {
  return instrument === 7 ? Math.round(increment * 109 / 110) : increment;
}

function generateBuiltinRawBlock(state, count) {
  const output = new Int16Array(count);
  if (!state.active) return output;
  for (let index = 0; index < count; index += 1) {
    output[index] = builtinRawPcm(state.instrument, state.phase, state.volume, state.secondPhase, state.volumeFixed) ?? 0;
    state.phase = (state.phase + state.increment) & 65535;
    state.secondPhase = (state.secondPhase + state.secondIncrement) & 131071;
  }
  return output;
}

function deterministicBlockParameters(timeline, block, speed) {
  const noteIndex = Math.floor(block / speed);
  const progressBlock = block % speed;
  const note = timeline.notes[noteIndex];
  let pitchFixed = note.pitch << 16;
  let volumeFixed = note.volume << 8;
  if (note.effect === 1) {
    const previousPitch = noteIndex > 0 ? timeline.notes[noteIndex - 1].pitch : 24;
    const previousVolume = noteIndex > 0 ? timeline.notes[noteIndex - 1].volume << 8 : volumeFixed;
    pitchFixed = trunc(((speed - progressBlock) * (previousPitch << 16) + progressBlock * pitchFixed) / speed);
    volumeFixed = trunc(((speed - progressBlock) * previousVolume + progressBlock * volumeFixed) / speed);
  } else if (note.effect === 4) {
    volumeFixed = trunc(volumeFixed * progressBlock / speed);
  } else if (note.effect === 5) {
    volumeFixed = trunc(volumeFixed * (speed - progressBlock) / speed);
  } else if (note.effect === 6 || note.effect === 7) {
    const divisor = note.effect === 6 ? (speed < 9 ? 2 : 4) : (speed < 9 ? 4 : 8);
    const groupStart = noteIndex & 28;
    const selected = groupStart + (Math.floor(block / divisor) % 4);
    pitchFixed = timeline.notes[selected].pitch << 16;
  }
  return {
    active: volumeFixed > 0,
    instrument: note.instrument,
    volume: note.volume,
    volumeFixed,
    pitch: pitchFixed / 65536,
    effect: note.effect,
    progressBlock,
    effectSpeed: speed,
  };
}

function customBlockParameters(payload, outer, block, depth = 0, visited = new Set()) {
  const sound = outer.instrument - 8;
  if (depth >= 8 || visited.has(sound)) throw new RangeError("cyclic or excessively nested custom instrument");
  const nextVisited = new Set(visited); nextVisited.add(sound);
  const properties = readSfxProperties(payload, sound);
  const speed = Math.max(1, properties.speed || 1);
  let noteIndex = Math.floor(block / speed);
  if (properties.loopEnd > properties.loopStart && noteIndex >= properties.loopEnd) {
    noteIndex = properties.loopStart + ((noteIndex - properties.loopStart) % (properties.loopEnd - properties.loopStart));
  }
  noteIndex = Math.max(0, Math.min(NOTE_COUNT - 1, noteIndex));
  const progressBlock = block % speed;
  const inner = noteAt(payload, sound, noteIndex);
  let pitchFixed = inner.pitch << 16;
  let volumeFixed = inner.volume << 8;
  if (inner.effect === 1) {
    const previous = noteIndex > 0 ? noteAt(payload, sound, noteIndex - 1) : null;
    const previousPitch = previous?.pitch ?? 24;
    const previousVolume = previous ? previous.volume << 8 : volumeFixed;
    pitchFixed = trunc(((speed - progressBlock) * (previousPitch << 16) + progressBlock * pitchFixed) / speed);
    volumeFixed = trunc(((speed - progressBlock) * previousVolume + progressBlock * volumeFixed) / speed);
  } else if (inner.effect === 4) {
    volumeFixed = trunc(volumeFixed * progressBlock / speed);
  } else if (inner.effect === 5) {
    volumeFixed = trunc(volumeFixed * (speed - progressBlock) / speed);
  } else if (inner.effect === 6 || inner.effect === 7) {
    const divisor = inner.effect === 6 ? (speed < 9 ? 2 : 4) : (speed < 9 ? 4 : 8);
    const groupStart = noteIndex & 28;
    pitchFixed = noteAt(payload, sound, groupStart + (Math.floor(block / divisor) % 4)).pitch << 16;
  }
  const combined = {
    active: outer.active && volumeFixed > 0,
    instrument: inner.instrument,
    volume: inner.volume,
    volumeFixed: trunc(outer.volumeFixed * volumeFixed / 1792),
    pitch: outer.pitch + pitchFixed / 65536 - 24,
    effect: inner.effect,
    progressBlock,
    effectSpeed: speed,
  };
  // The fixed synth consumes one custom-instrument layer. If that layer's
  // note is itself marked custom, its low three waveform bits are sent to the
  // oscillator instead of recursively opening another SFX definition.
  if (combined.instrument >= 8) combined.instrument &= 7;
  return combined;
}

function generateExactRawBlock(state, prng, count) {
  if (!state.active) return new Int16Array(count);
  if (state.instrument === 6) {
    return generateNoiseRawBlock(state, prng, count, state.increment, state.pitch, state.volumeFixed);
  }
  return generateBuiltinRawBlock(state, count);
}

function renderExactBlocks(payload, timeline, lastAudibleNote, frames, seed, applyMaster, sharedPrng, gainValue = 256) {
  const output = new Int16Array(frames);
  const speed = Math.max(1, timeline.properties.speed || 1);
  const prng = sharedPrng || (seed === null
    ? { a: 1610651477, b: -559038737 }
    : { a: seed | 0, b: (seed ^ 0xdeadbeef) | 0 });
  const state = {
    active: false, phase: 0, secondPhase: 0, value: 0, toggle: 0,
    instrument: 0, pitch: 24, volume: 0, volumeFixed: 0, increment: 0, secondIncrement: 0,
  };
  const stream = [];
  const blockCount = (lastAudibleNote + 1) * speed;
  for (let block = 0; block < blockCount; block += 1) {
    const old = { ...state };
    let parameters = deterministicBlockParameters(timeline, block, speed);
    if (parameters.instrument >= 8) parameters = customBlockParameters(payload, parameters, block);
    const gainNumerator = typeof gainValue === "function" ? gainValue(block) : gainValue;
    if (gainNumerator !== 256) {
      parameters = { ...parameters, volumeFixed: trunc(parameters.volumeFixed * gainNumerator / 256) };
    }
    Object.assign(state, parameters);
    state.increment = phaseIncrement(parameters.pitch, DEFAULT_SAMPLE_RATE);
    if (parameters.effect === 2) {
      const factors = [128, 129, 130, 129, 128, 127, 126, 127];
      state.increment = (state.increment * factors[(block >>> 1) & 7]) >>> 7;
    } else if (parameters.effect === 3) {
      state.increment = trunc(state.increment * (parameters.effectSpeed - parameters.progressBlock) / parameters.effectSpeed);
    }
    state.secondIncrement = builtinSecondIncrement(parameters.instrument, state.increment);
    const currentBlock = generateExactRawBlock(state, prng, PICO_SAMPLES_PER_SPEED);
    const previousBlock = generateExactRawBlock(old, prng, SFX_TRANSITION_SAMPLES);
    for (let index = 0; index < currentBlock.length; index += 1) {
      const raw = index < SFX_TRANSITION_SAMPLES
        ? trunc((currentBlock[index] * index + previousBlock[index] * (SFX_TRANSITION_SAMPLES - index)) / SFX_TRANSITION_SAMPLES)
        : currentBlock[index];
      stream.push(applyMaster ? masterPcm(raw) : raw);
    }
  }
  const tail = generateExactRawBlock({ ...state }, prng, SFX_TRANSITION_SAMPLES);
  for (let index = 0; index < tail.length; index += 1) {
    const raw = trunc(tail[index] * (SFX_TRANSITION_SAMPLES - index) / SFX_TRANSITION_SAMPLES);
    stream.push(applyMaster ? masterPcm(raw) : raw);
  }
  output.set(stream.slice(1, output.length + 1));
  return output;
}

export function pitchFrequency(pitch) {
  return 440 * (2 ** ((integerInRange(pitch, 0, 63, "pitch") - 33) / 12));
}

function effectiveNoteCount(properties) {
  return properties.loopStart > 0 && properties.loopEnd === 0
    ? Math.min(NOTE_COUNT, properties.loopStart)
    : NOTE_COUNT;
}

export function buildSfxTimeline(payloadValue, sound, { startTime = 0, loops = 0 } = {}) {
  const payload = validatePayload(payloadValue);
  const sfx = integerInRange(sound, 0, 63, "sfx");
  const properties = readSfxProperties(payload, sfx);
  const noteDuration = Math.max(1, properties.speed || 1) / PICO_TICKS_PER_SECOND;
  const noteCount = effectiveNoteCount(properties);
  const loopEnabled = properties.loopEnd > properties.loopStart && properties.loopStart < noteCount;
  const loopStart = Math.min(properties.loopStart, noteCount);
  const loopEnd = Math.min(properties.loopEnd, noteCount);
  const requestedLoops = integerInRange(loops, 0, 64, "loops");
  let sequence = Array.from({ length: noteCount }, (_, note) => note);
  if (loopEnabled) {
    const loop = sequence.slice(loopStart, loopEnd);
    sequence = sequence.slice(0, loopEnd);
    for (let count = 0; count < requestedLoops; count += 1) sequence.push(...loop);
  }
  const notes = sequence.map((sourceNote, note) => {
    const decoded = decodeSfxNote(readSfxNote(payload, sfx, sourceNote));
    return {
      ...decoded,
      note,
      sourceNote,
      start: startTime + note * noteDuration,
      duration: noteDuration,
      frequency: pitchFrequency(decoded.pitch),
      waveform: decoded.instrument < 8 ? BUILTIN_WAVEFORMS[decoded.instrument] : `custom-sfx-${decoded.instrument - 8}`,
    };
  });
  return {
    sound: sfx,
    properties,
    noteDuration,
    noteCount,
    loopEnabled,
    loops: requestedLoops,
    duration: noteDuration * notes.length,
    audibleNotes: notes.filter(note => note.volume > 0).length,
    notes,
  };
}

export function decodeMusicPatternControl(payloadValue, pattern) {
  const payload = validatePayload(payloadValue);
  const index = integerInRange(pattern, 0, 63, "music pattern");
  return {
    loopStart: Boolean(readMusicCell(payload, index, 0) & 0x80),
    loopEnd: Boolean(readMusicCell(payload, index, 1) & 0x80),
    stop: Boolean(readMusicCell(payload, index, 2) & 0x80),
  };
}

export function buildMusicPatternTimeline(payloadValue, pattern, options = {}) {
  const payload = validatePayload(payloadValue);
  const musicPattern = integerInRange(pattern, 0, 63, "music pattern");
  const channels = Array.from({ length: 4 }, (_, channel) => {
    const cell = decodeMusicCell(readMusicCell(payload, musicPattern, channel));
    return {
      channel,
      ...cell,
      timeline: cell.disabled ? null : buildSfxTimeline(payload, cell.sfx, options),
    };
  });
  const leftmost = channels.find(channel => channel.timeline && !channel.timeline.loopEnabled)?.timeline;
  const longest = channels.reduce((duration, channel) => Math.max(duration, channel.timeline?.duration || 0), 0);
  return {
    pattern: musicPattern,
    control: decodeMusicPatternControl(payload, musicPattern),
    channels,
    voices: channels.filter(channel => channel.timeline).length,
    duration: leftmost?.duration || longest,
  };
}

export function buildMusicSequenceTimeline(payloadValue, startPattern = 0, options = {}) {
  const payload = validatePayload(payloadValue);
  const firstPattern = integerInRange(startPattern, 0, 63, "music start pattern");
  const patternLimit = integerInRange(options.patternLimit ?? 64, 1, 4096, "patternLimit");
  const flowLoops = integerInRange(options.flowLoops ?? 0, 0, 64, "flowLoops");
  const patterns = [];
  const loopCounts = new Map();
  let loopStart = firstPattern;
  let pattern = firstPattern;
  let duration = 0;
  let stopped = false;

  while (patterns.length < patternLimit && pattern <= 63) {
    const timeline = buildMusicPatternTimeline(payload, pattern, options);
    patterns.push({ pattern, start: duration, duration: timeline.duration, timeline });
    duration += timeline.duration;
    if (timeline.control.loopStart) loopStart = pattern;
    if (timeline.control.stop) { stopped = true; break; }
    if (timeline.control.loopEnd) {
      const completed = loopCounts.get(pattern) || 0;
      if (completed < flowLoops) {
        loopCounts.set(pattern, completed + 1);
        pattern = loopStart;
        continue;
      }
    }
    pattern += 1;
  }

  return {
    startPattern: firstPattern,
    patternLimit,
    flowLoops,
    duration,
    stopped,
    truncated: !stopped && patterns.length >= patternLimit,
    patterns,
  };
}

function hashNoise(index, seed) {
  let value = (index + 1) ^ (seed >>> 0);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 0x80000000 - 1;
}

export function sampleBuiltinWaveform(instrument, phase, { noiseIndex = 0, seed = 0x5038 } = {}) {
  const wave = integerInRange(instrument, 0, 7, "instrument");
  const p = fract(phase);
  switch (wave) {
    case 0: return (1 - Math.abs(4 * p - 2)) * 0.5;
    case 1: return (p < 0.875 ? 2 * p / 0.875 - 1 : 2 * (1 - p) / 0.125 - 1) * 0.5;
    case 2: return 0.653 * (p < 0.5 ? p : p - 1);
    case 3: return p < 0.5 ? -0.25 : 0.25;
    case 4: return p < 0.316 ? -0.25 : 0.25;
    case 5: return (p < 0.5 ? 3 - Math.abs(24 * p - 6) : 1 - Math.abs(16 * p - 12)) / 9;
    case 6: return hashNoise(noiseIndex, seed);
    case 7: return ((2 - Math.abs(8 * p - 4)) + (1 - Math.abs(4 * fract(phase * 109 / 110) - 2))) / 6;
    default: return 0;
  }
}

function noteAt(payload, sound, index) {
  return decodeSfxNote(readSfxNote(payload, sound, Math.max(0, Math.min(NOTE_COUNT - 1, index))));
}

function effectPitch(payload, timeline, note, progress, absoluteTime) {
  if (note.effect === 1) {
    const next = noteAt(payload, timeline.sound, note.sourceNote + 1);
    return note.pitch + (next.pitch - note.pitch) * progress;
  }
  if (note.effect === 2) return note.pitch + 0.25 * Math.sin(TAU * absoluteTime * 8);
  if (note.effect === 3) return note.pitch - progress * 48;
  if (note.effect === 6 || note.effect === 7) {
    const groupStart = Math.floor(note.sourceNote / 4) * 4;
    const ticks = note.effect === 6 ? (timeline.properties.speed <= 8 ? 2 : 4) : (timeline.properties.speed <= 8 ? 4 : 8);
    const slot = Math.floor(absoluteTime * PICO_TICKS_PER_SECOND / ticks) & 3;
    return noteAt(payload, timeline.sound, groupStart + slot).pitch;
  }
  return note.pitch;
}

function effectVolume(payload, timeline, note, progress) {
  let volume = note.volume / 7;
  if (note.effect === 1) {
    const next = noteAt(payload, timeline.sound, note.sourceNote + 1);
    volume += (next.volume / 7 - volume) * progress;
  } else if (note.effect === 4) volume *= progress;
  else if (note.effect === 5) volume *= 1 - progress;
  return volume;
}

function sampleCustomInstrument(payload, instrument, localTime, outerPitch, seed, depth = 0) {
  if (depth > 3) return 0;
  const sound = integerInRange(instrument - 8, 0, 7, "custom instrument");
  const properties = readSfxProperties(payload, sound);
  const noteDuration = Math.max(1, properties.speed || 1) / PICO_TICKS_PER_SECOND;
  const count = effectiveNoteCount(properties);
  let position = Math.floor(localTime / noteDuration);
  if (properties.loopEnd > properties.loopStart && position >= properties.loopEnd) {
    position = properties.loopStart + ((position - properties.loopStart) % (properties.loopEnd - properties.loopStart));
  }
  if (position >= count) return 0;
  const inner = noteAt(payload, sound, position);
  if (!inner.volume) return 0;
  const timeInNote = localTime - Math.floor(localTime / noteDuration) * noteDuration;
  const pitch = inner.pitch + (outerPitch - 24);
  const frequency = 65.40639132514966 * (2 ** (pitch / 12));
  const phase = localTime * frequency;
  const wave = inner.instrument < 8
    ? sampleBuiltinWaveform(inner.instrument, phase, { noiseIndex: Math.floor(phase), seed: seed ^ sound })
    : sampleCustomInstrument(payload, inner.instrument, timeInNote, pitch, seed ^ sound, depth + 1);
  return wave * (inner.volume / 7);
}

export function renderSfxPcm(payloadValue, sound, options = {}) {
  const payload = validatePayload(payloadValue);
  const sampleRate = Math.round(finitePositive(options.sampleRate ?? DEFAULT_SAMPLE_RATE, "sampleRate"));
  if (sampleRate !== DEFAULT_SAMPLE_RATE) {
    const native = renderSfxPcm(payload, sound, { ...options, sampleRate: DEFAULT_SAMPLE_RATE });
    return pcmResultAtRate(native, sampleRate);
  }
  const timeline = buildSfxTimeline(payload, sound, { loops: options.loops ?? 0 });
  let lastAudibleNote = -1;
  for (let index = 0; index < timeline.notes.length; index += 1) {
    if (timeline.notes[index].volume > 0) lastAudibleNote = index;
  }
  const nativeNoteFrames = Math.max(1, timeline.properties.speed || 1) * PICO_SAMPLES_PER_SPEED;
  const noteFrames = nativeNoteFrames * sampleRate / DEFAULT_SAMPLE_RATE;
  const transitionFrames = Math.max(1, Math.round(SFX_TRANSITION_SAMPLES * sampleRate / DEFAULT_SAMPLE_RATE));
  const bodyFrames = lastAudibleNote < 0 ? 0 : Math.round((lastAudibleNote + 1) * noteFrames);
  const frames = Math.max(1, bodyFrames + (lastAudibleNote < 0 ? 0 : transitionFrames));
  const samples = new Float32Array(frames);
  const int16Samples = new Int16Array(frames);
  const seed = options.seed === undefined ? null : options.seed >>> 0;
  const gainValue = options.gainSchedule ? block => integerInRange(
    options.gainSchedule[Math.min(block, options.gainSchedule.length - 1)] ?? 256, 0, 256, "music gain schedule")
    : options.fade ? block => {
    const elapsedFrames = integerInRange(options.fade.elapsedFrames ?? 0, 0, 1_000_000, "fade elapsed frames");
    const milliseconds = finitePositive(options.fade.milliseconds, "fade milliseconds");
    const fadeFrames = Math.max(1, Math.floor(milliseconds * 60 / 1000) + 1);
    return Math.min(256, Math.floor((elapsedFrames + Math.floor(block / 2)) * 256 / fadeFrames));
  } : options.gainNumerator ?? 256;
  const noisePrng = seed === null
    ? { a: 1610651477, b: -559038737 }
    : { a: seed | 0, b: (seed ^ 0xdeadbeef) | 0 };
  const noiseOscillator = { phase: 0, value: 0, toggle: 0 };
  let phase = 0;
  let secondPhase = 0;
  let previousInstrument = -1;
  let previousSourceNote = -1;

  if (sampleRate === DEFAULT_SAMPLE_RATE && lastAudibleNote >= 0) {
    const exact = renderExactBlocks(payload, timeline, lastAudibleNote, frames, seed,
      !options.rawMixerOutput, options.sharedPrng || null, gainValue);
    int16Samples.set(exact);
    for (let frame = 0; frame < frames; frame += 1) {
      const pcm = int16Samples[frame];
      samples[frame] = pcm < 0 ? pcm / 32768 : pcm / 32767;
    }
    return { kind: "sfx", index: timeline.sound, sampleRate, channels: 1, duration: frames / sampleRate, samples, int16Samples, timeline };
  }

  for (let frame = 0; frame < bodyFrames; frame += 1) {
    const time = frame / sampleRate;
    const sequenceIndex = Math.min(timeline.notes.length - 1, Math.floor(frame / noteFrames));
    const note = timeline.notes[sequenceIndex];
    const localTime = time - sequenceIndex * timeline.noteDuration;
    const progress = Math.min(1, localTime / timeline.noteDuration);
    if (!note.volume) continue;
    const pitch = effectPitch(payload, timeline, note, progress, time);
    const frequency = 65.40639132514966 * (2 ** (pitch / 12));
    if (note.instrument !== previousInstrument || note.sourceNote < previousSourceNote) {
      phase = 0;
      secondPhase = 0;
    }
    previousInstrument = note.instrument;
    previousSourceNote = note.sourceNote;
    let value;
    if (note.instrument < 8) {
      const increment = phaseIncrement(pitch, sampleRate);
      if (note.instrument === 6 && frame === 0) noiseRawPcm(noiseOscillator, noisePrng, 0, increment, note.pitch, note.volume << 8);
      phase = (phase + increment) & 65535;
      const secondIncrement = note.instrument === 7 ? Math.round(increment * 109 / 110) : increment;
      secondPhase = (secondPhase + secondIncrement) & 131071;
      const raw = note.instrument === 6
        ? noiseRawPcm(noiseOscillator, noisePrng, phase, increment, note.pitch, note.volume << 8)
        : builtinRawPcm(note.instrument, phase, note.volume, secondPhase);
      if (raw !== null) {
        const crossfaded = frame < SFX_TRANSITION_SAMPLES - 1
          ? trunc(raw * (frame + 1) / SFX_TRANSITION_SAMPLES)
          : raw;
        const pcm = masterPcm(crossfaded);
        int16Samples[frame] = pcm;
        samples[frame] = pcm < 0 ? pcm / 32768 : pcm / 32767;
        continue;
      }
      value = sampleBuiltinWaveform(note.instrument, phase / 65536, {
        noiseIndex: phase,
        seed: (seed ?? 0x5038) ^ note.sourceNote,
      });
    } else {
      value = sampleCustomInstrument(payload, note.instrument, localTime, pitch, seed ?? 0x5038);
    }
    const attack = Math.min(1, (frame + 1) / transitionFrames);
    const target = waveformToPcm(value, effectVolume(payload, timeline, note, progress));
    const pcm = Math.round(target * attack);
    int16Samples[frame] = pcm;
    samples[frame] = pcm < 0 ? pcm / 32768 : pcm / 32767;
  }
  if (bodyFrames > 0) {
    for (let frame = bodyFrames; frame < frames; frame += 1) {
      const note = timeline.notes[lastAudibleNote];
      const remaining = frames - frame - 1;
      phase = (phase + phaseIncrement(note.pitch, sampleRate)) & 65535;
      const tailIncrement = phaseIncrement(note.pitch, sampleRate);
      const secondTailIncrement = note.instrument === 7 ? Math.round(tailIncrement * 109 / 110) : tailIncrement;
      secondPhase = (secondPhase + secondTailIncrement) & 131071;
      const raw = note.instrument === 6
        ? noiseRawPcm(noiseOscillator, noisePrng, phase, tailIncrement, note.pitch, note.volume << 8)
        : note.instrument < 8 ? builtinRawPcm(note.instrument, phase, note.volume, secondPhase) : null;
      if (raw !== null) {
        const pcm = masterPcm(trunc(raw * remaining / transitionFrames));
        int16Samples[frame] = pcm;
        samples[frame] = pcm < 0 ? pcm / 32768 : pcm / 32767;
        continue;
      }
      const value = note.instrument < 8
        ? sampleBuiltinWaveform(note.instrument, phase / 65536, { noiseIndex: phase, seed: (seed ?? 0x5038) ^ note.sourceNote })
        : 0;
      const target = waveformToPcm(value, note.volume / 7);
      const pcm = Math.round(target * remaining / transitionFrames);
      int16Samples[frame] = pcm;
      samples[frame] = pcm < 0 ? pcm / 32768 : pcm / 32767;
    }
  }
  return { kind: "sfx", index: timeline.sound, sampleRate, channels: 1, duration: frames / sampleRate, samples, int16Samples, timeline };
}

function softClip(value) {
  if (value > 24575) return trunc((value - 24576) / 5) + 24576;
  if (value < -24575) return trunc((value + 24576) / 5) - 24576;
  return value;
}

function mixMusicInt16(voices, frames) {
  const output = new Int16Array(frames);
  const channelLeaves = [0, 2, 4, 6];
  for (let frame = 0; frame < frames; frame += 1) {
    let level = new Int32Array(16);
    for (let channel = 0; channel < 4; channel += 1) {
      level[channelLeaves[channel]] = voices[channel]?.int16Samples[frame] || 0;
    }
    while (level.length > 1) {
      const next = new Int32Array(level.length >> 1);
      for (let index = 0; index < next.length; index += 1) {
        next[index] = softClip(level[index * 2] + level[index * 2 + 1]);
      }
      level = next;
    }
    output[frame] = masterPcm(level[0]);
  }
  return output;
}

export function renderMusicPatternPcm(payloadValue, pattern, options = {}) {
  const payload = validatePayload(payloadValue);
  const sampleRate = Math.round(finitePositive(options.sampleRate ?? DEFAULT_SAMPLE_RATE, "sampleRate"));
  if (sampleRate !== DEFAULT_SAMPLE_RATE) {
    const native = renderMusicPatternPcm(payload, pattern, { ...options, sampleRate: DEFAULT_SAMPLE_RATE });
    return pcmResultAtRate(native, sampleRate);
  }
  const timeline = buildMusicPatternTimeline(payload, pattern, options);
  const sharedPrng = options.seed === undefined
    ? { a: 1610651477, b: -559038737 }
    : { a: options.seed | 0, b: (options.seed ^ 0xdeadbeef) | 0 };
  integerInRange(options.channelMask ?? 15, 0, 15, "music channel mask");
  const gainNumerator = integerInRange(options.gainNumerator ?? 256, 0, 256, "music gain numerator");
  const voiceByChannel = timeline.channels.map(channel => channel.timeline?.audibleNotes
    ? renderSfxPcm(payload, channel.sfx, { ...options, sampleRate, rawMixerOutput: true,
      seed: options.seed === undefined ? undefined : options.seed ^ channel.channel, sharedPrng, gainNumerator,
      fade: options.fade, gainSchedule: options.gainSchedule })
    : null);
  const frames = Math.max(1, Math.ceil(timeline.duration * sampleRate));
  const int16Samples = mixMusicInt16(voiceByChannel, frames);
  const samples = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame += 1) {
    const pcm = int16Samples[frame];
    samples[frame] = pcm < 0 ? pcm / 32768 : pcm / 32767;
  }
  return { kind: "music-pattern", index: timeline.pattern, sampleRate, channels: 1, duration: samples.length / sampleRate,
    samples, int16Samples, timeline, voices: voiceByChannel.filter(Boolean).length };
}

export function renderMusicPcm(payloadValue, startPattern = 0, options = {}) {
  const payload = validatePayload(payloadValue);
  const sampleRate = Math.round(finitePositive(options.sampleRate ?? DEFAULT_SAMPLE_RATE, "sampleRate"));
  if (sampleRate !== DEFAULT_SAMPLE_RATE) {
    const native = renderMusicPcm(payload, startPattern, { ...options, sampleRate: DEFAULT_SAMPLE_RATE });
    return pcmResultAtRate(native, sampleRate);
  }
  const timeline = buildMusicSequenceTimeline(payload, startPattern, options);
  const frames = Math.max(1, Math.ceil(timeline.duration * sampleRate));
  const samples = new Float32Array(frames);
  const int16Samples = new Int16Array(frames);
  let voices = 0;
  for (const entry of timeline.patterns) {
    const rendered = renderMusicPatternPcm(payload, entry.pattern, { ...options, sampleRate });
    const offset = Math.round(entry.start * sampleRate);
    const limit = Math.min(rendered.samples.length, frames - offset);
    voices += rendered.voices;
    for (let frame = 0; frame < limit; frame += 1) {
      samples[offset + frame] = clamp(samples[offset + frame] + rendered.samples[frame]);
      int16Samples[offset + frame] = rendered.int16Samples[frame];
    }
  }
  return {
    kind: "music",
    index: timeline.startPattern,
    sampleRate,
    channels: 1,
    duration: samples.length / sampleRate,
    samples,
    int16Samples,
    timeline,
    voices,
  };
}

export function encodeWav(pcmValue) {
  const sampleRate = Math.round(finitePositive(pcmValue.sampleRate, "sampleRate"));
  const samples = pcmValue.samples instanceof Float32Array ? pcmValue.samples : new Float32Array(pcmValue.samples || []);
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (offset, value) => { for (let index = 0; index < value.length; index += 1) bytes[offset + index] = value.charCodeAt(index); };
  text(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); text(8, "WAVE");
  text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index += 1) {
    const value = clamp(samples[index]);
    view.setInt16(44 + index * 2, value < 0 ? Math.round(value * 32768) : Math.round(value * 32767), true);
  }
  return bytes;
}
