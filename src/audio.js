// ============================================================================
// sound: a desert night made from oscillators and noise (no sample files)
// ============================================================================
// One fixed Web Audio graph, built on the first click. Nothing is created after that: every call, chirp and gust
// is a pooled voice driven by parameter automation from a 10 Hz timer (not the frame loop).
let AC = null, SND = null, muted = false;
const beamQ = new Float32Array(4);   // a beam-out waiting for the next tick: x, y, z, pending
const scareQ = new Float64Array(2);  // a riser waiting for the next tick, and the audio time its stabs land
scareQ[1] = -1e10;
const VOL = 0.85;
function mkSound(ac) {
  const sr = ac.sampleRate;
  const N = (C, o, ...to) => { const n = new C(ac, o); for (const d of to) n.connect(d); if (n.start) n.start(); return n; };
  const G = (gain, ...to) => N(GainNode, { gain }, ...to);
  const BQ = (type, frequency, Q, ...to) => N(BiquadFilterNode, { type, frequency, Q }, ...to);
  const nbuf = (secs, f) => { const n = round(sr * secs), b = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: sr }); f(b.getChannelData(0), n); return b; };
  // a looping source that starts at a random point, so two copies of one buffer never play in step
  const src = (buffer, playbackRate, ...to) => { const s = new AudioBufferSourceNode(ac, { buffer, loop: true, playbackRate }); for (const d of to) s.connect(d); s.start(0, rnd() * buffer.duration); return s; };
  // a singer's tempo drifts a little, like a cricket's with the temperature
  const drift = (s) => { src(wob, rr(0.04, 0.09), G(0.008 * s.playbackRate.value, s.playbackRate)); return s; };
  // every placed source feeds a lowpass first, which tick darkens with distance like air does
  const AP = new Float32Array(96), airF = [];
  const pan = (p, ref, roll, ...to) => {
    const pn = N(PannerNode, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: ref, rolloffFactor: roll, positionX: p[0], positionY: p[1], positionZ: p[2] }, ...to), lp = BQ('lowpass', 20000, 0, pn);
    lp.p = pn; lp.ai = airF.length; airF.push(lp); AP[lp.ai * 3] = p[0]; AP[lp.ai * 3 + 1] = p[1]; AP[lp.ai * 3 + 2] = p[2]; return lp;
  };
  const osc = (type, frequency, ...to) => N(OscillatorNode, { type, frequency }, ...to);

  // noise loops: brown (the end cross-fades into the start) and white
  const brown = nbuf(13, (d, n) => { for (let i = 0, b = 0; i < n + 8192; i++) { b = (b + 0.02 * (rnd() * 2 - 1)) / 1.02; if (i < n) d[i] = b * 3.5; else { const k = (i - n) / 8192; d[i - n] = d[i - n] * k + b * 3.5 * (1 - k); } } });
  const white = nbuf(5, (d, n) => { for (let i = 0; i < n; i++) d[i] = rnd() * 2 - 1; });
  // wob: a smooth random wander in -1..1 that loops cleanly, used to jitter pitch
  const wob = nbuf(9, (d, n) => { const K = 72, k = new Float32Array(K); for (let j = 0; j < K; j++) k[j] = rnd() * 2 - 1; for (let i = 0; i < n; i++) { const u = i / n * K, j = floor(u), w = 0.5 - 0.5 * cos(PI * (u - j)); d[i] = k[j] * (1 - w) + k[(j + 1) % K] * w; } });
  // insects. every sound is a train of impulses (wing and file strikes) ringing through damped resonators, the way a
  // singing wing does; the loops are long so no pattern repeats, and the tails wrap so each loop has no seam
  const imp = (x, n, pos, a) => { const i = floor(pos), w = pos - i; x[(i % n + n) % n] += a * (1 - w); x[((i + 1) % n + n) % n] += a * w; };
  // each resonator is scaled to unit gain at its peak, so g is a level; lvl is the loop's peak, or its rms when byRms is set
  const ring = (d, x, n, rs, lvl, byRms) => {
    const y = new Float32Array(n); let m = 1e-9;
    for (const [f, Q, g] of rs) {
      const r = exp(-PI * f / (Q * sr)), a1 = 2 * r * cos(TAU * f / sr), a2 = r * r, gn = g * (1 - r) * sqrt(1 - 2 * r * cos(2 * TAU * f / sr) + a2); let y1 = 0, y2 = 0;
      for (let i = 0; i < 2 * n; i++) { const o = x[i % n] + a1 * y1 - a2 * y2; y2 = y1; y1 = o; if (i >= n) y[i - n] += o * gn; }
    }
    for (let i = 0; i < n; i++) m = byRms ? m + y[i] * y[i] : max(m, abs(y[i]));
    const k = lvl / (byRms ? sqrt(m / n) : m);
    for (let i = 0; i < n; i++) d[i] = y[i] * k;
  };
  // times of repeated events with random gaps, rescaled so the gap across the loop seam matches the rest
  const beats = (len, lo, hi) => { const t = [0]; while (t[t.length - 1] < len - hi) t.push(t[t.length - 1] + rr(lo, hi)); const k = len / (t[t.length - 1] + rr(lo, hi)); return t.map((v) => v * k); };
  // field cricket, as recorded: four or five pulses about 46 ms apart, a chirp every 0.4 s; each pulse starts at full
  // strength, fades a little, and drops about 8% in pitch over its last half. the harp rings near 4.5 kHz
  const field = nbuf(19, (d, n) => {
    const x = new Float32Array(n);
    for (const t of beats(19, 0.34, 0.48)) {
      const f = 4500 * rr(0.985, 1.015), sp = rr(0.044, 0.05), A = rr(0.75, 1);
      for (let p = 0, np = rnd() < 0.6 ? 4 : 5; p < np; p++) {
        const s = (t + p * sp * rr(0.97, 1.03)) * sr, L = round(rr(0.019, 0.024) * sr), a = A * rr(0.8, 1);
        for (let i = 0, ph = rnd(); i < L; i++) {
          const u = i / L, gl = u < 0.45 ? 0 : ((u - 0.45) / 0.55) ** 2, fr = f * (1 - 0.08 * gl) / sr;
          ph += fr; if (ph >= 1) { ph -= 1; imp(x, n, s + i - ph / fr, a * min(u / 0.12, 1) ** 2 * (1 - 0.55 * u) * min((1 - u) / 0.08, 1)); }
        }
      }
    }
    ring(d, x, n, [[4500, 14, 1], [9000, 10, 0.05]], 0.62);
  });
  // tree cricket: a steady trill of 42 pulses a second near 2.9 kHz; its pitch drifts and the pulses vary a little,
  // with whole cycles per loop
  const trill = nbuf(8, (d, n) => {
    const x = new Float32Array(n);
    for (let k = 0; k < 336; k++) {
      const t = k / 42 + rr(-0.0004, 0.0004), f = (2900 + 12 * sin(TAU * t / 8) + 4 * sin(TAU * 5 * t / 8)) / sr, L = round(0.0125 * sr), a = (0.85 + 0.15 * sin(TAU * 12 * t / 8)) * rr(0.94, 1);
      for (let i = 0, ph = 0; i < L; i++) { ph += f; if (ph >= 1) { ph -= 1; imp(x, n, t * sr + i - ph / f, a * sin(PI * i / L) ** 2); } }
    }
    ring(d, x, n, [[2900, 28, 1], [5800, 20, 0.12]], 0.55);
  });
  // katydid: dry phrases of two or three syllables, each a quick run of ticks that ring near 7.6 kHz
  const katy = nbuf(11, (d, n) => {
    const x = new Float32Array(n);
    for (const t of beats(11, 1.1, 1.6)) {
      for (let p = 0, np = rnd() < 0.5 ? 3 : 2, s = t; p < np; p++, s += rr(0.12, 0.16)) {
        for (let k = 0, nt = round(rr(6, 10)), tk = s; k < nt; k++, tk += rr(0.0035, 0.0055)) imp(x, n, tk * sr, sin(PI * (0.15 + 0.85 * k / nt)) * rr(0.6, 1));
      }
    }
    ring(d, x, n, [[7600, 7, 1], [5200, 5, 0.5]], 0.045, true);
  });
  // brush rustle: leaves and twigs knocking, a steady patter of ticks with a few loud ones, ringing at leaf sizes.
  // each ear gets its own loop of a different length; the gusts come from live level changes
  const rustle = (len) => nbuf(len, (d, n) => {
    const x = new Float32Array(n);
    for (let t = 0; t < n; t += -Math.log(1 - rnd()) * sr / 1400) imp(x, n, t, (rnd() * 2 - 1) * rnd() ** 3);
    ring(d, x, n, [[2300, 2.5, 1], [4300, 3, 0.7], [950, 2, 0.35]], 0.3, true);
  });
  // blowing sand: a dense fine crackle of grains hopping and striking, nearly broadband
  const salt = (len) => nbuf(len, (d, n) => {
    const x = new Float32Array(n);
    for (let t = 0; t < n; t += -Math.log(1 - rnd()) * sr / 5000) imp(x, n, t, (rnd() * 2 - 1) * rnd() ** 4);
    ring(d, x, n, [[7000, 1.2, 1], [3600, 1, 0.4]], 0.3, true);
  });
  // canyon impulse response: quick slap echoes off close walls, then a short tail
  const ir = nbuf(2.6, (d, n) => { for (let i = 0; i < n; i++) { const t = i / sr; d[i] = (rnd() * 2 - 1) * exp(-t * 2.4) * (1 - exp(-t * 60)) * 0.5; } for (const [t, a] of [[0.031, 0.9], [0.067, 0.7], [0.11, 0.5], [0.19, 0.35]]) d[round(t * sr)] += a; });

  const lim = N(DynamicsCompressorNode, { threshold: -10, knee: 10, ratio: 6, attack: 0.003, release: 0.4 }, ac.destination);
  const out = G(0, lim), wetIn = G(0.04, N(ConvolverNode, { buffer: ir }, G(0.5, out))), bus = G(1, out, wetIn);
  // mesa echoes: a few late, dark, smeared reflections off the far walls, landing a little differently in each ear
  const echoIR = new AudioBuffer({ length: round(sr * 3), numberOfChannels: 2, sampleRate: sr });
  for (let c = 0; c < 2; c++) {
    const d = echoIR.getChannelData(c);
    for (const [t0, a] of [[0.42, 0.5], [0.77, 0.32], [1.18, 0.4], [1.63, 0.2], [2.21, 0.16]]) {
      const s = round((t0 + rr(-0.03, 0.03)) * sr);
      for (let i = 0, lp = 0, L = round(0.15 * sr); i < L; i++) { const x = i / sr; lp += (rnd() * 2 - 1 - lp) * 0.18; d[s + i] += lp * a * 0.09 * exp(-x * 28) * (1 - exp(-x * 500)); }
    }
  }
  const echoIn = G(1, N(ConvolverNode, { buffer: echoIR, disableNormalization: true }, G(1, bus)));

  // wind: a low bed, a mid whoosh, brush rustle and blowing sand. each layer is two unrelated noises, one per ear, each
  // swelling and easing on its own, so the wind moves around the head; tick sets the levels from the gust
  const wLay = (bufs, rate, k, sp, mk) => {
    const g = G(0, bus), fs = [];
    for (let i = 0; i < 2; i++) {
      const s = i * 2 - 1, am = G(1, N(StereoPannerNode, { pan: s * 0.8 }, g)), f = mk(am);
      src(wob, sp * rr(0.7, 1.3), G(k, am.gain)); src(bufs[i], rate * (1 + s * rr(0.04, 0.08)), f); fs.push(f.frequency);
    }
    return { g: g.gain, fs };
  };
  const wLow = wLay([brown, brown], 1, 0.35, 0.12, (to) => BQ('lowpass', 190, 0.7, to)), wMid = wLay([brown, brown], 0.71, 0.5, 0.22, (to) => BQ('bandpass', 420, 0.7, to));
  const wRus = wLay([rustle(11), rustle(13)], 1, 0.75, 0.45, (to) => BQ('bandpass', 2600, 0.5, to)), wSalt = wLay([salt(7), salt(9)], 1, 0.6, 0.7, (to) => BQ('highpass', 3200, 0.7, to));
  // wind over rock edges: a breathy whistle and its overtone, pitched by the wind speed, flickering as the vortices lock
  // on and slip; at the arch and the slot mouth
  const moan = [[PLACE.arch[0], 20, PLACE.arch[1], 310], [slotAt(0.02)[0], 12, slotAt(0.02)[1], 190]].map(([x, y, z, f0]) => {
    const g = G(0, pan([x, y, z], 14, 1, bus)), am = G(1, g), f = N(ConstantSourceNode, { offset: f0 });
    for (const [m, q, a] of [[1, 26, 1.3], [2.07, 32, 0.45]]) { const b = BQ('bandpass', 0, q, G(a, am)); f.connect(G(m, b.frequency)); src(white, rr(0.7, 0.9), b); }
    src(wob, rr(0.08, 0.14), G(f0 * 0.05, f.offset)); src(wob, rr(1.6, 2.4), G(f0 * 0.012, f.offset)); src(wob, rr(1.2, 1.8), G(0.55, am.gain));
    return { g: g.gain, f: f.offset, f0 };
  });
  // insect chorus bed: many unseen singers at their own rates, spread across the stereo field; and six placed singers
  const chorus = G(0, bus);
  for (let i = 0; i < 6; i++) drift(src(i & 1 ? field : trill, rr(0.9, 1.15), BQ('lowpass', 5200, 0.5, G(i & 1 ? 0.5 : 0.75, N(StereoPannerNode, { pan: (i / 5 * 2 - 1) * 0.8 }, chorus)))));
  const NV = 6, cg = [], cp = [], cSpot = new Int32Array(NV).fill(-1), cHush = new Float32Array(NV), spotUsed = new Uint8Array(SPOTS.cricket.length);
  for (let i = 0; i < NV; i++) { cp[i] = pan([0, -500, 0], 2.2, 1.3, bus); cg[i] = G(0, cp[i]); drift(src([field, katy, field, trill, field, katy][i], rr(0.9, 1.1), cg[i])); }
  // pooled voices, built like a throat: two vocal-fold oscillators that beat slightly against each other, jitter in pitch and
  // shimmer in level, through the throat's resonances (fm: freq, Q, dB), a lowpass, then the envelope, air and panner.
  // o.frequency and o.detune are the shared pitch (Hz) and bend (cents) of both folds; breath is noise that follows the pitch
  // at track times its frequency, and nb is a click or chiff of noise around nbf that the caller strikes with hit()
  const harm = (...a) => ac.createPeriodicWave(new Float32Array(a.length + 1), new Float32Array([0, ...a]));
  const voice = ({ wave, f, Q = 0.5, p, ref, jit, shim, breath, track, fm = [], nbf, rough = 7 }) => {
    const pn = pan(p, ref, 1, bus), g = G(0, pn), am = G(1, g), m = N(ConstantSourceNode, { offset: 300 }), md = N(ConstantSourceNode, { offset: 0 });
    let x = BQ('lowpass', f, Q, am);
    for (let i = fm.length - 1; i >= 0; i--) x = N(BiquadFilterNode, { type: 'peaking', frequency: fm[i][0], Q: fm[i][1], gain: fm[i][2] }, x);
    for (let k = 0; k < 2; k++) {
      const o = N(OscillatorNode, { periodicWave: wave, frequency: 0, detune: k ? rough * rr(0.8, 1.2) : 0 }, G(k ? 0.15 : 0.85, x));
      m.connect(o.frequency); md.connect(o.detune);
      if (jit) { src(wob, rr(0.5, 0.9), G(jit, o.detune)); src(wob, rr(5, 8), G(jit * 0.4, o.detune)); }
    }
    if (shim) src(wob, rr(4, 6), G(shim, am.gain));
    if (breath) { const bp = BQ('bandpass', 0, 1.6, G(breath, g)); m.connect(G(track, bp.frequency)); md.connect(bp.detune); src(white, rr(0.8, 1.2), bp); }
    let nb = null; if (nbf) { nb = G(0, pn); src(white, rr(0.9, 1.1), BQ('bandpass', nbf, 0.7, nb)); }
    return { o: { frequency: m.offset, detune: md.offset }, g, pn, nb: nb && nb.gain };
  };
  // coyotes: five of them, each a near-pure tone (a recorded pack shows the octave about 10 dB down and little above it),
  // each with its own throat size, held steady with only a slight wander, a little breath, a breathy click of its own,
  // and a send to the mesa echoes
  const cwav = harm(1, 0.3, 0.05, 0.012);
  const coy = [[-270, 8, -110], [-310, 8, -50], [-225, 8, -190], [-292, 9, -150], [-248, 8, -78]].map((p) => {
    const z = rr(0.88, 1.12), v = voice({ wave: cwav, f: 3800, p, ref: 55, nbf: 2600, jit: 6, shim: 0.07, breath: 0.025, track: 2.2, fm: [[800 * z, 4, 4], [2100 * z, 3, 3], [3500 * z, 3, 2]], rough: 6 });
    v.g.connect(G(0.06, echoIn)); return v;
  });
  // great horned owls: soft, almost pure hoots (a recording shows the octave 40 dB down) with a faint breath and a hollow
  // chest resonance; the second one answers from farther off
  const owlW = harm(1, 0.012, 0.005);
  const owl = voice({ wave: owlW, f: 700, Q: 0.6, p: owlPos, ref: 5, jit: 5, shim: 0.05, breath: 0.018, track: 1.2, fm: [[300, 2.5, 3], [640, 3, 1.5]], nbf: 600, rough: 3 });
  const owl2 = voice({ wave: owlW, f: 820, Q: 0.6, p: [-190, groundH(-190, 40) + 7, 40], ref: 8, jit: 5, shim: 0.05, breath: 0.018, track: 1.18, fm: [[360, 2.5, 3], [760, 3, 1.5]], nbf: 650, rough: 3 });
  owl.g.connect(G(0.03, echoIn)); owl2.g.connect(G(0.05, echoIn));
  const pw = voice({ wave: harm(1, 0.015, 0.004), f: 4000, p: [95, 6, 130], ref: 22, jit: 5, shim: 0.04, breath: 0.008, track: 1.7, rough: 4 }); pw.g.connect(G(0.04, echoIn));
  // the windmill's dry bearing, as stick-slip: the shaft grabs and lets go hundreds of times a second, and each slip kicks
  // the steel ringing. the slip rate wanders and the grip chatters, so the squeal warbles and judders
  const squeal = nbuf(6, (d, n) => {
    const x = new Float32Array(n), K = 30, K2 = 90, kf = new Float32Array(K), ka = new Float32Array(K2);
    for (let j = 0; j < K; j++) kf[j] = rr(470, 820);
    for (let j = 0; j < K2; j++) ka[j] = rnd() < 0.15 ? rr(0.05, 0.3) : rr(0.6, 1);
    const at = (k, u) => { const L = k.length, j = floor(u), w = 0.5 - 0.5 * cos(PI * (u - j)); return k[j % L] * (1 - w) + k[(j + 1) % L] * w; };
    // pulse times, stretched so the gap across the loop seam is one ordinary period
    const ts = []; let t = 0; while (t < n) { ts.push(t); t += sr / (at(kf, t / n * K) * rr(0.985, 1.015)); }
    for (const u of ts) imp(x, n, u * n / t, at(ka, u / n * K2) * rr(0.7, 1));
    ring(d, x, n, [[700, 2, 0.4], [1150, 30, 1], [2480, 36, 0.7], [3950, 40, 0.4], [5600, 45, 0.2]], 0.6);
  });
  // water pushed out of the pump pipe under the tank's surface: a low gurgle of big bubbles, each ringing at a pitch set
  // by its size and rising as it reaches the surface
  const pour = nbuf(8, (d, n) => {
    for (let t = 0; t < n; t += -Math.log(1 - rnd()) * sr / 50) {
      const f = 150 * 2 ** (rnd() * 2), tau = 2.4 / f + 0.002, L = round(tau * 5 * sr), a = rr(0.1, 1), t0 = floor(t);
      for (let i = 0, ph = 0; i < L; i++) { const u = i / sr; ph += f * (1 + 0.1 * u / tau) / sr; d[(t0 + i) % n] += a * sin(TAU * ph) * exp(-u / tau); }
    }
    let m = 1e-9; for (let i = 0; i < n; i++) m = max(m, abs(d[i]));
    for (let i = 0; i < n; i++) d[i] *= 0.6 / m;
  });
  // the windmill: the bearing squeals once a turn; the pump rod clanks and the tower rings, each steel mode a close pair
  // that beats like struck steel; each upstroke pushes water into the tank; the sails whoosh as they pass
  const mP = pan([PLACE.mill[0], groundH(...PLACE.mill) + 9.3, PLACE.mill[1]], 12, 1, bus), mG = G(0, mP);
  const mS = src(squeal, 1, mG);
  const mK = G(0, mP); src(white, 1, BQ('bandpass', 1400, 0.8, mK)); src(brown, 1.3, BQ('lowpass', 350, 0.7, G(1.5, mK)));
  // the clank's strike is a sharp pulse into fixed resonators, so every ring starts from the strike; each mode's gain
  // makes up for the pulse's rolloff and the resonator's narrow band; a tiny floor keeps the filters from being
  // treated as silent, and a bandpass passes no dc
  const mX = G(1e-7);
  [523, 887, 1381, 2213, 2950, 3907, 4730, 5521].forEach((f, i) => {
    const f1 = f * rr(0.995, 1.005), tau = [1.2, 0.9, 0.7, 0.5, 0.4, 0.3, 0.25, 0.2][i], w = TAU * f1 * 1e-4, l = rr(0.4, 0.8);
    const g = G(0.035 / (1 + i * 0.4) * tau * sqrt(1 + w * w) / 2e-4 * 2 / (1 + l), mP);
    mX.connect(BQ('bandpass', f1, PI * f1 * tau, g)); mX.connect(BQ('bandpass', f1 + rr(0.5, 1.8), PI * f1 * tau, G(l, g)));
  });
  N(ConstantSourceNode, { offset: 1 }, mX);
  const mW = G(0, pan([PLACE.tank[0], groundH(...PLACE.tank) + 0.3, PLACE.tank[1]], 6, 1, bus)); src(pour, 1, BQ('lowpass', 1400, 0.7, BQ('highpass', 90, 0.7, mW)));
  const wS = G(0, mP), wAM = G(0.5, wS), blade = osc('sine', 1, G(0.5, wAM.gain));
  src(white, 1, BQ('bandpass', 1100, 0.7, wAM)); src(wob, 0.3, G(0.3, blade.frequency));
  // scurrying: crunching grit underfoot (a crisp layer and a duller one), the thump of each foot, brush rustle, and now and
  // then a kicked pebble: a sharp strike into three stone resonances, tuned per pebble
  const grit = nbuf(3, (d, n) => { for (let i = 0; i < n; i++) d[i] = rnd() < 0.08 ? (rnd() * 2 - 1) * rr(0.3, 1) : 0; });
  const crk = nbuf(4, (d, n) => { for (let i = 0; i < n; i++) d[i] = rnd() < 0.006 ? (rnd() * 2 - 1) * (rnd() < 0.1 ? 1 : 0.3) : 0; });
  const scur = [0, 1].map(() => {
    const p = pan([0, -500, 0], 2.5, 1, bus), f = G(0, p), r = G(0, p), th = G(0, p), thF = BQ('lowpass', 200, 0.9, th), k = G(1e-7);
    src(grit, rr(0.9, 1.1), BQ('bandpass', 2600, 0.7, f)); src(grit, rr(0.45, 0.55), BQ('lowpass', 700, 0.7, G(0.9, f))); src(crk, rr(0.9, 1.1), BQ('highpass', 3000, 0.7, r));
    src(brown, rr(0.9, 1.1), thF); N(ConstantSourceNode, { offset: 1 }, k);
    const ks = [1, 0.5, 0.3].map((g) => { const b = BQ('bandpass', 3000, 140, G(6 * g, p)); k.connect(b); return b; });
    return { p, f: f.gain, r: r.gain, th: th.gain, thF: thF.frequency, k: k.gain, ks, kq: -1 };
  });
  // the rattlesnake: each shake knocks the loose keratin segments together twice, once on each stroke, a cluster of
  // sharp ticks rung through the segments' small hollow shells over a swell of hiss, loudest at 6-9 kHz. it shakes in
  // two modes: a slower buzz, and a sudden faster one when a threat comes close. shake times are rescaled to fit the
  // loop, and the tails wrap, so neither loop has a seam
  const rattleBuf = (hz, secs) => nbuf(secs, (d, n) => {
    const ts = []; let t = 0;
    while (t < n) { ts.push(t); t += sr / (hz * (1 + 0.03 * sin(TAU * t / n * 5)) * rr(0.97, 1.03)); }
    const sc = n / t, x = new Float32Array(n), h = new Float32Array(n);
    for (let j = 0; j < ts.length; j++) {
      const s = ts[j] * sc, P = ((j + 1 < ts.length ? ts[j + 1] : t) - ts[j]) * sc, A = rr(0.6, 1);
      for (let st = 0; st < 2; st++) {
        const o = s + (st ? P * rr(0.46, 0.54) : 0), b = A * (st ? rr(0.5, 0.8) : 1), L = P * 0.5;
        for (let i = 0; i < L; i++) { const u = i / L; h[floor(o + i) % n] += (rnd() * 2 - 1) * b * min(u / 0.1, 1) * (1 - 0.8 * u); }
        for (let k = 0, m = 2 + floor(rnd() * 4); k < m; k++) imp(x, n, o + (k ? rr(0.03, 0.4) : rr(0, 0.02)) * L, b * (k ? rr(0.2, 0.6) : 1) * (rnd() < 0.5 ? 1 : -1));
      }
    }
    ring(d, x, n, [[4800, 6, 0.6], [6900, 7, 1], [8600, 8, 0.9], [11200, 9, 0.5], [14500, 10, 0.25]], 0.8);
    let m = 1e-9; for (let i = 0; i < n; i++) m = max(m, abs(h[i]));
    for (let i = 0; i < n; i++) d[i] += h[i] * 0.3 / m;
  });
  const ratP = pan([0, -500, 0], 3, 1, bus), ratG = G(0, ratP), ratI = G(0.75, ratG);
  const ratIn = BQ('highpass', 2600, 0.7, N(BiquadFilterNode, { type: 'peaking', frequency: 7500, Q: 1.1, gain: 3 }, BQ('lowpass', 13000, 0.7, ratI)));
  const ratLo = G(1, ratIn), ratHi = G(0, ratIn), ratS = [src(rattleBuf(42, 9), 1, ratLo), src(rattleBuf(72, 7), 1, ratHi)];
  src(wob, 0.7, G(0.25, ratI.gain));
  // switch clicks and the camera shutter: short noise transients for the contact, sharp strikes that ring the parts' own
  // resonances (the switch's plastic rocker and its spring, the camera body), the shutter's recocking motor and a faint room
  const cO = G(1, out, wetIn), cN = G(0, cO), cB = G(0, cO), cW = G(0, cO), cWA = G(0.5, cW);
  src(white, 1, BQ('bandpass', 3800, 1.1, cN)); src(white, 0.9, BQ('bandpass', 950, 1.8, cB));
  // the motor: brush commutation pulses with a little jitter, through the gear train's whine and the body
  const motor = nbuf(1, (d, n) => { const k = round(n * 310 / sr); for (let p = 0; p < k; p++) { const i = floor((p + rr(-0.1, 0.1) + k) * n / k) % n; for (let j = 0; j < 40; j++) d[(i + j) % n] += (rnd() * 2 - 1) * exp(-j / 10); } });
  const cMs = src(motor, 1, BQ('bandpass', 2100, 2, cWA), BQ('bandpass', 640, 3, G(0.6, cWA)));
  // a strike decays with ST, a one-pole lowpass at 1 / (2 pi ST); a mode of decay tau rings at about 2 ST / tau of it,
  // so this gain gives each mode a peak of a
  const ST = 1e-4, cS = G(1e-7), cC = G(1e-7), cK = G(1e-7); N(ConstantSourceNode, { offset: 1 }, cS, cC, cK);
  const mode = (s, f, tau, a) => { const b = BQ('bandpass', f, PI * f * tau, G(a * tau / (2 * ST) * hypot(1, 2 * PI * f * ST), cO)); s.connect(b); return b; };
  for (const [f, tau, a] of [[2200, 0.003, 0.12], [3550, 0.0025, 0.1], [5100, 0.002, 0.07], [7300, 0.0015, 0.04]]) mode(cS, f, tau, a);
  for (const [f, tau, a] of [[420, 0.008, 0.08], [1250, 0.006, 0.1], [2650, 0.004, 0.12], [4100, 0.003, 0.09], [6900, 0.002, 0.05]]) mode(cC, f, tau, a);
  const cKb = mode(cK, 4300, 0.006, 0.03);
  const strike = (p, t, a) => { p.setValueAtTime(a, t); p.setTargetAtTime(1e-7, t, ST); };
  // ---- the scare score: two bowed string sections, a sub hit and a concert hall, outside the world's 3d space ----
  // hall: a stereo impulse, early reflections then a 2.6 s tail that darkens as it decays
  const hallIR = new AudioBuffer({ length: round(sr * 3.4), numberOfChannels: 2, sampleRate: sr });
  for (let c = 0; c < 2; c++) {
    const d = hallIR.getChannelData(c), n = d.length;
    for (let i = 0, lp = 0; i < n; i++) { const t = i / sr, a = 0.2 + 0.72 * min(t / 2.5, 1); lp += (rnd() * 2 - 1 - lp) * (1 - a); d[i] = t < 0.022 ? 0 : lp * exp(-t * 2.6); }
    for (let k = 0; k < 12; k++) d[round(rr(0.022, 0.095) * sr)] += rr(-0.5, 0.5);
  }
  const sc = G(0.8, out), hallOut = G(1, out); sc.connect(G(0.5, N(ConvolverNode, { buffer: hallIR }, hallOut)));
  // bow tremolo: fast uneven strokes, 0 at full bite and down to -0.85 between strokes
  const trm = nbuf(4, (d, n) => { for (let s = 0; s < n;) { const L = round(sr / rr(12, 17)), a = rr(0.7, 1); for (let i = 0; i < L && s + i < n; i++) d[s + i] = 0.15 + 0.85 * a * sin(PI * i / L) ** 0.6 - 1; s += L; } });
  // a section: n players, each a sawtooth with its own tuning, vibrato, drift and stereo seat, through bow tremolo,
  // the wood's resonances and a lowpass that follows bow pressure; rosin noise, pulsed by the string, rides on top
  const section = (n, width, body, lv) => {
    const bright = BQ('lowpass', 6000, 0.7, sc);
    let x = bright; for (let i = body.length - 1; i >= 0; i--) x = N(BiquadFilterNode, { type: 'peaking', frequency: body[i][0], Q: body[i][1], gain: body[i][2] }, x);
    const trem = G(1, x), tremD = G(0, trem.gain), o = [], g = []; src(trm, rr(0.95, 1.05), tremD);
    for (let i = 0; i < n; i++) {
      g[i] = G(0, N(StereoPannerNode, { pan: width * (i / (n - 1) * 2 - 1) }, trem)); o[i] = osc('sawtooth', 440, g[i]); o[i].detune.value = rr(-7, 7);
      osc('sine', rr(5, 6.4), G(rr(9, 15), o[i].detune)); src(wob, rr(0.3, 0.8), G(8, o[i].detune));
    }
    const ng = G(0, x), ngA = G(0.6, ng); o[0].connect(G(0.4, ngA.gain)); src(white, rr(0.9, 1.1), BQ('highpass', 1800, 0.7, BQ('bandpass', 3500, 0.6, ngA)));
    return { o, g, ng, bright, tremD, lv };
  };
  const hi = section(8, 0.7, [[290, 2.5, 6], [460, 2, 3], [1050, 1.5, 3], [2600, 1.2, 7], [4300, 2, 3]], 0.075);
  const lo = section(6, 0.5, [[110, 2, 6], [210, 2, 5], [400, 1.5, 4], [1500, 1.2, 3]], 0.11);
  // the riser's hiss swell and the sub, which rumbles under the riser and hits under the first stab; a thump of low noise with it
  const swG = G(0, sc), swF = BQ('highpass', 400, 0.8, swG); src(white, 1, swF);
  const subG = G(0, sc), subO = osc('sine', 40, subG), thG = G(0, sc); src(brown, 1, BQ('lowpass', 160, 0.7, thG));
  const CL = [1, 1.0595, 1.4142];   // cluster: root, minor second, tritone
  // the craft: a deep hum of low noise rung through narrow hull resonances, so it beats and swells unevenly,
  // a slow throb, a level that drifts with the air, a faint turbine whine and air turbulence
  const uP = pan([0, -500, 0], 90, 1, bus), uG = G(0, uP), uDr = G(1, uG), uTh = G(0.75, uDr), uHum = BQ('lowpass', 420, 0.8, uTh), uW = G(0, uP), uR = G(0, uP), uRF = BQ('bandpass', 300, 0.9, uR);
  osc('sine', 0.55, G(0.25, uTh.gain)); uG.connect(G(0.04, echoIn)); src(brown, 0.8, uRF);
  const uOf = [46, 46.7, 92.3, 138.9, 185.1], uOa = [1, 0.8, 0.5, 0.35, 0.15], uWf = [1210, 2425];
  const uO = uOf.map((f, i) => { const b = BQ('bandpass', f, 40, G(33 * uOa[i], uHum)); src(brown, rr(0.9, 1.1), b); return b; });
  const uWo = uWf.map((f, i) => { const b = BQ('bandpass', f, 80, G(40 * (i ? 0.3 : 1), uW)); src(white, rr(0.9, 1.1), BQ('lowpass', 3000, 0.7, b)); return b; });
  src(wob, 0.15, G(0.2, uDr.gain));
  // the sonic boom: a double bang low passed by the distance, a rumble tail, and a strong send so it rolls off the mesas
  const bbP = pan([0, -500, 0], 90, 1, bus), bbL = BQ('lowpass', 240, 0.7, bbP), bbN = G(0, bbL), bbR = G(0, bbP);
  N(ConstantSourceNode, { offset: 1 }, bbN); src(brown, 1, BQ('lowpass', 110, 0.7, bbR));
  bbL.connect(G(0.3, echoIn)); bbR.connect(G(0.2, echoIn));
  // the beam-out: a glassy ring of noise through very narrow inharmonic resonances, like a rubbed glass, that flickers and
  // climbs; the crackle of tiny sparks; an airy rising rush; and air slamming into the space it leaves, a low burst and a crack
  const spark = nbuf(4, (d, n) => { for (let i = 0; i < n; i++) if (rnd() < 0.006) { const a = (rnd() < 0.5 ? -1 : 1) * rnd() ** 2; for (let j = 0; j < 12; j++) d[(i + j) % n] += a * exp(-j / 3); } });
  const bmP = pan([0, -500, 0], 4, 1, bus), bmG = G(0, bmP), bmN = G(0, bmP), bmNF = BQ('bandpass', 1000, 1.4, bmN), bmK = G(0, bmP), bmX = G(0, bmP), bmC = G(0, bmP);
  src(white, 1, bmNF); src(brown, 1, BQ('lowpass', 260, 0.7, G(3, bmK))); src(white, 1, BQ('bandpass', 1800, 0.8, bmX)); src(spark, 1, BQ('highpass', 2500, 0.7, bmC));
  bmG.connect(G(0.08, echoIn)); bmK.connect(G(0.1, echoIn)); bmX.connect(G(0.08, echoIn));
  const bmO = [], bmF = [];
  for (let i = 0; i < 10; i++) {
    const pg = G(0.5, bmG), f = 520 * [1, 2.32, 4.25, 6.63, 9.38][i >> 1] * (i & 1 ? 1.004 : 1);
    src(wob, rr(4, 9), G(0.5, pg.gain));
    // white noise through a bandpass of this Q keeps about 0.577 * sqrt(pi f / 2Q / nyquist) of its level; made up to a sine of this gain
    bmO[i] = BQ('bandpass', f, 300, G(0.3 / (1 + i / 2) * 0.707 / (0.577 * sqrt(PI * f / 600 / (sr / 2))), pg)); bmF[i] = f;
    src(white, rr(0.9, 1.1), bmO[i]);
  }
  let iScur = 0;

  const L = ac.listener, hasL = !!L.positionX;
  // air absorption: highs fade with distance from the listener
  const airCut = (k) => max(900, 20000 * exp(-hypot(AP[k * 3] - F[CX], AP[k * 3 + 1] - F[CY], AP[k * 3 + 2] - F[CZ]) / 160));
  const place = (lp, x, y, z, t) => {
    const pn = lp.p, k = lp.ai; pn.positionX.setValueAtTime(x, t); pn.positionY.setValueAtTime(y, t); pn.positionZ.setValueAtTime(z, t);
    AP[k * 3] = x; AP[k * 3 + 1] = y; AP[k * 3 + 2] = z; lp.frequency.cancelScheduledValues(t); lp.frequency.setValueAtTime(airCut(k), t);
  };
  // a struck transient: up in a millisecond, then an exponential decay with time constant tau
  const hit = (p, t, a, tau) => { p.setValueAtTime(0, t); p.linearRampToValueAtTime(a, t + 0.001); p.setTargetAtTime(0, t + 0.001, tau); };
  // a howl: a quick scoop up into a steady note that drifts a little flat, then falls away at the end. returns its end
  const howl = (v, t, f, dur, vol) => {
    const p = v.o.frequency, g = v.g.gain, sc = rr(0.04, 0.09);
    p.cancelScheduledValues(t); g.cancelScheduledValues(t); v.o.detune.cancelScheduledValues(t); v.o.detune.setValueAtTime(0, t);
    p.setValueAtTime(f * rr(0.72, 0.8), t); p.exponentialRampToValueAtTime(f, t + sc); p.exponentialRampToValueAtTime(f * rr(0.95, 0.98), t + dur - 0.12); p.exponentialRampToValueAtTime(f * 0.8, t + dur);
    g.setValueAtTime(0, t); g.linearRampToValueAtTime(vol, t + sc); g.linearRampToValueAtTime(vol * rr(0.75, 0.95), t + dur * 0.6); g.linearRampToValueAtTime(vol * 0.7, t + dur - 0.12); g.linearRampToValueAtTime(0, t + dur);
    return t + dur;
  };
  // the arch of a yip in cents below its peak: a rounded top with steep sides, ending a little higher than it started
  const arch = new Float32Array(64);
  for (let i = 0; i < 64; i++) { const x = i / 63; arch[i] = -(x < 0.5 ? 670 : 520) * (1 - sin(PI * x)); }
  // yips: rounded arches, up about a fifth to the peak and back down in under a fifth of a second, loudest across the top,
  // about four a second, most starting with a breathy click. returns the end
  const yips = (v, t, n, f, vol) => {
    const p = v.o.frequency, g = v.g.gain, dt = v.o.detune; p.cancelScheduledValues(t); g.cancelScheduledValues(t); dt.cancelScheduledValues(t);
    for (let i = 0; i < n; i++) {
      const d = rr(0.15, 0.19), a = vol * rr(0.65, 1);
      p.setValueAtTime(f * rr(0.93, 1.07), t); dt.setValueCurveAtTime(arch, t, d);
      g.setValueAtTime(0, t); g.linearRampToValueAtTime(a, t + d * 0.3); g.linearRampToValueAtTime(a * 0.9, t + d * 0.7); g.linearRampToValueAtTime(0, t + d);
      if (rnd() < 0.7) hit(v.nb, t + 0.01, 0.2 * a, 0.01);
      t += rr(0.24, 0.3);
    }
    return t;
  };
  // a breaking warble: a high note chopped into short uneven dashes that wander in pitch. returns the end
  const stutter = (v, t, n, f, vol) => {
    const p = v.o.frequency, g = v.g.gain; p.cancelScheduledValues(t); g.cancelScheduledValues(t); v.o.detune.cancelScheduledValues(t); v.o.detune.setValueAtTime(0, t);
    for (let i = 0; i < n; i++) {
      const d = rr(0.04, 0.07), k = f * rr(0.9, 1.1), a = vol * rr(0.5, 1);
      p.setValueAtTime(k, t); p.exponentialRampToValueAtTime(k * rr(0.95, 1.05), t + d);
      g.setValueAtTime(0, t); g.linearRampToValueAtTime(a, t + 0.008); g.setValueAtTime(a, t + d - 0.01); g.linearRampToValueAtTime(0, t + d);
      t += d + rr(0.015, 0.035);
    }
    return t;
  };
  // a short hoot: arches up about 6% and falls back below where it began
  const hootArc = (p, g, t, f, d, a) => {
    p.setValueAtTime(f * rr(0.92, 0.97), t); p.exponentialRampToValueAtTime(f * rr(1.04, 1.07), t + d * 0.4); p.exponentialRampToValueAtTime(f * rr(0.9, 0.95), t + d);
    g.setValueAtTime(0, t); g.linearRampToValueAtTime(a, t + d * 0.35); g.linearRampToValueAtTime(a * 0.75, t + d * 0.8); g.linearRampToValueAtTime(0, t + d);
    return t + d;
  };
  // a long hoot: slides up into the note, holds it, swells early, then sags in pitch and level
  const hootLong = (p, g, t, f, d, a) => {
    p.setValueAtTime(f * 0.92, t); p.exponentialRampToValueAtTime(f, t + 0.06); p.exponentialRampToValueAtTime(f * 0.985, t + d - 0.07); p.exponentialRampToValueAtTime(f * 0.92, t + d);
    g.setValueAtTime(0, t); g.linearRampToValueAtTime(a * 0.8, t + 0.04); g.linearRampToValueAtTime(a, t + d * 0.4); g.linearRampToValueAtTime(a * 0.35, t + d - 0.03); g.linearRampToValueAtTime(0, t + d);
    return t + d;
  };
  // the owl's phrase as recorded: hoo, hoo-hoo-o-o (a quavering note, about 11 wobbles a second), hooo, hooo. returns its end
  const owlCall = (v, t, f, vol) => {
    const p = v.o.frequency, g = v.g.gain; p.cancelScheduledValues(t); g.cancelScheduledValues(t); v.nb.cancelScheduledValues(t);
    hit(v.nb, t, 0.1 * vol, 0.02);
    t = hootArc(p, g, t, f, 0.12 * rr(0.9, 1.1), 0.85 * vol) + rr(0.22, 0.3);
    hit(v.nb, t, 0.08 * vol, 0.02);
    t = hootArc(p, g, t, f, 0.09 * rr(0.9, 1.1), 0.9 * vol) + rr(0.03, 0.05);
    const nq = 3 + (rnd() < 0.5 ? 1 : 0), q = rr(0.085, 0.095), a = 0.9 * vol;
    g.setValueAtTime(0, t); p.setValueAtTime(f * 0.96, t);
    for (let k = 0; k < nq; k++) {
      const u = t + k * q, ak = a * (1 - 0.45 * k / nq);
      p.exponentialRampToValueAtTime(f * rr(1.03, 1.05), u + q * 0.5); p.exponentialRampToValueAtTime(f * rr(0.98, 1), u + q);
      g.linearRampToValueAtTime(ak, u + q * 0.45); g.linearRampToValueAtTime(ak * 0.25, u + q);
    }
    t += nq * q; g.linearRampToValueAtTime(0, t + 0.03); p.exponentialRampToValueAtTime(f * 0.88, t + 0.03);
    t += rr(0.55, 0.7); hit(v.nb, t, 0.1 * vol, 0.02);
    t = hootLong(p, g, t, f, 0.4 * rr(0.9, 1.1), vol); t += rr(0.32, 0.42); hit(v.nb, t, 0.08 * vol, 0.02);
    return hootLong(p, g, t, f, 0.25 * rr(0.9, 1.1), 0.85 * vol);
  };
  // each half turn of the windmill: on one the bearing squeals, on the other the pump rod usually clanks, the steel
  // rings, and the upstroke lifts water, which reaches the tank a moment after
  const creak = (t, k, odd, halfT) => {
    if (!odd) {
      const r = mS.playbackRate, g = mG.gain, d = rr(0.3, 0.7), r0 = rr(0.96, 1.04), a = 0.45 * k;
      r.cancelScheduledValues(t); r.setValueAtTime(r0, t); r.exponentialRampToValueAtTime(r0 * rr(1.02, 1.06), t + d * 0.6); r.exponentialRampToValueAtTime(r0 * rr(0.98, 1.02), t + d);
      g.cancelScheduledValues(t); g.setValueAtTime(0, t); g.linearRampToValueAtTime(a, t + 0.05); g.linearRampToValueAtTime(a * rr(0.5, 1), t + d * 0.7); g.linearRampToValueAtTime(0, t + d);
      return;
    }
    // the water ends well before the next stroke, a full turn of at least 2.2 s later
    const w = mW.gain, u = t + 0.15, e = u + min(1.5, halfT * rr(0.6, 0.8));
    if (rnd() < 0.8) { hit(mK.gain, t, 0.7 * k, 0.02); mX.gain.setValueAtTime(k, t + 0.002); mX.gain.setTargetAtTime(1e-7, t + 0.002, 1e-4); }
    w.cancelScheduledValues(u); w.setValueAtTime(0, u); w.linearRampToValueAtTime(0.6 * k, u + 0.12); w.linearRampToValueAtTime(0.45 * k, e - 0.1); w.linearRampToValueAtTime(0, e);
  };
  let tOwl = 5, tCoy = 13, tPw = 22, millHalf = -1, millT = -9, tRat = 0, ratOn = 0, ratU = 0, ratR = 1, ratFast = 0, ratK = -1, canyon = 0, veg = 0, last = -1;
  out.gain.setTargetAtTime(muted ? 0 : VOL, 0, 0.8);

  return {
    out,
    // a critter bolts and runs off a few metres, speeding up as it goes: a big one gallops, four feet a stride with the
    // hind pair and the fore pair close together, and a small one hops, two feet a stride; brush rustles around the big ones
    scurry(x, y, z, big, t) {
      const v = scur[iScur ^= 1], a = rnd() * TAU, run = big ? 3 : 1.8, n = big ? 5 : 6, A = big ? 0.5 : 0.32, T = big ? 0.6 : 0.15, pn = v.p.p;
      const feet = big ? 4 : 2, stride = big ? rr(0.17, 0.22) : rr(0.09, 0.12), tau = big ? 0.03 : 0.015;
      place(v.p, x, y + 0.1, z, t); v.f.cancelScheduledValues(t); v.th.cancelScheduledValues(t); v.k.cancelScheduledValues(t); v.r.cancelScheduledValues(t);
      v.k.setValueAtTime(1e-7, t);
      for (let j = 0; j < 3; j++) { v.ks[j].frequency.cancelScheduledValues(t); v.ks[j].Q.cancelScheduledValues(t); } v.thF.setValueAtTime(big ? 170 : 380, t);
      let tt = t;
      for (let i = 0; i < n; i++) {
        const fade = 1 - i / n * 0.6; let u = tt;
        for (let k = 0; k < feet; k++) {
          const w = fade * rr(0.6, 1) * (k < 2 ? 1 : 0.75);
          hit(v.f, u, A * w, rr(0.006, 0.012));
          // the thump rises from wherever the last one left off, so a quick foot never snaps it to zero
          v.th.setTargetAtTime(T * w, u, 0.002); v.th.setTargetAtTime(0, u + 0.006, tau);
          // a new pebble only once the last one's ring has died, so a retune never bends it
          if (rnd() < 0.2 && u - v.kq > 0.05) {
            const fp = rr(2500, 5500), q = u + 0.004;
            for (let j = 0; j < 3; j++) { const fr = fp * (j ? (j > 1 ? 2.63 : 1.71) * rr(0.97, 1.03) : 1); v.ks[j].frequency.setValueAtTime(fr, q - 0.002); v.ks[j].Q.setValueAtTime(PI * fr * 0.012, q - 0.002); }
            v.k.setValueAtTime(fade, q); v.k.setTargetAtTime(1e-7, q, 1e-4); v.kq = u;
          }
          u += k === 1 ? rr(0.04, 0.07) : rr(0.015, 0.03);
        }
        tt += stride * (1 - 0.2 * i / n);
      }
      pn.positionX.linearRampToValueAtTime(x + sin(a) * run, tt); pn.positionZ.linearRampToValueAtTime(z + cos(a) * run, tt);
      if (big) { v.r.setValueAtTime(0, t); v.r.linearRampToValueAtTime(0.25, t + 0.05); v.r.setValueAtTime(0.25, tt - 0.1); v.r.linearRampToValueAtTime(0, tt + 0.15); }
    },
    // the build before the visitor: both sections slide up in a trembling cluster over a swelling hiss and rumble, cut dead at c;
    // the hall tail and the world drop out, and the stabs land at t + RISE. returns that time
    riser(t) {
      const c = t + 3.5, T = t + RISE;
      for (let s = 0; s < 2; s++) {
        const S = s ? lo : hi;
        for (let i = 0; i < S.o.length; i++) {
          const f = S.o[i].frequency, g = S.g[i].gain, b = (s ? 98 : 392) * CL[i % 3];
          f.cancelScheduledValues(t); f.setValueAtTime(b, t); f.exponentialRampToValueAtTime(b * (s ? 3 : 2.5), c);
          g.cancelScheduledValues(t); g.setValueAtTime(0.0001, t); g.exponentialRampToValueAtTime(S.lv * 0.8, c - 0.01); g.linearRampToValueAtTime(0, c + 0.006);
        }
        const d = S.tremD.gain, br = S.bright.frequency, n = S.ng.gain;
        d.cancelScheduledValues(t); d.setValueAtTime(0.85, t); d.setValueAtTime(0, c + 0.05);
        br.cancelScheduledValues(t); br.setValueAtTime(900, t); br.exponentialRampToValueAtTime(s ? 4000 : 11000, c);
        n.cancelScheduledValues(t); n.setValueAtTime(0.0001, t); n.exponentialRampToValueAtTime(0.15, c - 0.01); n.linearRampToValueAtTime(0, c + 0.006);
      }
      const w = swG.gain, wf = swF.frequency, sg = subG.gain, sf = subO.frequency, h = hallOut.gain, B = bus.gain;
      w.cancelScheduledValues(t); w.setValueAtTime(0.0001, t); w.exponentialRampToValueAtTime(0.22, c - 0.01); w.linearRampToValueAtTime(0, c + 0.006);
      wf.cancelScheduledValues(t); wf.setValueAtTime(300, t); wf.exponentialRampToValueAtTime(7000, c);
      sg.cancelScheduledValues(t); sg.setValueAtTime(0.0001, t); sg.exponentialRampToValueAtTime(0.45, c - 0.01); sg.linearRampToValueAtTime(0, c + 0.008);
      sf.cancelScheduledValues(t); sf.setValueAtTime(28, t); sf.exponentialRampToValueAtTime(52, c);
      h.cancelScheduledValues(t); h.setValueAtTime(1, c); h.linearRampToValueAtTime(0, c + 0.05); h.setValueAtTime(0, T - 0.02); h.linearRampToValueAtTime(1, T);
      B.cancelScheduledValues(t); B.setValueAtTime(1, t); B.linearRampToValueAtTime(0.45, c); B.linearRampToValueAtTime(0.02, c + 0.04); B.setValueAtTime(0.02, T + 0.4); B.linearRampToValueAtTime(1, T + 5);
      this.stab(T, 3); return T;
    },
    // n shrieking stabs of a dissonant pair from the high strings, with the low strings, a sub hit and a thump under the first.
    // one stab (the tall one) is held longer and trembles as it dies
    stab(T, n) {
      const len = n > 1 ? 0.26 : 0.9;
      for (let i = 0; i < hi.o.length; i++) {
        const f = hi.o[i].frequency, g = hi.g[i].gain, fn = 1245 * (i & 1 ? 1.0595 : 1), off = rr(0, 0.018);
        f.cancelScheduledValues(T); g.cancelScheduledValues(T);
        for (let k = 0; k < n; k++) {
          const ts = T + k * 0.43 + off, a = hi.lv * rr(0.85, 1);
          f.setValueAtTime(fn * 0.98, ts); f.exponentialRampToValueAtTime(fn, ts + 0.04); f.setValueAtTime(fn, ts + len); f.exponentialRampToValueAtTime(fn * 0.9, ts + len + 0.1);
          g.setValueAtTime(0, ts); g.linearRampToValueAtTime(a, ts + 0.008); g.linearRampToValueAtTime(a * 0.6, ts + 0.09); g.linearRampToValueAtTime(a * 0.5, ts + len); g.linearRampToValueAtTime(0, ts + len + 0.1);
        }
      }
      const ng = hi.ng.gain, br = hi.bright.frequency, d = hi.tremD.gain;
      ng.cancelScheduledValues(T); br.cancelScheduledValues(T); d.cancelScheduledValues(T); d.setValueAtTime(0, T);
      if (n < 2) { d.setValueAtTime(0, T + 0.25); d.linearRampToValueAtTime(0.6, T + 0.5); }
      for (let k = 0; k < n; k++) {
        const ts = T + k * 0.43;
        ng.setValueAtTime(0, ts); ng.linearRampToValueAtTime(0.55, ts + 0.005); ng.linearRampToValueAtTime(0.15, ts + 0.06); ng.linearRampToValueAtTime(0.08, ts + len); ng.linearRampToValueAtTime(0, ts + len + 0.1);
        br.setValueAtTime(13000, ts); br.exponentialRampToValueAtTime(7000, ts + len);
      }
      const e = n > 1 ? 1.8 : 2.4;
      for (let i = 0; i < lo.o.length; i++) {
        const f = lo.o[i].frequency, g = lo.g[i].gain, fn = 73.4 * (i % 3 == 2 ? 0.7071 : CL[i % 3]), ts = T + rr(0, 0.015);
        f.cancelScheduledValues(T); f.setValueAtTime(fn * 0.97, ts); f.exponentialRampToValueAtTime(fn, ts + 0.05);
        g.cancelScheduledValues(T); g.setValueAtTime(0, ts); g.linearRampToValueAtTime(lo.lv, ts + 0.012); g.linearRampToValueAtTime(lo.lv * 0.4, ts + 0.3); g.linearRampToValueAtTime(lo.lv * 0.25, ts + 1); g.linearRampToValueAtTime(0, T + e);
      }
      const ln = lo.ng.gain, lb = lo.bright.frequency, ld = lo.tremD.gain, sg = subG.gain, sf = subO.frequency, th = thG.gain;
      ld.cancelScheduledValues(T); ld.setValueAtTime(0, T);
      ln.cancelScheduledValues(T); ln.setValueAtTime(0, T); ln.linearRampToValueAtTime(0.4, T + 0.006); ln.linearRampToValueAtTime(0, T + 0.25);
      lb.cancelScheduledValues(T); lb.setValueAtTime(5000, T); lb.exponentialRampToValueAtTime(700, T + 1.5);
      sf.cancelScheduledValues(T); sf.setValueAtTime(90, T); sf.exponentialRampToValueAtTime(34, T + 0.6);
      sg.cancelScheduledValues(T); sg.setValueAtTime(0, T); sg.linearRampToValueAtTime(0.6, T + 0.006); sg.linearRampToValueAtTime(0.2, T + 0.4); sg.linearRampToValueAtTime(0, T + 1.4);
      th.cancelScheduledValues(T); th.setValueAtTime(0, T); th.linearRampToValueAtTime(0.6, T + 0.004); th.linearRampToValueAtTime(0, T + 0.25);
    },
    sting(t, k) { this.stab(t, k ? 1 : 3); },
    // the craft hums for nine seconds, then spools up and tears away: the whine climbs, air rushes, and the hum drops as it recedes
    ufo(t, x, y, z) {
      place(uP, x, y, z, t);
      const g = uG.gain, w = uW.gain, r = uR.gain, rf = uRF.frequency, T = t + 9, E = T + 1.5, pn = uP.p;
      g.cancelScheduledValues(t); g.setValueAtTime(0, t); g.linearRampToValueAtTime(0.35, t + 2.5); g.setValueAtTime(0.35, T); g.linearRampToValueAtTime(0.5, T + 0.3); g.linearRampToValueAtTime(0, E + 0.5);
      w.cancelScheduledValues(t); w.setValueAtTime(0, t); w.linearRampToValueAtTime(0.05, t + 3); w.setValueAtTime(0.05, T); w.linearRampToValueAtTime(0.12, T + 0.4); w.linearRampToValueAtTime(0, E);
      r.cancelScheduledValues(t); r.setValueAtTime(0, t); r.linearRampToValueAtTime(0.03, t + 2); r.setValueAtTime(0.03, T); r.linearRampToValueAtTime(0.5, T + 0.35); r.linearRampToValueAtTime(0, E + 0.3);
      rf.cancelScheduledValues(t); rf.setValueAtTime(300, t); rf.setValueAtTime(300, T); rf.exponentialRampToValueAtTime(1800, T + 0.3); rf.exponentialRampToValueAtTime(250, E);
      // the hum drops a tritone as it recedes, and the whine climbs as it spools up
      for (let i = 0; i < uO.length; i++) { const f = uO[i].frequency, b = uOf[i]; f.cancelScheduledValues(t); f.setValueAtTime(b, t); f.setValueAtTime(b, T + 0.3); f.exponentialRampToValueAtTime(b * 0.707, E); }
      for (let i = 0; i < uWo.length; i++) { const f = uWo[i].frequency, b = uWf[i]; f.cancelScheduledValues(t); f.setValueAtTime(b, t); f.setValueAtTime(b, T); f.exponentialRampToValueAtTime(b * 1.9, T + 0.6); f.exponentialRampToValueAtTime(b * 1.25, E); }
      // the boom leaves the path half a second into the dash and reaches you at the speed of sound
      const bx = x + 105, by = y + 40, bz = z - 75, tb = T + 0.5 + hypot(bx - F[CX], by - F[CY], bz - F[CZ]) / 343, n = bbN.gain, q = bbR.gain;
      place(bbP, bx, by, bz, t); n.cancelScheduledValues(t); q.cancelScheduledValues(t);
      n.setValueAtTime(0, t); n.setValueAtTime(0.5, tb); n.linearRampToValueAtTime(-0.5, tb + 0.11); n.setValueAtTime(0, tb + 0.11);
      n.setValueAtTime(0.35, tb + 0.19); n.linearRampToValueAtTime(-0.35, tb + 0.3); n.setValueAtTime(0, tb + 0.3);
      q.setValueAtTime(0, t); q.setValueAtTime(0, tb); q.linearRampToValueAtTime(0.5, tb + 0.08); q.setTargetAtTime(0, tb + 0.3, 0.7);
      pn.positionX.setValueAtTime(x, T); pn.positionY.setValueAtTime(y, T); pn.positionZ.setValueAtTime(z, T);
      // the flight path speeds up with the square of time, as the visuals do
      for (let k = 1; k <= 3; k++) { const s = k * k * 0.25, tk = T + k * 0.5; pn.positionX.linearRampToValueAtTime(x + 420 * s, tk); pn.positionY.linearRampToValueAtTime(y + 160 * s, tk); pn.positionZ.linearRampToValueAtTime(z - 300 * s, tk); }
    },
    // the beam-out: the partials climb and flicker, the rush rises through the spectrum, and air claps in as the body goes
    beam(t, x, y, z) {
      place(bmP, x, y, z, t);
      for (let i = 0; i < bmO.length; i++) { const f = bmO[i].frequency; f.cancelScheduledValues(t); f.setValueAtTime(bmF[i] * 0.841, t); f.exponentialRampToValueAtTime(bmF[i] * 1.498, t + 1.9); }
      const g = bmG.gain, h = bmN.gain, hf = bmNF.frequency, k = bmK.gain, c = bmC.gain, tc = t + 1.75;
      g.cancelScheduledValues(t); g.setValueAtTime(0, t); g.linearRampToValueAtTime(0.16, t + 0.4); g.setValueAtTime(0.16, t + 1.3); g.linearRampToValueAtTime(0, tc + 0.05);
      h.cancelScheduledValues(t); h.setValueAtTime(0, t); h.linearRampToValueAtTime(0.12, t + 0.5); h.linearRampToValueAtTime(0.18, tc - 0.1); h.linearRampToValueAtTime(0, tc + 0.02);
      hf.cancelScheduledValues(t); hf.setValueAtTime(600, t); hf.exponentialRampToValueAtTime(9000, tc);
      c.cancelScheduledValues(t); c.setValueAtTime(0, t); c.linearRampToValueAtTime(0.5, t + 0.36); c.setValueAtTime(0.5, t + 1.26); c.linearRampToValueAtTime(0, tc);
      k.cancelScheduledValues(t); hit(k, tc, 0.6, 0.08); bmX.gain.cancelScheduledValues(t); hit(bmX.gain, tc, 0.3, 0.012);
    },
    // n = 1: a tactile switch: the rocker presses, then latches with a ping of its spring.
    // n = 2: a mirrorless shutter: the curtain snaps shut and bounces, the first curtain opens, the motor spins up and recocks
    click(t, n) {
      // the contact noises are shared; the resonances and the motor are cancelled only by the branch that plays them,
      // so a switch pressed during the shutter leaves the motor's run alone
      const N_ = cN.gain, B = cB.gain, W = cW.gain, S = cS.gain, C = cC.gain, K = cK.gain;
      N_.cancelScheduledValues(t); B.cancelScheduledValues(t);
      if (n < 2) {
        S.cancelScheduledValues(t); K.cancelScheduledValues(t);
        const f = rr(4000, 4600); cKb.frequency.setValueAtTime(f, t - 0.002); cKb.Q.setValueAtTime(PI * f * 0.006, t - 0.002);
        hit(N_, t, 0.2, 0.0025); hit(B, t, 0.1, 0.005); strike(S, t, rr(0.8, 1));
        hit(N_, t + 0.009, 0.14, 0.002); strike(S, t + 0.009, rr(0.6, 0.8)); strike(K, t + 0.0095, 1);
      } else {
        W.cancelScheduledValues(t); C.cancelScheduledValues(t);
        hit(B, t, 0.25, 0.01); hit(N_, t + 0.001, 0.25, 0.003); strike(C, t + 0.001, 1); strike(C, t + 0.013, 0.35); hit(N_, t + 0.013, 0.12, 0.002);
        hit(B, t + 0.055, 0.18, 0.008); hit(N_, t + 0.056, 0.2, 0.003); strike(C, t + 0.056, 0.8);
        const r = cMs.playbackRate; r.cancelScheduledValues(t); r.setValueAtTime(0.6, t + 0.075); r.linearRampToValueAtTime(1, t + 0.11);
        W.setValueAtTime(0, t + 0.075); W.linearRampToValueAtTime(0.07, t + 0.09); W.setValueAtTime(0.07, t + 0.16); W.linearRampToValueAtTime(0, t + 0.19);
        strike(C, t + 0.19, 0.3);
      }
    },
    // a coyote pack: the lead yips and then holds a note; the rest come in over each other with held notes at their own pitches,
    // runs of yips and breaking warbles, and the lead ends on more yips. returns the end
    pack(t) {
      const n = 3 + floor(rnd() * 3), lead = floor(rnd() * n);
      let end = yips(coy[lead], t, 3 + floor(rnd() * 4), rr(880, 980), 0.6);
      end = howl(coy[lead], end + rr(0.05, 0.2), rr(680, 760), rr(1.4, 2), 0.5);
      end = max(end, yips(coy[lead], end + rr(0.2, 0.5), 4 + floor(rnd() * 5), rr(880, 980), 0.45));
      for (let k = 0; k < n; k++) {
        if (k == lead) continue;
        let a = t + rr(0.3, 1.8);
        for (let r = 0, m = 2 + floor(rnd() * 3); r < m; r++) {
          const c = rnd();
          a = (c < 0.45 ? yips(coy[k], a, 4 + floor(rnd() * 6), rr(850, 1000), 0.42) : c < 0.8 ? howl(coy[k], a, rr(580, 1080), rr(0.9, 1.8), 0.4) : stutter(coy[k], a, 6 + floor(rnd() * 8), rr(950, 1350), 0.3)) + rr(0.05, 0.35);
        }
        end = max(end, a);
      }
      return end;
    },
    // the owl calls, and its mate, higher, usually answers. returns the end
    owls(t) { const e = owlCall(owl, t, 312 * rr(0.97, 1.03), 1); return rnd() < 0.75 ? owlCall(owl2, e + rr(0.6, 2), 372 * rr(0.97, 1.03), 0.9) : e; },
    // common poorwill, as recorded: one unbroken whistle, poor- gliding down and fading, then a quick upslur into -will,
    // and on most calls a quiet low -ip hooking up. about one call every 1.5 s. returns the end
    poorwill(t) {
      const p = pw.o.frequency, g = pw.g.gain; let tt = t;
      for (let i = 0, n = 6 + floor(rnd() * 7); i < n; i++) {
        const s = rr(0.98, 1.02), a = 0.5 * rr(0.85, 1), w = rr(0.95, 1.05);
        p.cancelScheduledValues(tt); g.cancelScheduledValues(tt);
        p.setValueAtTime(1400 * s, tt); p.linearRampToValueAtTime(1465 * s, tt + 0.06); p.setValueAtTime(1465 * s, tt + 0.11 * w); p.exponentialRampToValueAtTime(1280 * s, tt + 0.27 * w);
        p.exponentialRampToValueAtTime(1680 * s * rr(0.98, 1.02), tt + 0.31 * w); p.exponentialRampToValueAtTime(1560 * s, tt + 0.34 * w); p.linearRampToValueAtTime(1540 * s, tt + 0.39 * w);
        g.setValueAtTime(0, tt); g.linearRampToValueAtTime(a, tt + 0.012); g.linearRampToValueAtTime(a * 0.95, tt + 0.11 * w); g.linearRampToValueAtTime(a * 0.1, tt + 0.27 * w);
        g.linearRampToValueAtTime(a * 1.1, tt + 0.3 * w); g.linearRampToValueAtTime(a * 0.8, tt + 0.37 * w); g.linearRampToValueAtTime(0, tt + 0.39 * w);
        if (rnd() < 0.85) { const u = tt + 0.45 * w; p.setValueAtTime(800 * s, u); p.exponentialRampToValueAtTime(1330 * s, u + 0.035); g.setValueAtTime(0, u); g.linearRampToValueAtTime(a * 0.12, u + 0.015); g.linearRampToValueAtTime(0, u + 0.05); }
        tt += rnd() < 0.7 ? rr(1.35, 1.65) : rr(0.95, 1.2);
      }
      return tt;
    },
    // stops the timed calls, for the effects render
    hold() { tOwl = tCoy = tPw = 1e9; },
    // called ten times a second with the audio clock; reads the camera from F
    tick(now) {
      const t = now + 0.08, dt = last < 0 ? 0.1 : now - last; last = now; if (dt <= 0) return;
      if (beamQ[3]) { beamQ[3] = 0; this.beam(t, beamQ[0], beamQ[1], beamQ[2]); }
      if (scareQ[0]) { scareQ[0] = 0; scareQ[1] = this.riser(t); }
      const cx = F[CX], cy = F[CY], cz = F[CZ], cp_ = cos(F[PIT]), fx = -sin(F[YAW]) * cp_, fy = sin(F[PIT]), fz = -cos(F[YAW]) * cp_;
      if (hasL) {
        L.positionX.setTargetAtTime(cx, t, 0.04); L.positionY.setTargetAtTime(cy, t, 0.04); L.positionZ.setTargetAtTime(cz, t, 0.04);
        L.forwardX.setTargetAtTime(fx, t, 0.04); L.forwardY.setTargetAtTime(fy, t, 0.04); L.forwardZ.setTargetAtTime(fz, t, 0.04);
      } else { L.setPosition(cx, cy, cz); L.setOrientation(fx, fy, fz, 0, 1, 0); }
      for (let k = 0; k < airF.length; k++) airF[k].frequency.setTargetAtTime(airCut(k), t, 0.15);
      const gust = F[GUST], gh = groundH(cx, cz), inSlot = maskAt(cx, cz, 3) > 0.3 && cy < gh + 14 ? 1 : 0;
      canyon += (inSlot - canyon) * min(1, dt * 0.6); veg += (maskAt(cx, cz, 2) - veg) * min(1, dt * 0.7);
      const open = 1 - 0.7 * canyon, high = clamp((cy - gh) / 60, 0, 1);
      // sand only starts to move above a threshold wind; the brush is below you, so it fades with height
      const sand = clamp((gust - 0.45) / 0.55, 0, 1), low = open * (1 - high);
      wLow.g.setTargetAtTime((0.07 + 0.3 * gust) * open + 0.1 * high, t, 0.4);
      wMid.g.setTargetAtTime((0.015 + 0.2 * gust * gust) * open + 0.05 * high, t, 0.4);
      wMid.fs[0].setTargetAtTime((330 + 500 * gust) * 0.85, t, 0.5); wMid.fs[1].setTargetAtTime((330 + 500 * gust) * 1.18, t, 0.5);
      wRus.g.setTargetAtTime(0.09 * (0.25 + 0.75 * veg) * gust * gust * low, t, 0.3);
      wSalt.g.setTargetAtTime(0.05 * sand * sand * low, t, 0.3);
      for (let k = 0; k < 2; k++) moan[k].f.setTargetAtTime(moan[k].f0 * (0.85 + 0.3 * gust), t, 0.8);
      moan[0].g.setTargetAtTime(0.5 * gust, t, 0.6); moan[1].g.setTargetAtTime(0.25 + 0.7 * gust, t, 0.6);
      wetIn.gain.setTargetAtTime(0.05 + 0.83 * canyon, t, 0.4);
      chorus.gain.setTargetAtTime((0.012 + 0.03 * veg) * open * (1 - 0.8 * high), t, 1);
      // the six nearest singing spots get a voice; a singer hushes when you come close and starts again later
      for (let v = 0; v < NV; v++) {
        let s = cSpot[v], d = s < 0 ? 1e9 : hypot(SPOTS.cricket[s][0] - cx, SPOTS.cricket[s][2] - cz);
        if (d > 75) {
          if (s >= 0) spotUsed[s] = 0; s = -1; let best = 70;
          for (let k = 0; k < SPOTS.cricket.length; k++) { const q = hypot(SPOTS.cricket[k][0] - cx, SPOTS.cricket[k][2] - cz); if (!spotUsed[k] && q < best) { best = q; s = k; } }
          cSpot[v] = s; if (s >= 0) { spotUsed[s] = 1; place(cp[v], SPOTS.cricket[s][0], SPOTS.cricket[s][1], SPOTS.cricket[s][2], t); d = best; }
        }
        if (d < 7) cHush[v] = now + rr(4, 9);
        const on = s >= 0 && now > cHush[v];
        cg[v].gain.setTargetAtTime(on ? 0.4 : 0, t, on ? 2 : 0.15);
      }
      if (t > tOwl) tOwl = this.owls(t) + rr(14, 30);
      if (t > tCoy) tCoy = this.pack(t) + rr(40, 95);
      if (t > tPw) tPw = this.poorwill(t) + rr(22, 50);
      blade.frequency.setTargetAtTime(18 * wheelRate(gust) / TAU, t, 0.5); wS.gain.setTargetAtTime(0.09 * gust * gust, t, 0.5);
      // the windmill sounds each half turn of the wheel, softly when the wind is light; a stalled tick never doubles up
      const halves = floor(F[WHEEL] / PI);
      if (millHalf >= 0 && halves !== millHalf && t - millT > 0.8) { creak(t, 0.3 + 0.7 * gust, halves & 1, PI / wheelRate(gust)); millT = t; }
      millHalf = halves;
      // a rattlesnake warns when you pass low over its rock
      // while it buzzes, only the sounding snake counts
      let near = -1, nd = 9; for (let k = 0; k < SPOTS.rattle.length; k++) { const p = SPOTS.rattle[k], q = hypot(p[0] - cx, p[1] - cy, p[2] - cz); if (q < nd && (!ratOn || k === ratK)) { nd = q; near = k; } }
      // it starts with a few hesitant bursts, settles into a steady buzz that slowly grows, keeps on while you stay near,
      // and ends in sputters when you leave
      const rg = ratG.gain;
      if (near >= 0 && !ratOn && now > tRat) {
        ratOn = 1; tRat = now + 40; ratFast = 0; ratK = near; ratR = rr(0.93, 1.07); const p = SPOTS.rattle[near]; place(ratP, p[0], p[1], p[2], t);
        ratS[0].playbackRate.cancelScheduledValues(t); ratS[0].playbackRate.setValueAtTime(ratR * 0.95, t); ratS[1].playbackRate.setValueAtTime(ratR * rr(0.95, 1.05), t);
        ratLo.gain.cancelScheduledValues(t); ratLo.gain.setValueAtTime(1, t); ratHi.gain.cancelScheduledValues(t); ratHi.gain.setValueAtTime(0, t);
        rg.cancelScheduledValues(t); rg.setValueAtTime(0, t); let u = t;
        for (let k = 0, m = 2 + floor(rnd() * 3); k < m; k++) { const d = rr(0.04, 0.12), a = 0.3 * rr(0.25, 0.7); rg.linearRampToValueAtTime(a, u + 0.006); rg.setValueAtTime(a, u + d); rg.linearRampToValueAtTime(0, u + d + 0.008); u += d + rr(0.07, 0.2); rg.setValueAtTime(0, u); }
        ratU = u; rg.linearRampToValueAtTime(0.24, u + 0.03); rg.linearRampToValueAtTime(0.36, u + 3);
      } else if (ratOn && (near < 0 || now > tRat)) {
        ratOn = 0; tRat = now + 20; let u = max(t, ratU + 0.04); const a0 = 0.24 + 0.12 * clamp((u - ratU - 0.03) / 2.97, 0, 1);
        rg.cancelScheduledValues(u); rg.setValueAtTime(a0, u); u += rr(0.2, 0.6);
        for (let k = 0, m = 4 + floor(rnd() * 4); k < m; k++) { const d = rr(0.04, 0.1), a = a0 * (1 - 0.7 * k / m) * rr(0.6, 1); rg.linearRampToValueAtTime(a, u); rg.setValueAtTime(a, u + d); rg.linearRampToValueAtTime(0, u + d + 0.008); u += d + rr(0.06, 0.12) * (1 + k * 0.3); rg.setValueAtTime(0, u - 0.006); }
      }
      // the buzz quickens as you come closer, and inside 4 m it jumps to the fast mode within a few cycles and stays there
      if (ratOn) {
        ratS[0].playbackRate.setTargetAtTime(ratR * (0.95 + 0.1 * clamp((9 - nd) / 5, 0, 1)), t, 0.3);
        if (!ratFast && nd < 4) { ratFast = 1; ratLo.gain.setTargetAtTime(0, t, 0.012); ratHi.gain.setTargetAtTime(1.15, t, 0.012); }
      }
    },
  };
}
const startAudio = () => {
  if (!AC) {
    try { AC = new AudioContext({ latencyHint: 'playback' }); SND = mkSound(AC); } catch (e) { console.warn(e); return; }
    setInterval(() => { if (AC.state === 'running') SND.tick(AC.currentTime); }, 100);
    scurry = (x, y, z, big) => { if (AC.state === 'running') SND.scurry(x, y, z, big, AC.currentTime + 0.03); };
    sting = (k) => { if (AC.state === 'running') SND.sting(AC.currentTime + 0.02, k); };
    ufoSound = (x, y, z) => { if (AC.state === 'running') SND.ufo(AC.currentTime + 0.05, x, y, z); };
    // seconds until the stabs are heard, counting output latency; below -1e8 without running sound, so the visitor keeps its own time
    scare = () => { scareQ[0] = 1; scareQ[1] = 1e9; };
    scareIn = () => AC.state === 'running' ? scareQ[1] - AC.currentTime - (AC.outputLatency || AC.baseLatency || 0) : -1e9;
    beamSound = (x, y, z) => { beamQ[0] = x; beamQ[1] = y; beamQ[2] = z; beamQ[3] = 1; };
  }
  AC.resume();
};
// silent while muted, paused in the menu or in a hidden tab; tc is the fade time constant
const setVol = (tc) => { if (SND) SND.out.gain.setTargetAtTime(muted || menu || document.hidden ? 0 : VOL, AC.currentTime, tc); };
document.addEventListener('visibilitychange', () => setVol(document.hidden ? 0.08 : 0.4));
const toggleMute = () => { muted = !muted; setVol(0.1); tip(muted ? 'Sound off' : 'Sound on'); };
const clickSound = () => { if (SND && AC.state === 'running') SND.click(AC.currentTime + 0.01, 1); };
const shutterSound = () => { if (SND && AC.state === 'running') SND.click(AC.currentTime + 0.01, 2); };
