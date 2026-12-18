/**
 * Procedural Web Audio synthesizer (no external audio assets) + native Web Speech API ADAS Co-Pilot.
 * Muted by default until explicitly enabled by a user click (satisfies browser autoplay policy).
 */
class DrishtiAudioEngine {
  private ctx: AudioContext | null = null;
  private humGain: GainNode | null = null;
  private humFilter: BiquadFilterNode | null = null;
  private humSource: AudioBufferSourceNode | null = null;
  private rumbleOsc: OscillatorNode | null = null;
  private rumbleGain: GainNode | null = null;
  private enabled = false;
  private lastChimeMs = 0;
  private lastVoiceMs = 0;
  private lastAnnouncedZoneKm = -999;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private startRoadHum(ctx: AudioContext) {
    if (this.humSource) return;
    // Generate 3-second seamless brown-ish road noise buffer
    const length = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.03 * white) / 1.03;
      data[i] = last * 3.0;
    }
    // Gentle crossfade at loop seam
    const fade = Math.min(2048, length >> 3);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      data[length - fade + i] = data[length - fade + i] * (1 - t) + data[i] * t;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 110;
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    // Subtle low engine/tyre fundamental tone
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = 48;
    const rGain = ctx.createGain();
    rGain.gain.value = 0.0001;
    osc.connect(rGain);
    rGain.connect(ctx.destination);
    osc.start();

    this.humSource = src;
    this.humFilter = filter;
    this.humGain = gain;
    this.rumbleOsc = osc;
    this.rumbleGain = rGain;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (on) {
      const ctx = this.ensureContext();
      if (ctx) this.startRoadHum(ctx);
    } else if (this.ctx && this.humGain && this.rumbleGain) {
      const now = this.ctx.currentTime;
      this.humGain.gain.setTargetAtTime(0.0001, now, 0.12);
      this.rumbleGain.gain.setTargetAtTime(0.0001, now, 0.12);
    }
  }

  /** Smoothly update road hum pitch & gain from current vehicle speed (km/h). */
  updateSpeed(speedKmh: number, active: boolean) {
    if (!this.ctx || !this.humGain || !this.humFilter || !this.rumbleOsc || !this.rumbleGain) return;
    const now = this.ctx.currentTime;
    if (!this.enabled || !active || speedKmh <= 1) {
      this.humGain.gain.setTargetAtTime(0.0001, now, 0.15);
      this.rumbleGain.gain.setTargetAtTime(0.0001, now, 0.15);
      return;
    }
    const norm = Math.min(1.4, Math.max(0, speedKmh / 100));
    this.humFilter.frequency.setTargetAtTime(90 + norm * 240, now, 0.18);
    this.humGain.gain.setTargetAtTime(0.03 + norm * 0.075, now, 0.18);
    this.rumbleOsc.frequency.setTargetAtTime(38 + norm * 42, now, 0.18);
    this.rumbleGain.gain.setTargetAtTime(0.006 + norm * 0.014, now, 0.18);
  }

  /** Crisp dual-tone ADAS warning chime (rate-limited unless `urgent`). */
  playWarningChime(urgent = false) {
    if (!this.enabled) return;
    const nowMs = performance.now();
    if (!urgent && nowMs - this.lastChimeMs < 4500) return;
    this.lastChimeMs = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = urgent ? [980, 980, 740] : [880, 660];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = t + i * 0.11;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(urgent ? 0.14 : 0.09, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.1);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.11);
    });
  }

  /** Soft confirmation tick when the user stops safely in the reflex test. */
  playSafeChime() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    [523.25, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = t + i * 0.1;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.08, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.19);
    });
  }

  /** Announce low-visibility / severe hazard pockets using Web Speech API (throttled). */
  maybeSpeakAdvisory(distanceKm: number, visibilityM: number, safeSpeedKmh: number, dangerScore: number, force = false) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (!force && dangerScore < 50 && visibilityM >= 300) return;
    const now = performance.now();
    if (!force) {
      if (now - this.lastVoiceMs < 11_000) return;
      if (Math.abs(distanceKm - this.lastAnnouncedZoneKm) < 6) return;
    }
    this.lastVoiceMs = now;
    this.lastAnnouncedZoneKm = distanceKm;

    const visRounded = visibilityM < 1000 ? `${Math.round(visibilityM / 5) * 5} meters` : `${(visibilityM / 1000).toFixed(1)} kilometers`;
    const speedRounded = Math.floor(safeSpeedKmh);
    const text =
      visibilityM < 300
        ? `Approaching low visibility zone. Visibility ${visRounded}. Estimated speed ceiling ${speedRounded} kilometers per hour.`
        : `Caution. Severe highway risk zone at kilometer ${Math.round(distanceKm)}. Estimated speed ceiling ${speedRounded} kilometers per hour.`;

    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-IN";
      u.rate = 1.02;
      u.pitch = 1.0;
      u.volume = 0.85;
      window.speechSynthesis.speak(u);
    } catch {
      /* ignore speech errors */
    }
  }

  cancelSpeech() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
  }
}

export const audioEngine = new DrishtiAudioEngine();
