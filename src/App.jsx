import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Music,
  Upload,
  Play,
  Pause,
  Download,
  Waves,
  Info,
  Timer,
  Sparkles,
  Lock,
  Unlock,
  FileJson,
} from "lucide-react";

// BondTones — single-file MVP++
// Adds:
// - Per-track (per slot) settings memory + link/unlink toggle
// - Save/Load preset JSON (Active or All slots)
// - Presets + Session timer + Fade + Pad/Noise layers + WAV/FLAC export
//
// Notes:
// - Browser decoding of FLAC varies. WAV is most reliable for loading.
// - Client FLAC export depends on the npm package "libflacjs".
// - Server FLAC export assumes POST /api/encode/flac (body: audio/wav) => audio/flac

const SLOTS = [
  { key: "day", label: "DAY", subtitle: "Alert + Gentle Focus" },
  { key: "night", label: "NIGHT", subtitle: "Calm + Sleepy" },
  { key: "bal", label: "BALANCE", subtitle: "Centered + Steady" },
];

function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n));
}

function formatTime(sec) {
  if (!Number.isFinite(sec)) return "0:00";
  sec = Math.max(0, sec);
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function writeString(view, offset, str) {
  for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
}

function encodeWavFromAudioBuffer(audioBuffer) {
  // 16-bit PCM WAV
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const length = audioBuffer.length;

  const interleaved = new Float32Array(length * numChannels);
  for (let ch = 0; ch < numChannels; ch++) {
    const data = audioBuffer.getChannelData(ch);
    for (let i = 0; i < length; i++) interleaved[i * numChannels + ch] = data[i];
  }

  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = length * blockAlign;

  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, "WAVE");

  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);

  writeString(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < interleaved.length; i++) {
    const s = clamp(interleaved[i], -1, 1);
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

function downloadJson(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
  downloadBlob(blob, filename);
}

function Slider({ label, value, min, max, step, onChange, suffix, hint }) {
  return (
    <div className="space-y-2">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-sm font-medium text-slate-100">{label}</div>
          {hint ? <div className="text-xs text-slate-400">{hint}</div> : null}
        </div>
        <div className="text-sm tabular-nums text-slate-200">
          {value}
          {suffix}
        </div>
      </div>
      <input
        className="w-full accent-slate-100"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

function Toggle({ label, checked, onChange, hint, icon }) {
  return (
    <button
      onClick={() => onChange(!checked)}
      className={`w-full rounded-2xl border px-4 py-3 text-left transition ${
        checked
          ? "border-emerald-400/60 bg-emerald-400/10"
          : "border-white/10 bg-white/5 hover:bg-white/7"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-start gap-2">
          {icon ? (
            <span className="mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-xl border border-white/10 bg-white/7">
              {icon}
            </span>
          ) : null}
          <div>
            <div className="text-sm font-medium text-slate-100">{label}</div>
            {hint ? <div className="text-xs text-slate-400">{hint}</div> : null}
          </div>
        </div>
        <div className={`h-6 w-10 rounded-full p-1 ${checked ? "bg-emerald-400/60" : "bg-white/10"}`}>
          <div
            className={`h-4 w-4 rounded-full bg-white transition-transform ${
              checked ? "translate-x-4" : "translate-x-0"
            }`}
          />
        </div>
      </div>
    </button>
  );
}

function Card({ children, className = "" }) {
  return (
    <div
      className={`rounded-3xl border border-white/10 bg-gradient-to-b from-white/8 to-white/4 shadow-[0_10px_30px_rgba(0,0,0,0.25)] ${className}`}
    >
      {children}
    </div>
  );
}

function Badge({ children }) {
  return (
    <span className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-200">
      {children}
    </span>
  );
}

function smallButtonClass(active) {
  return `rounded-2xl border px-3 py-2 text-xs transition ${
    active ? "border-white/20 bg-white/10" : "border-white/10 bg-white/5 hover:bg-white/7"
  }`;
}

function presetFor(slotKey) {
  // A gentle default per mode
  if (slotKey === "day") {
    return {
      masterVol: 0.92,

      toneOn: true,
      toneHz: 432,
      toneVol: 0.06,

      padOn: true,
      padVol: 0.05,
      padFundDiv: 4,
      padCutoff: 900,

      noiseOn: true,
      noiseVol: 0.025,
      noiseCutoff: 1100,

      pulseOn: true,
      pulseBpm: 96,
      pulseToneHz: 120,
      pulseVol: 0.075,
      pulseWidthMs: 80,

      sessionOn: false,
      sessionMinutes: 10,
      fadeInSec: 4,
      fadeOutSec: 6,

      flacCompression: 5,
    };
  }

  if (slotKey === "night") {
    return {
      masterVol: 0.9,

      toneOn: true,
      toneHz: 432,
      toneVol: 0.05,

      padOn: true,
      padVol: 0.06,
      padFundDiv: 6,
      padCutoff: 650,

      noiseOn: true,
      noiseVol: 0.03,
      noiseCutoff: 700,

      pulseOn: true,
      pulseBpm: 60,
      pulseToneHz: 90,
      pulseVol: 0.05,
      pulseWidthMs: 110,

      sessionOn: true,
      sessionMinutes: 15,
      fadeInSec: 10,
      fadeOutSec: 12,

      flacCompression: 6,
    };
  }

  // balance
  return {
    masterVol: 0.92,

    toneOn: true,
    toneHz: 432,
    toneVol: 0.06,

    padOn: true,
    padVol: 0.055,
    padFundDiv: 5,
    padCutoff: 800,

    noiseOn: true,
    noiseVol: 0.028,
    noiseCutoff: 900,

    pulseOn: true,
    pulseBpm: 84,
    pulseToneHz: 110,
    pulseVol: 0.065,
    pulseWidthMs: 95,

    sessionOn: true,
    sessionMinutes: 10,
    fadeInSec: 6,
    fadeOutSec: 8,

    flacCompression: 5,
  };
}

// ---------- FLAC helpers (client-side) ----------
let _flacPromise;
async function getFlacModule() {
  if (_flacPromise) return _flacPromise;
  _flacPromise = (async () => {
    const mod = await import("libflacjs");
    const factory = mod.default ?? mod;
    const Flac = typeof factory === "function" ? factory() : factory;

    if (typeof Flac?.isReady === "function" && Flac.isReady()) return Flac;

    await new Promise((resolve) => {
      if (typeof Flac?.onready === "function") {
        Flac.onready(() => resolve());
        return;
      }
      if (typeof Flac?.on === "function") {
        Flac.on("ready", () => resolve());
        return;
      }
      resolve();
    });

    return Flac;
  })();
  return _flacPromise;
}

async function encodeFlacFromAudioBuffer(audioBuffer, { bitsPerSample = 16, compression = 5, verify = false } = {}) {
  const Flac = await getFlacModule();

  const encMod = await import("libflacjs/lib/encoder");
  const utilsMod = await import("libflacjs/lib/utils");
  const Encoder = encMod.Encoder ?? encMod.default?.Encoder ?? encMod.default;
  const exportFlacFile = utilsMod.exportFlacFile ?? utilsMod.default?.exportFlacFile;

  if (!Encoder || !exportFlacFile) throw new Error("libflacjs encoder utils not available");

  const sampleRate = audioBuffer.sampleRate;
  const channels = audioBuffer.numberOfChannels;

  const length = audioBuffer.length;
  const maxInt = bitsPerSample === 24 ? 0x7fffff : 0x7fff;
  const minInt = bitsPerSample === 24 ? -0x800000 : -0x8000;
  const scale = bitsPerSample === 24 ? 0x7fffff : 0x7fff;

  const interleaved = new Int32Array(length * channels);
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const f = clamp(audioBuffer.getChannelData(ch)[i], -1, 1);
      let s = Math.round(f * scale);
      s = clamp(s, minInt, maxInt);
      interleaved[i * channels + ch] = s;
    }
  }

  const encoder = new Encoder(Flac, {
    sampleRate,
    channels,
    bitsPerSample,
    compression,
    verify,
    isOgg: false,
  });

  const framesPerChunk = 65536;
  const totalFrames = length;
  for (let start = 0; start < totalFrames; start += framesPerChunk) {
    const end = Math.min(totalFrames, start + framesPerChunk);
    const chunkFrames = end - start;
    const chunk = interleaved.subarray(start * channels, end * channels);
    encoder.encode(chunk, chunkFrames);
  }

  encoder.encode();

  const encData = encoder.getSamples();
  const metadata = encoder.metadata;
  encoder.destroy();

  return exportFlacFile(encData, metadata, false);
}

function isPlainObject(x) {
  return x && typeof x === "object" && !Array.isArray(x);
}

function normalizeSettings(input, fallback) {
  // Keep only known keys; clamp where sensible.
  const out = { ...fallback };
  if (!isPlainObject(input)) return out;

  const set = (k, v) => {
    if (typeof out[k] === "boolean") out[k] = Boolean(v);
    else if (typeof out[k] === "number") out[k] = Number(v);
  };

  Object.keys(out).forEach((k) => {
    if (k in input) set(k, input[k]);
  });

  // Clamp a few
  out.masterVol = clamp(out.masterVol, 0, 1.2);
  out.toneHz = clamp(out.toneHz, 396, 528);
  out.toneVol = clamp(out.toneVol, 0, 0.2);

  out.padVol = clamp(out.padVol, 0, 0.2);
  out.padFundDiv = clamp(out.padFundDiv, 2, 10);
  out.padCutoff = clamp(out.padCutoff, 250, 2000);

  out.noiseVol = clamp(out.noiseVol, 0, 0.2);
  out.noiseCutoff = clamp(out.noiseCutoff, 200, 5000);

  out.pulseBpm = clamp(out.pulseBpm, 30, 180);
  out.pulseToneHz = clamp(out.pulseToneHz, 40, 220);
  out.pulseVol = clamp(out.pulseVol, 0, 0.2);
  out.pulseWidthMs = clamp(out.pulseWidthMs, 30, 250);

  out.sessionMinutes = clamp(out.sessionMinutes, 5, 60);
  out.fadeInSec = clamp(out.fadeInSec, 0, 30);
  out.fadeOutSec = clamp(out.fadeOutSec, 0, 45);

  out.flacCompression = clamp(out.flacCompression, 0, 8);

  return out;
}

// ---------- main component ----------
export default function BondTonesApp() {
  const [active, setActive] = useState("day");

  // Slot audio buffers + filenames
  const [buffers, setBuffers] = useState({ day: null, night: null, bal: null });
  const [names, setNames] = useState({ day: "", night: "", bal: "" });

  // Settings: per-slot memory
  const [lockPerTrack, setLockPerTrack] = useState(true); // ON => each slot keeps its own; OFF => linked across all
  const [settingsBySlot, setSettingsBySlot] = useState(() => ({
    day: presetFor("day"),
    night: presetFor("night"),
    bal: presetFor("bal"),
  }));

  // Export state
  const [exportBusy, setExportBusy] = useState(false);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [plannedEnd, setPlannedEnd] = useState(null);

  const rafRef = useRef(null);
  const ctxRef = useRef(null);
  const graphRef = useRef({});
  const startTimeRef = useRef(0);
  const pauseOffsetRef = useRef(0);

  const isPlayingRef = useRef(false);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const currentBuffer = buffers[active];
  const currentName = names[active];
  const s = settingsBySlot[active];

  const slotMeta = useMemo(() => SLOTS.find((x) => x.key === active) || SLOTS[0], [active]);

  const presetFileInputRef = useRef(null);

  useEffect(() => {
    if (currentBuffer) setDuration(currentBuffer.duration);
    else setDuration(0);
    setPosition(0);
    setPlannedEnd(null);
    pauseOffsetRef.current = 0;
    stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => {
    return () => {
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateSettings(patch) {
    setSettingsBySlot((prev) => {
      if (!lockPerTrack) {
        return {
          day: { ...prev.day, ...patch },
          night: { ...prev.night, ...patch },
          bal: { ...prev.bal, ...patch },
        };
      }
      return { ...prev, [active]: { ...prev[active], ...patch } };
    });
  }

  function applyPreset(presetKey) {
    const target = normalizeSettings(presetFor(presetKey), presetFor("bal"));
    if (!lockPerTrack) {
      setSettingsBySlot({ day: { ...target }, night: { ...target }, bal: { ...target } });
      return;
    }
    setSettingsBySlot((prev) => ({ ...prev, [active]: { ...target } }));
  }

  async function ensureContext() {
    if (!ctxRef.current) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      ctxRef.current = new AudioContext();
    }
    if (ctxRef.current.state === "suspended") {
      try {
        await ctxRef.current.resume();
      } catch {
        // ignore
      }
    }
    return ctxRef.current;
  }

  async function loadFile(slotKey, file) {
    const ctx = await ensureContext();
    const arr = await file.arrayBuffer();
    let audioBuffer;
    try {
      audioBuffer = await ctx.decodeAudioData(arr.slice(0));
    } catch {
      alert("Could not decode this file in your browser. Try WAV, or a different browser (Chrome typically supports more formats).");
      return;
    }

    setBuffers((prev) => ({ ...prev, [slotKey]: audioBuffer }));
    setNames((prev) => ({ ...prev, [slotKey]: file.name }));

    if (slotKey === active) {
      setDuration(audioBuffer.duration);
      setPosition(0);
      setPlannedEnd(null);
      pauseOffsetRef.current = 0;
    }
  }

  function createNoiseSource(ctx) {
    const seconds = 2;
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(seconds * sampleRate);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    return src;
  }

  function buildGraph(ctx, audioBuffer, settings, offsetSeconds = 0) {
    teardownGraph();

    const pre = ctx.createGain();
    const master = ctx.createGain();

    pre.gain.value = 0;
    master.gain.value = settings.masterVol;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 18;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;

    pre.connect(master);
    master.connect(limiter);
    limiter.connect(ctx.destination);

    // Base
    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(pre);

    // Ambience bus
    const ambBus = ctx.createGain();
    ambBus.gain.value = 1;
    ambBus.connect(pre);

    // Tone
    let toneOsc, toneFilter, toneGain;
    if (settings.toneOn) {
      toneOsc = ctx.createOscillator();
      toneOsc.type = "sine";
      toneOsc.frequency.value = settings.toneHz;

      toneFilter = ctx.createBiquadFilter();
      toneFilter.type = "lowpass";
      toneFilter.frequency.value = 650;
      toneFilter.Q.value = 0.7;

      toneGain = ctx.createGain();
      toneGain.gain.value = settings.toneVol;

      toneOsc.connect(toneFilter);
      toneFilter.connect(toneGain);
      toneGain.connect(ambBus);
    }

    // Pad
    let padOscs = [], padLPF, padGain, padLFO, padLFOGain;
    if (settings.padOn) {
      const f0 = settings.toneHz / Math.max(1, settings.padFundDiv);
      const detunes = [-7, +6, -2];

      padGain = ctx.createGain();
      padGain.gain.value = settings.padVol;

      padLPF = ctx.createBiquadFilter();
      padLPF.type = "lowpass";
      padLPF.frequency.value = settings.padCutoff;
      padLPF.Q.value = 0.6;

      padLFO = ctx.createOscillator();
      padLFO.type = "sine";
      padLFO.frequency.value = 0.06;
      padLFOGain = ctx.createGain();
      padLFOGain.gain.value = settings.padVol * 0.35;
      padLFO.connect(padLFOGain);
      padLFOGain.connect(padGain.gain);

      detunes.forEach((cents, idx) => {
        const o = ctx.createOscillator();
        o.type = idx === 0 ? "triangle" : "sine";
        o.frequency.value = f0 * (idx === 2 ? 2 : 1);
        o.detune.value = cents;
        o.connect(padLPF);
        padOscs.push(o);
      });

      padLPF.connect(padGain);
      padGain.connect(ambBus);
    }

    // Noise
    let noiseSrc, noiseGainNode, noiseLPF;
    if (settings.noiseOn) {
      noiseSrc = createNoiseSource(ctx);

      const noiseHPF = ctx.createBiquadFilter();
      noiseHPF.type = "highpass";
      noiseHPF.frequency.value = 80;
      noiseHPF.Q.value = 0.7;

      noiseLPF = ctx.createBiquadFilter();
      noiseLPF.type = "lowpass";
      noiseLPF.frequency.value = settings.noiseCutoff;
      noiseLPF.Q.value = 0.6;

      noiseGainNode = ctx.createGain();
      noiseGainNode.gain.value = settings.noiseVol;

      noiseSrc.connect(noiseHPF);
      noiseHPF.connect(noiseLPF);
      noiseLPF.connect(noiseGainNode);
      noiseGainNode.connect(ambBus);
    }

    // Pulse
    let pulseOsc, pulseGain;
    if (settings.pulseOn) {
      pulseOsc = ctx.createOscillator();
      pulseOsc.type = "sine";
      pulseOsc.frequency.value = settings.pulseToneHz;

      pulseGain = ctx.createGain();
      pulseGain.gain.value = 0;

      pulseOsc.connect(pulseGain);
      pulseGain.connect(pre);
    }

    const now = ctx.currentTime;
    const startAt = now + 0.04;

    const remaining = Math.max(0, audioBuffer.duration - offsetSeconds);
    const sessionLen = settings.sessionOn ? Math.max(5, settings.sessionMinutes * 60) : Infinity;
    const playLen = Math.min(remaining, sessionLen);

    const endAt = startAt + playLen;
    setPlannedEnd(clamp(offsetSeconds + playLen, 0, audioBuffer.duration));

    // Fade scheduling
    const fi = clamp(settings.fadeInSec, 0, 30);
    pre.gain.cancelScheduledValues(startAt);
    pre.gain.setValueAtTime(0, startAt);
    pre.gain.linearRampToValueAtTime(1, startAt + Math.min(fi, playLen * 0.5));

    const fo = clamp(settings.fadeOutSec, 0, 45);
    const fadeOutStart = Math.max(startAt, endAt - Math.min(fo, playLen * 0.8));
    pre.gain.setValueAtTime(1, fadeOutStart);
    pre.gain.linearRampToValueAtTime(0, endAt);

    // Start
    src.start(startAt, offsetSeconds);
    toneOsc?.start(startAt);
    padOscs.forEach((o) => o.start(startAt));
    padLFO?.start(startAt);
    noiseSrc?.start(startAt);
    pulseOsc?.start(startAt);

    // Pulse gating schedule
    if (pulseGain) {
      const interval = 60 / settings.pulseBpm;
      const width = settings.pulseWidthMs / 1000;
      const attack = 0.008;
      const release = 0.045;

      pulseGain.gain.cancelScheduledValues(startAt);

      let t = startAt;
      while (t < endAt) {
        const up = t;
        const down = Math.min(t + width, endAt);

        pulseGain.gain.setValueAtTime(0, up);
        pulseGain.gain.linearRampToValueAtTime(settings.pulseVol, up + attack);
        pulseGain.gain.setValueAtTime(settings.pulseVol, Math.max(up + attack, down - release));
        pulseGain.gain.linearRampToValueAtTime(0, down);

        t += interval;
      }
    }

    // Stop
    src.stop(endAt);
    toneOsc?.stop(endAt);
    padOscs.forEach((o) => o.stop(endAt));
    padLFO?.stop(endAt);
    noiseSrc?.stop(endAt);
    pulseOsc?.stop(endAt);

    startTimeRef.current = startAt - offsetSeconds;

    src.onended = () => {
      setIsPlaying(false);
      setPosition(0);
      setPlannedEnd(null);
      pauseOffsetRef.current = 0;
      teardownGraph();
    };

    graphRef.current = {
      ctx,
      src,
      pre,
      master,
      limiter,
      toneOsc,
      toneFilter,
      toneGain,
      padOscs,
      padLPF,
      padGain,
      padLFO,
      padLFOGain,
      noiseSrc,
      noiseGainNode,
      noiseLPF,
      pulseOsc,
      pulseGain,
    };

    setIsPlaying(true);

    const tick = () => {
      if (!graphRef.current?.ctx || !isPlayingRef.current) return;
      const ctxNow = graphRef.current.ctx.currentTime;
      const pos = Math.max(0, ctxNow - startTimeRef.current);
      setPosition(Math.min(audioBuffer.duration, pos));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  function teardownGraph() {
    const g = graphRef.current;
    graphRef.current = {};

    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (!g?.ctx) return;

    try {
      g.src?.disconnect();
      g.pre?.disconnect();
      g.master?.disconnect();
      g.limiter?.disconnect();

      g.toneOsc?.disconnect();
      g.toneFilter?.disconnect();
      g.toneGain?.disconnect();

      g.padOscs?.forEach((o) => o.disconnect());
      g.padLPF?.disconnect();
      g.padGain?.disconnect();
      g.padLFO?.disconnect();
      g.padLFOGain?.disconnect();

      g.noiseSrc?.disconnect();
      g.noiseGainNode?.disconnect();
      g.noiseLPF?.disconnect();

      g.pulseOsc?.disconnect();
      g.pulseGain?.disconnect();
    } catch {
      // ignore
    }
  }

  async function play() {
    if (!currentBuffer) {
      alert("Load an audio file first.");
      return;
    }
    const ctx = await ensureContext();
    buildGraph(ctx, currentBuffer, settingsBySlot[active], pauseOffsetRef.current || 0);
  }

  function pause() {
    const g = graphRef.current;
    if (!g?.ctx) return;

    const offset = Math.max(0, g.ctx.currentTime - startTimeRef.current);
    pauseOffsetRef.current = clamp(offset, 0, currentBuffer?.duration ?? offset);

    setIsPlaying(false);
    teardownGraph();
  }

  function stop() {
    setIsPlaying(false);
    pauseOffsetRef.current = 0;
    setPosition(0);
    setPlannedEnd(null);
    teardownGraph();
  }

  async function renderOfflineMix(settings) {
    if (!currentBuffer) throw new Error("No buffer");

    const sampleRate = 48000;
    const channels = Math.max(1, currentBuffer.numberOfChannels);

    const sessionLen = settings.sessionOn ? Math.max(5, settings.sessionMinutes * 60) : Infinity;
    const playLen = Math.min(currentBuffer.duration, sessionLen);

    const length = Math.ceil(playLen * sampleRate);
    const offline = new OfflineAudioContext(channels, length, sampleRate);

    const pre = offline.createGain();
    pre.gain.value = 0;

    const master = offline.createGain();
    master.gain.value = settings.masterVol;

    const limiter = offline.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 18;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;

    pre.connect(master);
    master.connect(limiter);
    limiter.connect(offline.destination);

    // Base
    const src = offline.createBufferSource();
    src.buffer = currentBuffer;
    src.connect(pre);

    // Ambience
    const ambBus = offline.createGain();
    ambBus.gain.value = 1;
    ambBus.connect(pre);

    // Tone
    let toneOsc;
    if (settings.toneOn) {
      toneOsc = offline.createOscillator();
      toneOsc.type = "sine";
      toneOsc.frequency.value = settings.toneHz;

      const f = offline.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 650;
      f.Q.value = 0.7;

      const g = offline.createGain();
      g.gain.value = settings.toneVol;

      toneOsc.connect(f);
      f.connect(g);
      g.connect(ambBus);
    }

    // Pad
    let padOscs = [], padLFO;
    if (settings.padOn) {
      const f0 = settings.toneHz / Math.max(1, settings.padFundDiv);

      const pGain = offline.createGain();
      pGain.gain.value = settings.padVol;

      const pLPF = offline.createBiquadFilter();
      pLPF.type = "lowpass";
      pLPF.frequency.value = settings.padCutoff;
      pLPF.Q.value = 0.6;

      const detunes = [-7, +6, -2];
      detunes.forEach((cents, idx) => {
        const o = offline.createOscillator();
        o.type = idx === 0 ? "triangle" : "sine";
        o.frequency.value = f0 * (idx === 2 ? 2 : 1);
        o.detune.value = cents;
        o.connect(pLPF);
        padOscs.push(o);
      });

      padLFO = offline.createOscillator();
      padLFO.type = "sine";
      padLFO.frequency.value = 0.06;
      const lfoG = offline.createGain();
      lfoG.gain.value = settings.padVol * 0.35;
      padLFO.connect(lfoG);
      lfoG.connect(pGain.gain);

      pLPF.connect(pGain);
      pGain.connect(ambBus);
    }

    // Noise
    let noiseSrc;
    if (settings.noiseOn) {
      const seconds = 2;
      const nLen = Math.floor(seconds * sampleRate);
      const nBuf = offline.createBuffer(1, nLen, sampleRate);
      const d = nBuf.getChannelData(0);
      for (let i = 0; i < nLen; i++) d[i] = Math.random() * 2 - 1;

      noiseSrc = offline.createBufferSource();
      noiseSrc.buffer = nBuf;
      noiseSrc.loop = true;

      const hpf = offline.createBiquadFilter();
      hpf.type = "highpass";
      hpf.frequency.value = 80;
      hpf.Q.value = 0.7;

      const lpf = offline.createBiquadFilter();
      lpf.type = "lowpass";
      lpf.frequency.value = settings.noiseCutoff;
      lpf.Q.value = 0.6;

      const g = offline.createGain();
      g.gain.value = settings.noiseVol;

      noiseSrc.connect(hpf);
      hpf.connect(lpf);
      lpf.connect(g);
      g.connect(ambBus);
    }

    // Pulse
    let pulseOsc, pulseGain;
    if (settings.pulseOn) {
      pulseOsc = offline.createOscillator();
      pulseOsc.type = "sine";
      pulseOsc.frequency.value = settings.pulseToneHz;

      pulseGain = offline.createGain();
      pulseGain.gain.value = 0;
      pulseOsc.connect(pulseGain);
      pulseGain.connect(pre);

      const interval = 60 / settings.pulseBpm;
      const width = settings.pulseWidthMs / 1000;
      const attack = 0.008;
      const release = 0.045;

      let t = 0;
      while (t < playLen) {
        const up = t;
        const down = Math.min(t + width, playLen);

        pulseGain.gain.setValueAtTime(0, up);
        pulseGain.gain.linearRampToValueAtTime(settings.pulseVol, up + attack);
        pulseGain.gain.setValueAtTime(settings.pulseVol, Math.max(up + attack, down - release));
        pulseGain.gain.linearRampToValueAtTime(0, down);

        t += interval;
      }
    }

    // Fades
    const fi = clamp(settings.fadeInSec, 0, 30);
    const fo = clamp(settings.fadeOutSec, 0, 45);

    pre.gain.setValueAtTime(0, 0);
    pre.gain.linearRampToValueAtTime(1, Math.min(fi, playLen * 0.5));

    const fadeOutStart = Math.max(0, playLen - Math.min(fo, playLen * 0.8));
    pre.gain.setValueAtTime(1, fadeOutStart);
    pre.gain.linearRampToValueAtTime(0, playLen);

    // Start/stop
    src.start(0);
    src.stop(playLen);

    toneOsc?.start(0);
    toneOsc?.stop(playLen);

    padOscs.forEach((o) => {
      o.start(0);
      o.stop(playLen);
    });
    padLFO?.start(0);
    padLFO?.stop(playLen);

    noiseSrc?.start(0);
    noiseSrc?.stop(playLen);

    pulseOsc?.start(0);
    pulseOsc?.stop(playLen);

    const rendered = await offline.startRendering();
    return { rendered, playLen };
  }

  function mixLabel(settings) {
    const parts = [];
    if (settings.toneOn) parts.push(`${settings.toneHz}Hz`);
    if (settings.padOn) parts.push("PAD");
    if (settings.noiseOn) parts.push("NOISE");
    if (settings.pulseOn) parts.push(`P${settings.pulseBpm}`);
    if (settings.sessionOn) parts.push(`S${settings.sessionMinutes}m`);
    return parts.join("_") || "BASE";
  }

  async function exportWav() {
    if (!currentBuffer) {
      alert("Load an audio file first.");
      return;
    }
    setExportBusy(true);
    try {
      const settings = settingsBySlot[active];
      const { rendered } = await renderOfflineMix(settings);
      const wav = encodeWavFromAudioBuffer(rendered);
      const base = (currentName || slotMeta.label).replace(/\.[^.]+$/, "");
      downloadBlob(wav, `${base}_BondTones_${slotMeta.label}_${mixLabel(settings)}.wav`);
    } catch {
      alert("WAV export failed in this browser.");
    } finally {
      setExportBusy(false);
    }
  }

  async function exportFlacClient() {
    if (!currentBuffer) {
      alert("Load an audio file first.");
      return;
    }
    setExportBusy(true);
    try {
      const settings = settingsBySlot[active];
      const { rendered } = await renderOfflineMix(settings);
      const flacBlob = await encodeFlacFromAudioBuffer(rendered, {
        bitsPerSample: 16,
        compression: settings.flacCompression,
        verify: false,
      });
      const base = (currentName || slotMeta.label).replace(/\.[^.]+$/, "");
      downloadBlob(flacBlob, `${base}_BondTones_${slotMeta.label}_${mixLabel(settings)}.flac`);
    } catch (e) {
      console.error(e);
      alert("Client FLAC export failed (libflacjs). Try WAV export, or use Server FLAC if you add the backend endpoint.");
    } finally {
      setExportBusy(false);
    }
  }

  async function exportFlacServer() {
    if (!currentBuffer) {
      alert("Load an audio file first.");
      return;
    }
    setExportBusy(true);
    try {
      const settings = settingsBySlot[active];
      const { rendered } = await renderOfflineMix(settings);
      const wav = encodeWavFromAudioBuffer(rendered);

      const res = await fetch("/api/encode/flac", {
        method: "POST",
        headers: { "Content-Type": "audio/wav" },
        body: wav,
      });
      if (!res.ok) throw new Error("Server returned non-OK");

      const flac = await res.blob();
      const base = (currentName || slotMeta.label).replace(/\.[^.]+$/, "");
      downloadBlob(flac, `${base}_BondTones_${slotMeta.label}_${mixLabel(settings)}_SERVER.flac`);
    } catch (e) {
      console.error(e);
      alert("Server FLAC export failed. You need to implement POST /api/encode/flac, or use WAV / Client FLAC.");
    } finally {
      setExportBusy(false);
    }
  }

  // ---------- Preset JSON Save/Load ----------
  function exportPresetActive() {
    const settings = settingsBySlot[active];
    downloadJson(
      {
        type: "bondtones-preset",
        version: 1,
        slot: active,
        createdAt: new Date().toISOString(),
        settings,
      },
      `BondTones_Preset_${slotMeta.label}.json`
    );
  }

  function exportPresetAll() {
    downloadJson(
      {
        type: "bondtones-presets",
        version: 1,
        createdAt: new Date().toISOString(),
        lockPerTrack,
        slots: settingsBySlot,
      },
      "BondTones_Presets_AllSlots.json"
    );
  }

  async function importPresetFromFile(file) {
    const text = await file.text();
    let obj;
    try {
      obj = JSON.parse(text);
    } catch {
      alert("That file is not valid JSON.");
      return;
    }

    // Support:
    // 1) {type:'bondtones-preset', settings:{...}} -> apply to active
    // 2) {type:'bondtones-presets', slots:{day,night,bal}} -> apply to all
    // 3) raw settings object -> apply to active

    const fallback = presetFor("bal");

    if (isPlainObject(obj) && obj.type === "bondtones-presets" && isPlainObject(obj.slots)) {
      const next = {
        day: normalizeSettings(obj.slots.day, presetFor("day")),
        night: normalizeSettings(obj.slots.night, presetFor("night")),
        bal: normalizeSettings(obj.slots.bal, presetFor("bal")),
      };
      setSettingsBySlot(next);
      if (typeof obj.lockPerTrack === "boolean") setLockPerTrack(obj.lockPerTrack);
      return;
    }

    if (isPlainObject(obj) && obj.type === "bondtones-preset" && isPlainObject(obj.settings)) {
      const normalized = normalizeSettings(obj.settings, settingsBySlot[active] ?? fallback);
      setSettingsBySlot((prev) => ({ ...prev, [active]: normalized }));
      return;
    }

    // Raw settings object
    if (isPlainObject(obj)) {
      const normalized = normalizeSettings(obj, settingsBySlot[active] ?? fallback);
      setSettingsBySlot((prev) => ({ ...prev, [active]: normalized }));
      return;
    }

    alert("Preset JSON format not recognized.");
  }

  const canPlay = Boolean(currentBuffer);

  return (
    <div className="min-h-screen bg-[radial-gradient(1200px_circle_at_10%_10%,rgba(99,102,241,0.22),transparent_55%),radial-gradient(900px_circle_at_90%_30%,rgba(16,185,129,0.16),transparent_50%),radial-gradient(800px_circle_at_45%_90%,rgba(244,63,94,0.12),transparent_55%),linear-gradient(to_bottom,rgba(2,6,23,1),rgba(15,23,42,1))] text-slate-100">
      <div className="mx-auto w-full max-w-6xl px-4 py-10">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-6">
          {/* Header */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-white/8 border border-white/10">
                <Waves className="h-6 w-6" />
              </div>
              <div>
                <div className="text-2xl font-semibold tracking-tight">BondTones</div>
                <div className="text-sm text-slate-300">Soothing mixes for bonding sessions — presets, timer, layers, and export.</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge>Per-track lock</Badge>
              <Badge>Preset JSON</Badge>
              <Badge>Session timer</Badge>
              <Badge>Fade in/out</Badge>
              <Badge>Pad + Noise bed</Badge>
              <Badge>WAV + FLAC export</Badge>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_0.75fr]">
            {/* Left: Player */}
            <Card className="p-6">
              <div className="flex flex-col gap-5">
                {/* Slot tabs */}
                <div className="grid grid-cols-3 gap-2">
                  {SLOTS.map((slot) => {
                    const isActive = slot.key === active;
                    return (
                      <button
                        key={slot.key}
                        onClick={() => setActive(slot.key)}
                        className={`rounded-2xl border px-4 py-3 text-left transition ${
                          isActive ? "border-white/20 bg-white/10" : "border-white/10 bg-white/5 hover:bg-white/7"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-sm font-semibold">{slot.label}</div>
                            <div className="text-xs text-slate-400">{slot.subtitle}</div>
                          </div>
                          <Music className="h-4 w-4 opacity-70" />
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* File loader */}
                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="text-sm font-medium">Track for {slotMeta.label}</div>
                      <div className="text-xs text-slate-400">{currentName ? currentName : "No file loaded yet."}</div>
                    </div>

                    <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/7 px-4 py-2 text-sm hover:bg-white/10">
                      <Upload className="h-4 w-4" />
                      Load audio
                      <input
                        type="file"
                        accept="audio/*,.flac,.wav,.mp3,.m4a,.aac,.ogg"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) loadFile(active, f);
                          e.currentTarget.value = "";
                        }}
                      />
                    </label>
                  </div>
                </div>

                {/* Transport */}
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {!isPlaying ? (
                      <button
                        onClick={play}
                        disabled={!canPlay}
                        className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2 text-sm font-medium transition ${
                          canPlay
                            ? "bg-emerald-400/15 border border-emerald-400/30 hover:bg-emerald-400/20"
                            : "bg-white/5 border border-white/10 opacity-60 cursor-not-allowed"
                        }`}
                      >
                        <Play className="h-4 w-4" /> Play
                      </button>
                    ) : (
                      <button
                        onClick={pause}
                        className="inline-flex items-center gap-2 rounded-2xl bg-amber-400/15 border border-amber-400/30 px-4 py-2 text-sm font-medium hover:bg-amber-400/20"
                      >
                        <Pause className="h-4 w-4" /> Pause
                      </button>
                    )}

                    <button
                      onClick={stop}
                      className="inline-flex items-center gap-2 rounded-2xl bg-white/5 border border-white/10 px-4 py-2 text-sm hover:bg-white/10"
                    >
                      Stop
                    </button>

                    <button
                      onClick={exportWav}
                      disabled={!canPlay || exportBusy}
                      className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2 text-sm font-medium transition ${
                        canPlay && !exportBusy
                          ? "bg-indigo-400/15 border border-indigo-400/30 hover:bg-indigo-400/20"
                          : "bg-white/5 border border-white/10 opacity-60 cursor-not-allowed"
                      }`}
                      title="Exports an offline-rendered WAV."
                    >
                      <Download className="h-4 w-4" /> Export WAV
                    </button>

                    <button
                      onClick={exportFlacClient}
                      disabled={!canPlay || exportBusy}
                      className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2 text-sm font-medium transition ${
                        canPlay && !exportBusy
                          ? "bg-fuchsia-400/15 border border-fuchsia-400/30 hover:bg-fuchsia-400/20"
                          : "bg-white/5 border border-white/10 opacity-60 cursor-not-allowed"
                      }`}
                      title="Exports FLAC client-side using libflacjs."
                    >
                      <Sparkles className="h-4 w-4" /> Export FLAC
                    </button>

                    <button
                      onClick={exportFlacServer}
                      disabled={!canPlay || exportBusy}
                      className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2 text-sm font-medium transition ${
                        canPlay && !exportBusy
                          ? "bg-slate-200/10 border border-white/12 hover:bg-slate-200/15"
                          : "bg-white/5 border border-white/10 opacity-60 cursor-not-allowed"
                      }`}
                      title="Uses POST /api/encode/flac (you implement server)."
                    >
                      Server FLAC
                    </button>
                  </div>

                  {/* Scrubber */}
                  <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
                    <div className="flex items-center justify-between text-xs text-slate-300">
                      <div className="tabular-nums">{formatTime(position)}</div>
                      <div className="tabular-nums">{formatTime(duration)}</div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, duration)}
                      step={0.01}
                      className="mt-2 w-full accent-slate-100"
                      value={position}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setPosition(v);
                        pauseOffsetRef.current = v;
                        if (isPlaying) {
                          pause();
                          setTimeout(() => play(), 0);
                        }
                      }}
                      disabled={!canPlay}
                    />
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                      <div className="flex items-center gap-2">
                        <Timer className="h-3.5 w-3.5" />
                        <span>{s.sessionOn ? `Session: ${s.sessionMinutes} min` : "Session: off"}</span>
                      </div>
                      <div className="tabular-nums">{plannedEnd != null ? `Stops at ${formatTime(plannedEnd)}` : ""}</div>
                    </div>
                  </div>
                </div>

                {/* Safety note */}
                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 rounded-xl border border-white/10 bg-white/7 p-2">
                      <Info className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-sm font-medium">Heads-up</div>
                      <div className="text-xs text-slate-400 leading-relaxed">
                        Keep volume comfortable. This is not a medical device and does not diagnose or treat anything.
                        If you or baby feel discomfort, stop.
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </Card>

            {/* Right: Mixer */}
            <div className="flex flex-col gap-6">
              <Card className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-lg font-semibold">Mixer</div>
                    <div className="text-sm text-slate-400">Per-track lock + presets + save/load JSON.</div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-200">
                    {slotMeta.label}
                  </div>
                </div>

                {/* Lock toggle */}
                <div className="mt-5">
                  <Toggle
                    label="Lock settings per track"
                    checked={lockPerTrack}
                    onChange={(v) => setLockPerTrack(v)}
                    hint={lockPerTrack ? "Each slot remembers its own mix." : "All slots share the same mix (linked)."}
                    icon={lockPerTrack ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                  />
                </div>

                {/* Presets */}
                <div className="mt-5">
                  <div className="text-sm font-medium">Apply a vibe preset to the current slot</div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <button className={smallButtonClass(false)} onClick={() => applyPreset("day")}>DAY</button>
                    <button className={smallButtonClass(false)} onClick={() => applyPreset("night")}>NIGHT</button>
                    <button className={smallButtonClass(false)} onClick={() => applyPreset("bal")}>BALANCE</button>
                  </div>
                  <div className="mt-2 text-xs text-slate-400">
                    Tip: If you change mixer settings while playing, hit <span className="text-slate-200">Pause</span> then <span className="text-slate-200">Play</span>.
                  </div>
                </div>

                {/* Preset JSON */}
                <div className="mt-5 rounded-2xl border border-white/10 bg-white/5 p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-medium">Preset JSON</div>
                      <div className="text-xs text-slate-400">Save/Load the active mix or all slot mixes.</div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/7 p-2">
                      <FileJson className="h-4 w-4" />
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      className="rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-xs hover:bg-white/7"
                      onClick={exportPresetActive}
                    >
                      Export Active
                    </button>
                    <button
                      className="rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-xs hover:bg-white/7"
                      onClick={exportPresetAll}
                    >
                      Export All Slots
                    </button>

                    <button
                      className="col-span-2 rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-xs hover:bg-white/7"
                      onClick={() => presetFileInputRef.current?.click()}
                    >
                      Import Preset JSON…
                    </button>

                    <input
                      ref={presetFileInputRef}
                      type="file"
                      accept="application/json,.json"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) await importPresetFromFile(f);
                        e.currentTarget.value = "";
                      }}
                    />
                  </div>
                </div>

                {/* Controls */}
                <div className="mt-5 space-y-4">
                  <Slider
                    label="Master volume"
                    value={Number(s.masterVol.toFixed(2))}
                    min={0}
                    max={1.2}
                    step={0.01}
                    onChange={(v) => updateSettings({ masterVol: v })}
                    hint="Overall output (limiter engaged)."
                  />

                  {/* Session */}
                  <Toggle
                    label="Session timer"
                    checked={s.sessionOn}
                    onChange={(v) => updateSettings({ sessionOn: v })}
                    hint="Auto-stop after N minutes (with fade out)."
                    icon={<Timer className="h-4 w-4" />}
                  />
                  <div className="grid grid-cols-1 gap-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                    <Slider
                      label="Session length"
                      value={s.sessionMinutes}
                      min={5}
                      max={60}
                      step={1}
                      onChange={(v) => updateSettings({ sessionMinutes: v })}
                      suffix=" min"
                      hint="Only used when Session timer is ON."
                    />
                    <Slider
                      label="Fade in"
                      value={s.fadeInSec}
                      min={0}
                      max={30}
                      step={1}
                      onChange={(v) => updateSettings({ fadeInSec: v })}
                      suffix=" s"
                    />
                    <Slider
                      label="Fade out"
                      value={s.fadeOutSec}
                      min={0}
                      max={45}
                      step={1}
                      onChange={(v) => updateSettings({ fadeOutSec: v })}
                      suffix=" s"
                    />
                  </div>

                  {/* Ambience layers */}
                  <div className="text-sm font-semibold">Ambience layers</div>

                  <Toggle
                    label="432Hz tone"
                    checked={s.toneOn}
                    onChange={(v) => updateSettings({ toneOn: v })}
                    hint="Pure sine, filtered."
                  />
                  <div className="grid grid-cols-1 gap-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                    <Slider
                      label="Tone frequency"
                      value={s.toneHz}
                      min={396}
                      max={528}
                      step={1}
                      onChange={(v) => updateSettings({ toneHz: v })}
                      suffix=" Hz"
                      hint="Default is 432 Hz."
                    />
                    <Slider
                      label="Tone level"
                      value={Number(s.toneVol.toFixed(3))}
                      min={0}
                      max={0.2}
                      step={0.001}
                      onChange={(v) => updateSettings({ toneVol: v })}
                    />
                  </div>

                  <Toggle
                    label="Pad layer"
                    checked={s.padOn}
                    onChange={(v) => updateSettings({ padOn: v })}
                    hint="Soft body under the track (recommended)."
                  />
                  <div className="grid grid-cols-1 gap-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                    <Slider
                      label="Pad level"
                      value={Number(s.padVol.toFixed(3))}
                      min={0}
                      max={0.2}
                      step={0.001}
                      onChange={(v) => updateSettings({ padVol: v })}
                    />
                    <Slider
                      label="Pad fundamental divider"
                      value={s.padFundDiv}
                      min={2}
                      max={10}
                      step={1}
                      onChange={(v) => updateSettings({ padFundDiv: v })}
                      hint="Pad base = toneHz / divider (e.g., 4 → 108Hz)."
                    />
                    <Slider
                      label="Pad cutoff"
                      value={s.padCutoff}
                      min={250}
                      max={2000}
                      step={10}
                      onChange={(v) => updateSettings({ padCutoff: v })}
                      suffix=" Hz"
                    />
                  </div>

                  <Toggle
                    label="Noise bed"
                    checked={s.noiseOn}
                    onChange={(v) => updateSettings({ noiseOn: v })}
                    hint="Air / gentle hiss (filtered)."
                  />
                  <div className="grid grid-cols-1 gap-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                    <Slider
                      label="Noise level"
                      value={Number(s.noiseVol.toFixed(3))}
                      min={0}
                      max={0.2}
                      step={0.001}
                      onChange={(v) => updateSettings({ noiseVol: v })}
                    />
                    <Slider
                      label="Noise cutoff"
                      value={s.noiseCutoff}
                      min={200}
                      max={5000}
                      step={10}
                      onChange={(v) => updateSettings({ noiseCutoff: v })}
                      suffix=" Hz"
                    />
                  </div>

                  {/* Pulse */}
                  <div className="text-sm font-semibold">Isochronic pulse</div>
                  <Toggle
                    label="Pulse"
                    checked={s.pulseOn}
                    onChange={(v) => updateSettings({ pulseOn: v })}
                    hint="A tone that gates on/off at BPM."
                  />
                  <div className="grid grid-cols-1 gap-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                    <Slider
                      label="Pulse BPM"
                      value={s.pulseBpm}
                      min={30}
                      max={180}
                      step={1}
                      onChange={(v) => updateSettings({ pulseBpm: v })}
                      hint="Try 60–100 for gentle pulse."
                    />
                    <Slider
                      label="Pulse tone"
                      value={s.pulseToneHz}
                      min={40}
                      max={220}
                      step={1}
                      onChange={(v) => updateSettings({ pulseToneHz: v })}
                      suffix=" Hz"
                    />
                    <Slider
                      label="Pulse width"
                      value={s.pulseWidthMs}
                      min={30}
                      max={250}
                      step={1}
                      onChange={(v) => updateSettings({ pulseWidthMs: v })}
                      suffix=" ms"
                    />
                    <Slider
                      label="Pulse level"
                      value={Number(s.pulseVol.toFixed(3))}
                      min={0}
                      max={0.2}
                      step={0.001}
                      onChange={(v) => updateSettings({ pulseVol: v })}
                    />
                  </div>

                  {/* FLAC */}
                  <div className="text-sm font-semibold">FLAC export</div>
                  <div className="grid grid-cols-1 gap-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                    <Slider
                      label="Compression"
                      value={s.flacCompression}
                      min={0}
                      max={8}
                      step={1}
                      onChange={(v) => updateSettings({ flacCompression: v })}
                      hint="0 = fastest, 8 = smallest."
                    />
                    <div className="text-xs text-slate-400 leading-relaxed">
                      If client FLAC fails in your browser/bundler, use WAV export or implement the Server FLAC endpoint.
                    </div>
                  </div>
                </div>
              </Card>

              <Card className="p-6">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 rounded-xl border border-white/10 bg-white/7 p-2">
                    <Waves className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-medium">Optional backend (Server FLAC)</div>
                    <div className="mt-2 text-xs text-slate-400 leading-relaxed">
                      Implement <span className="text-slate-200">POST /api/encode/flac</span> that accepts WAV and returns FLAC.
                      Easiest implementation uses ffmpeg on the server.
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          </div>

          <div className="text-xs text-slate-500">BondTones MVP++ • Works best in Chromium browsers. If a format won’t load, try WAV.</div>
        </motion.div>
      </div>
    </div>
  );
}
