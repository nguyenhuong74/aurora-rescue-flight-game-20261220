'use strict';
/* Aurora Rescue — Night Seaplane
   An original rescue-flight game. You fly a twin-float seaplane through a
   polar night archipelago under the aurora: answer distress beacons, drop
   supply crates by parachute on a low slow pass, water-land beside rafts to
   pick survivors up, dodge storm cells, and refuel at the lit harbour dock.
   Everything is drawn and sounded in code. No assets, no libraries, no network. */

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const statusEl = document.getElementById('status');
let W = 1280, H = 800;
function fit() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', fit); fit();

const qs = new URLSearchParams(location.search);
const SHOT = qs.get('shot') || '';
const SEED = parseInt(qs.get('seed') || '7', 10) || 7;
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry(SEED * 7919 + 13);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
const dist2d = (x1, z1, x2, z2) => Math.hypot(x2 - x1, z2 - z1);
const fmtTime = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

/* ---------------- world: archipelago ---------------- */
const WORLD_R = 5200;                 // playable radius, metres
const islands = [];
const ISLE_NAMES = ['Harbour Isle', 'Gull Rock', 'Pine Holm', 'Seal Skerry', 'Lantern Isle',
  'Fox Holm', 'Whaleback', 'Ember Isle', 'North Skerry', 'Tide Holm', 'Raven Rock', 'Mist Holm'];
(function buildWorld() {
  // harbour island at origin, then a ring of isles
  islands.push({ x: 0, z: 0, r: 620, h: 46, name: ISLE_NAMES[0], harbour: true, seed: rng() * 9 });
  const spots = [
    [1500, 900, 430, 70], [-1400, 1300, 520, 95], [2300, -700, 560, 110], [-2300, -900, 480, 80],
    [600, 2600, 600, 130], [-700, -2600, 640, 120], [3200, 1800, 700, 150], [-3300, 2100, 660, 140],
    [900, -1500, 340, 55], [-1100, 300, 300, 48], [2800, 400, 380, 65], [-2800, -2400, 720, 160],
  ];
  spots.forEach((s, i) => islands.push({
    x: s[0], z: s[1], r: s[2], h: s[3], name: ISLE_NAMES[i + 1] || ('Holm ' + (i + 1)),
    harbour: false, seed: rng() * 9,
  }));
  for (const isle of islands) {
    const r2 = mulberry(Math.floor(isle.seed * 100000) + 5);
    isle.trees = []; isle.houses = []; isle.rocks = [];
    const nT = isle.harbour ? 46 : 70;
    for (let i = 0; i < nT; i++) {
      const a = r2() * TAU, d = Math.sqrt(r2()) * isle.r * 0.82;
      isle.trees.push({ x: isle.x + Math.cos(a) * d, z: isle.z + Math.sin(a) * d, s: 0.7 + r2() * 0.9, d });
    }
    const nH = isle.harbour ? 26 : 3 + Math.floor(r2() * 6);
    for (let i = 0; i < nH; i++) {
      const a = r2() * TAU, d = (0.25 + r2() * 0.6) * isle.r * 0.8;
      isle.houses.push({ x: isle.x + Math.cos(a) * d, z: isle.z + Math.sin(a) * d, lit: r2() > 0.25, hue: r2() });
    }
    for (let i = 0; i < 14; i++) {
      const a = r2() * TAU, d = isle.r * (0.92 + r2() * 0.18);
      isle.rocks.push({ x: isle.x + Math.cos(a) * d, z: isle.z + Math.sin(a) * d, s: 6 + r2() * 16 });
    }
    // wobbly coastline radii
    isle.coast = [];
    for (let i = 0; i < 28; i++) isle.coast.push(0.82 + 0.28 * Math.abs(Math.sin(i * 1.7 + isle.seed)) * (0.6 + r2() * 0.5));
  }
})();
const HARBOUR = islands[0];
const DOCK = { x: 520, z: 300 };       // lit refuel dock off Harbour Isle
function terrainAt(x, z) {
  let best = 0;
  for (const isle of islands) {
    const d = dist2d(x, z, isle.x, isle.z);
    if (d < isle.r) {
      const t = 1 - d / isle.r;
      best = Math.max(best, isle.h * t * t * (3 - 2 * t));
    }
  }
  return best;
}
const stars = [];
for (let i = 0; i < 340; i++) stars.push({ x: rng(), y: rng() * 0.62, s: rng() * 1.6 + 0.4, tw: rng() * TAU });

/* ---------------- missions: three rescue shifts ---------------- */
const SHIFTS = [
  { name: 'Shift 1 — First Light Watch', time: 300, wind: 4, storms: 1, jobs: [
    { type: 'drop', x: 1500, z: 900, label: 'Supply drop — Gull Rock camp' },
    { type: 'pickup', x: 1050, z: -620, label: 'Raft pickup — south channel', souls: 2 },
    { type: 'drop', x: -1100, z: 300, label: 'Supply drop — Tide Holm hut' },
  ] },
  { name: 'Shift 2 — Storm Rising', time: 360, wind: 8, storms: 2, jobs: [
    { type: 'pickup', x: -1850, z: 1750, label: 'Wreck pickup — Pine Holm reef', souls: 3 },
    { type: 'drop', x: 2300, z: -700, label: 'Supply drop — Whaleback station' },
    { type: 'pickup', x: 1750, z: 1450, label: 'Raft pickup — Gull Rock lee', souls: 2 },
    { type: 'drop', x: 600, z: 2600, label: 'Supply drop — Lantern Isle light' },
  ] },
  { name: 'Shift 3 — Aurora Watch', time: 420, wind: 12, storms: 3, jobs: [
    { type: 'drop', x: -700, z: -2600, label: 'Supply drop — Raven Rock' },
    { type: 'pickup', x: 2650, z: 1150, label: 'Wreck pickup — Ember Isle shoal', souls: 4 },
    { type: 'drop', x: -3300, z: 2100, label: 'Supply drop — North Skerry' },
    { type: 'pickup', x: -1500, z: -1750, label: 'Raft pickup — Fox Holm roads', souls: 3 },
    { type: 'drop', x: 3200, z: 1800, label: 'Supply drop — Mist Holm camp' },
  ] },
];

/* ---------------- game state ---------------- */
const G = {
  mode: 'title',            // title | fly | pause | shiftDone | win | lose | crash
  t: 0, shift: 0, score: 0, rescued: 0, cratesUsed: 0,
  jobs: [], jobIdx: 0, timeLeft: 0, msg: '', msgT: 0, subMsg: '',
  crates: [], flares: [], splashes: [], storms: [], spray: [],
  aboard: 0, delivered: 0, shake: 0, flash: 0, pingT: 0,
};
const P = {                 // the seaplane
  x: 700, z: -900, alt: 260, hdg: 0.6, speed: 96, vs: 0,
  pitch: 0, roll: 0, throttle: 0.62, fuel: 100, hull: 100,
  onWater: false, searchlight: true, cam: 0, prop: 0,
};
function resetPlane(onWater) {
  P.x = 760; P.z = -980; P.hdg = Math.atan2(DOCK.x - P.x, DOCK.z - P.z) + 0.35;
  P.alt = onWater ? 0 : 260; P.speed = onWater ? 14 : 96; P.vs = 0;
  P.pitch = 0; P.roll = 0; P.throttle = onWater ? 0.18 : 0.62;
  P.onWater = !!onWater; P.searchlight = true;
}
function startShift(i, keepScore) {
  G.shift = i; G.mode = 'fly'; G.jobIdx = 0; G.aboard = 0;
  G.crates = []; G.flares = []; G.splashes = []; G.spray = [];
  if (!keepScore) { G.score = 0; G.rescued = 0; G.cratesUsed = 0; G.delivered = 0; P.fuel = 100; P.hull = 100; }
  const sh = SHIFTS[i];
  G.timeLeft = sh.time;
  G.jobs = sh.jobs.map(j => ({ ...j, done: false, bob: rng() * TAU }));
  G.storms = [];
  for (let s = 0; s < sh.storms; s++) {
    const a = rng() * TAU, d = 1800 + rng() * 1600;
    G.storms.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, r: 620 + rng() * 260,
      vx: (rng() - 0.5) * 14, vz: (rng() - 0.5) * 14, bolt: rng() * 4 });
  }
  resetPlane(false);
  say(sh.name, 'Follow the beacon. SPACE drops a crate, land on water to pick survivors up.');
}
function say(main, sub) { G.msg = main; G.subMsg = sub || ''; G.msgT = 4.2; }
const curJob = () => G.jobs[G.jobIdx] || null;

/* ---------------- audio (all synthesised) ---------------- */
const AU = { ctx: null, muted: false, eng: null, engGain: null, wind: null, windGain: null, rainGain: null };
function audioInit() {
  if (AU.ctx) { if (AU.ctx.state === 'suspended') AU.ctx.resume(); return; }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    AU.ctx = new AC();
    const c = AU.ctx;
    AU.eng = c.createOscillator(); AU.eng.type = 'sawtooth'; AU.eng.frequency.value = 62;
    const engF = c.createBiquadFilter(); engF.type = 'lowpass'; engF.frequency.value = 420;
    AU.engGain = c.createGain(); AU.engGain.gain.value = 0.0;
    AU.eng.connect(engF).connect(AU.engGain).connect(c.destination); AU.eng.start();
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const noise = c.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const windF = c.createBiquadFilter(); windF.type = 'bandpass'; windF.frequency.value = 700; windF.Q.value = 0.6;
    AU.windGain = c.createGain(); AU.windGain.gain.value = 0.0;
    noise.connect(windF).connect(AU.windGain).connect(c.destination); noise.start();
    const rainF = c.createBiquadFilter(); rainF.type = 'highpass'; rainF.frequency.value = 2600;
    AU.rainGain = c.createGain(); AU.rainGain.gain.value = 0.0;
    noise.connect(rainF).connect(AU.rainGain).connect(c.destination);
  } catch (e) { /* audio is optional */ }
}
function beep(freq, dur, type, vol, slideTo) {
  if (!AU.ctx || AU.muted) return;
  const c = AU.ctx, o = c.createOscillator(), g = c.createGain();
  o.type = type || 'sine'; o.frequency.value = freq;
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + dur);
  g.gain.setValueAtTime(vol || 0.08, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
  o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + dur + 0.02);
}
function noiseBurst(dur, vol, freq) {
  if (!AU.ctx || AU.muted) return;
  const c = AU.ctx, len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 900;
  const g = c.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(c.destination); src.start();
}
const sfx = {
  ping: () => beep(1180, 0.16, 'sine', 0.045, 1170),
  chime: () => { beep(880, 0.22, 'sine', 0.07); setTimeout(() => beep(1318, 0.3, 'sine', 0.07), 120); },
  splash: () => noiseBurst(0.5, 0.16, 700),
  thud: () => { noiseBurst(0.3, 0.22, 300); beep(70, 0.3, 'sine', 0.12, 45); },
  thunder: () => noiseBurst(1.4, 0.10, 220),
  flare: () => beep(520, 0.35, 'triangle', 0.05, 980),
  warn: () => beep(660, 0.12, 'square', 0.03),
};

/* ---------------- input ---------------- */
const keys = {};
let mouseX = 0.5, mouseY = 0.5, mouseSeen = false;
window.addEventListener('keydown', e => {
  audioInit();
  const k = e.key.toLowerCase();
  keys[k] = true; keys[e.key] = true;
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  if (e.repeat) return;
  if (k === 'enter') {
    if (G.mode === 'title') startShift(0, false);
    else if (G.mode === 'shiftDone') startShift(G.shift + 1, true);
    else if (G.mode === 'win' || G.mode === 'lose' || G.mode === 'crash') { G.mode = 'title'; stageTitle(); }
  }
  if (k === 'p' || k === 'escape') {
    if (G.mode === 'fly') G.mode = 'pause'; else if (G.mode === 'pause') G.mode = 'fly';
  }
  if (k === 'r' && (G.mode === 'fly' || G.mode === 'pause' || G.mode === 'crash' || G.mode === 'lose')) startShift(G.shift, G.shift > 0);
  if (k === 'm') { AU.muted = !AU.muted; say(AU.muted ? 'Sound off' : 'Sound on', ''); }
  if (k === 'c') { P.cam = (P.cam + 1) % 2; say(P.cam ? 'High chase camera' : 'Chase camera', ''); }
  if (k === 'l') { P.searchlight = !P.searchlight; say('Searchlight ' + (P.searchlight ? 'on' : 'off'), ''); }
  if (k === ' ' && G.mode === 'fly') dropCrate();
  if (k === 'f' && G.mode === 'fly') dropFlare();
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; keys[e.key] = false; });
window.addEventListener('mousemove', e => { mouseX = e.clientX / W; mouseY = e.clientY / H; mouseSeen = true; });
window.addEventListener('pointerdown', () => {
  audioInit();
  if (G.mode === 'title') startShift(0, false);
  else if (G.mode === 'shiftDone') startShift(G.shift + 1, true);
});
const down = (...ks) => ks.some(k => keys[k]);

/* ---------------- actions ---------------- */
function dropCrate() {
  if (P.onWater) { say('Cannot drop from the water', 'Take off first, then make a low slow pass.'); return; }
  if (G.crates.some(c => !c.landed)) return;
  G.cratesUsed++;
  G.crates.push({ x: P.x, z: P.z, alt: P.alt - 4, vx: Math.sin(P.hdg) * P.speed * 0.514,
    vz: Math.cos(P.hdg) * P.speed * 0.514, va: -2, landed: false, sway: rng() * TAU });
  say('Crate away!', P.alt > 320 ? 'High drop — the wind will walk it.' : P.speed > 105 ? 'Fast drop — it will carry long.' : 'Good pass. Watch the parachute.');
  noiseBurst(0.2, 0.05, 1200);
}
function dropFlare() {
  G.flares.push({ x: P.x, z: P.z, alt: Math.max(30, P.alt - 6), life: 14 });
  sfx.flare(); say('Flare dropped', 'It marks the water for a few seconds.');
}
function completeJob(job, pts, note) {
  job.done = true; G.score += pts;
  sfx.chime();
  G.jobIdx++;
  const next = curJob();
  if (!next) finishShift();
  else say(note + '  +' + pts, 'Next: ' + next.label);
}
function finishShift() {
  const timeBonus = Math.round(G.timeLeft) * 2;
  const hullBonus = Math.round(P.hull);
  G.score += timeBonus + hullBonus;
  if (G.shift >= SHIFTS.length - 1) { G.mode = 'win'; }
  else G.mode = 'shiftDone';
  say('Shift complete', 'Time bonus +' + timeBonus + ', hull bonus +' + hullBonus + '.');
  sfx.chime(); setTimeout(() => sfx.chime(), 350);
}
function crash(reason) {
  G.mode = 'crash'; G.shake = 1.2; sfx.thud(); noiseBurst(0.9, 0.2, 500);
  say('The seaplane is down', reason);
}

/* ---------------- simulation ---------------- */
function stormAt(x, z) {
  let f = 0;
  for (const s of G.storms) {
    const d = dist2d(x, z, s.x, s.z);
    if (d < s.r) f = Math.max(f, 1 - d / s.r);
  }
  return f;
}
function update(dt) {
  G.t += dt;
  if (G.msgT > 0) G.msgT -= dt;
  G.shake = Math.max(0, G.shake - dt * 1.6);
  G.flash = Math.max(0, G.flash - dt * 3.2);
  for (const s of G.storms) {
    s.x += s.vx * dt; s.z += s.vz * dt;
    if (dist2d(s.x, s.z, 0, 0) > WORLD_R) { s.vx *= -1; s.vz *= -1; }
    s.bolt -= dt;
    if (s.bolt < 0) { s.bolt = 2.5 + rng() * 5; if (dist2d(P.x, P.z, s.x, s.z) < 2400) { G.flash = Math.max(G.flash, 0.5); sfx.thunder(); } }
  }
  // falling crates & flares & splashes keep moving on end screens too
  for (const c of G.crates) {
    if (c.landed) continue;
    c.sway += dt * 2.2;
    c.va = Math.max(c.va - 22 * dt, -7.5);            // parachute terminal sink
    c.alt += c.va * dt;
    const wind = SHIFTS[G.shift].wind;
    c.vx = lerp(c.vx, wind * 0.55, dt * 0.7);
    c.vz = lerp(c.vz, wind * 0.25, dt * 0.7);
    c.x += (c.vx + Math.sin(c.sway) * 2.4) * dt;
    c.z += c.vz * dt;
    const ground = terrainAt(c.x, c.z);
    if (c.alt <= ground + 1) {
      c.alt = ground + 1; c.landed = true;
      G.splashes.push({ x: c.x, z: c.z, alt: ground, t: 0, big: ground < 2 });
      if (ground < 2) sfx.splash();
      const job = curJob();
      if (job && job.type === 'drop') {
        const d = dist2d(c.x, c.z, job.x, job.z);
        if (d < 70) completeJob(job, 600, 'Bullseye drop!');
        else if (d < 150) completeJob(job, 420, 'Crate recovered by the camp');
        else if (d < 260) completeJob(job, 240, 'Crate ashore — a long carry for them');
        else say('Crate missed by ' + Math.round(d) + ' m', 'Lower, slower, and lead the wind. SPACE to try again.');
      }
    }
  }
  for (const f of G.flares) { f.life -= dt; f.alt = Math.max(6, f.alt - 3.2 * dt); }
  G.flares = G.flares.filter(f => f.life > 0);
  for (const s of G.splashes) s.t += dt;
  G.splashes = G.splashes.filter(s => s.t < 2.4);
  for (const s of G.spray) { s.t += dt; s.x += s.vx * dt; s.z += s.vz * dt; s.alt += s.va * dt; s.va -= 26 * dt; }
  G.spray = G.spray.filter(s => s.t < 1.1 && s.alt > -2);

  if (G.mode !== 'fly') { updateAudio(0); return; }

  G.timeLeft -= dt;
  if (G.timeLeft <= 0) { G.mode = 'lose'; say('The shift clock ran out', 'The beacons keep blinking. Press R to fly the shift again.'); return; }

  /* controls */
  const storm = stormAt(P.x, P.z);
  let pitchIn = 0, rollIn = 0;
  if (down('arrowup', 'w')) pitchIn += 1;
  if (down('arrowdown', 's')) pitchIn -= 1;
  if (down('arrowleft', 'a')) rollIn -= 1;
  if (down('arrowright', 'd')) rollIn += 1;
  if (mouseSeen && !SHOT) {
    rollIn += clamp((mouseX - 0.5) * 1.7, -0.8, 0.8);
    pitchIn += clamp((0.5 - mouseY) * 1.3, -0.7, 0.7);
  }
  if (down('shift')) P.throttle = clamp(P.throttle + dt * 0.55, 0, 1);
  if (down('control')) P.throttle = clamp(P.throttle - dt * 0.55, 0, 1);
  if (P.fuel <= 0) P.throttle = 0;

  P.roll = lerp(P.roll, clamp(rollIn, -1, 1) * 0.85, dt * 3.2);
  if (storm > 0.25) P.roll += Math.sin(G.t * 7.3) * storm * dt * 1.5;
  P.pitch = lerp(P.pitch, clamp(pitchIn, -1, 1) * 0.42, dt * 2.6);
  P.hdg += Math.sin(P.roll) * (P.onWater ? 0.35 : 0.62) * dt * clamp(P.speed / 80, 0.25, 1.25);
  // storm shove
  if (storm > 0) { P.x += storm * 26 * dt; P.z += storm * 11 * dt; }

  const ground = terrainAt(P.x, P.z);
  if (P.onWater) {
    const target = P.throttle * 92;                    // knots on the step
    P.speed = lerp(P.speed, target, dt * (target > P.speed ? 0.30 : 0.55));
    P.alt = 0; P.vs = 0; P.pitch = lerp(P.pitch, P.speed > 42 ? 0.10 : 0, dt * 2);
    if (P.speed > 12 && rng() < 0.75) {
      const bx = P.x - Math.sin(P.hdg) * 14, bz = P.z - Math.cos(P.hdg) * 14;
      G.spray.push({ x: bx + (rng() - 0.5) * 8, z: bz + (rng() - 0.5) * 8, alt: 1,
        vx: -Math.sin(P.hdg) * 9 + (rng() - 0.5) * 6, vz: -Math.cos(P.hdg) * 9 + (rng() - 0.5) * 6,
        va: 6 + rng() * 7, t: 0 });
    }
    if (ground > 6 && P.speed > 8) {                   // ran up a beach
      P.hull -= 26; P.speed *= 0.35; G.shake = 0.8; sfx.thud();
      say('You ran onto the shore!', 'Taxi back into deep water.');
      if (P.hull <= 0) return crash('The floats tore open on the rocks.');
    }
    if (P.speed > 56 && pitchIn > 0.25) {              // lift off
      P.onWater = false; P.vs = 4.5; P.alt = 3;
      say('Airborne', G.aboard ? 'Survivors aboard — the harbour dock will take them.' : '');
      noiseBurst(0.4, 0.08, 800);
    }
    // harbour dock: refuel, repair, deliver
    if (dist2d(P.x, P.z, DOCK.x, DOCK.z) < 150 && P.speed < 16) {
      if (P.fuel < 100) { P.fuel = Math.min(100, P.fuel + dt * 9); if (Math.random() < dt) say('Refuelling at the dock…', 'Hull crews are patching the floats too.'); }
      P.hull = Math.min(100, P.hull + dt * 3.5);
      if (G.aboard > 0) {
        G.delivered += G.aboard; G.score += G.aboard * 150;
        say(G.aboard + ' survivor' + (G.aboard > 1 ? 's' : '') + ' delivered to harbour', '+150 each. The dock crew waves you off again.');
        G.aboard = 0; sfx.chime();
      }
    }
    // survivor pickup by taxiing alongside
    const job = curJob();
    if (job && job.type === 'pickup' && P.speed < 18 && dist2d(P.x, P.z, job.x, job.z) < 62) {
      G.aboard += job.souls; G.rescued += job.souls;
      completeJob(job, 500 + job.souls * 60, job.souls + ' souls hauled aboard!');
    }
  } else {
    const target = 38 + P.throttle * 128 - P.pitch * 34;
    P.speed = lerp(P.speed, target, dt * 0.55);
    const stall = P.speed < 56;
    let climb = P.pitch * P.speed * 0.16 + (P.throttle - 0.42) * 7;
    if (stall) climb -= 9;
    if (storm > 0) climb += Math.sin(G.t * 5.1) * storm * 6;
    P.vs = lerp(P.vs, climb, dt * 1.8);
    P.alt += P.vs * dt;
    if (P.alt > 950) { P.alt = 950; P.vs = Math.min(P.vs, 0); }
    if (P.alt <= ground + 1.5) {
      if (ground > 4) {
        if (P.vs < -7 || P.speed > 120) { P.hull = 0; return crash('You flew into the island in the dark.'); }
        P.hull -= 30; G.shake = 0.9; sfx.thud(); P.alt = ground + 26; P.vs = 5;
        say('You clipped the hillside!', 'Hull ' + Math.max(0, Math.round(P.hull)) + '%. Climb away.');
        if (P.hull <= 0) return crash('The hillside won.');
      } else {
        // water landing
        const hard = P.vs < -6.5 || P.speed > 118;
        P.onWater = true; P.alt = 0;
        G.splashes.push({ x: P.x, z: P.z, alt: 0, t: 0, big: true });
        sfx.splash(); G.shake = hard ? 0.85 : 0.3;
        if (hard) {
          P.hull -= P.vs < -10 ? 38 : 20; sfx.thud();
          say('Hard splashdown!', 'Flare earlier: slower, gentler sink. Hull ' + Math.max(0, Math.round(P.hull)) + '%.');
          if (P.hull <= 0) return crash('A float dug in and she cartwheeled.');
        } else {
          say('Down on the water', curJob() && curJob().type === 'pickup'
            ? 'Taxi slowly alongside the raft to take them aboard.'
            : 'Throttle up past 56 kt and pull up to take off again.');
        }
        P.vs = 0;
      }
    }
  }
  const spdMs = P.speed * 0.514;
  P.x += Math.sin(P.hdg) * spdMs * dt;
  P.z += Math.cos(P.hdg) * spdMs * dt;
  const dc = dist2d(P.x, P.z, 0, 0);
  if (dc > WORLD_R) { P.x *= WORLD_R / dc; P.z *= WORLD_R / dc; if (Math.random() < dt * 0.5) say('Edge of the chart', 'Turn back toward the harbour lights.'); }
  if (P.throttle > 0.02) P.fuel = Math.max(0, P.fuel - dt * (0.16 + P.throttle * 0.42));
  P.prop += dt * (6 + P.throttle * 46);

  // beacon sonar ping, faster as you close in
  const job = curJob();
  if (job) {
    const d = dist2d(P.x, P.z, job.x, job.z);
    G.pingT -= dt;
    if (G.pingT <= 0 && d < 2600) { sfx.ping(); G.pingT = clamp(d / 900, 0.35, 2.6); }
  }
  updateAudio(storm);
}
function updateAudio(storm) {
  if (!AU.ctx) return;
  const on = !AU.muted && (G.mode === 'fly' || G.mode === 'pause');
  AU.eng.frequency.value = 48 + P.throttle * 74 + (P.onWater ? 0 : P.speed * 0.12);
  AU.engGain.gain.value = on ? 0.028 + P.throttle * 0.05 : 0.0;
  AU.windGain.gain.value = on ? clamp((P.speed - 40) / 140, 0, 1) * 0.055 : 0.0;
  AU.rainGain.gain.value = on ? storm * 0.05 : 0.0;
}

/* ---------------- rendering ---------------- */
let camX = 0, camZ = 0, camAlt = 0, camHdg = 0;
function setupCamera() {
  const back = P.cam ? 150 : 96, up = P.cam ? 74 : 30;
  camHdg = P.hdg;
  camX = P.x - Math.sin(P.hdg) * back;
  camZ = P.z - Math.cos(P.hdg) * back;
  camAlt = Math.max(P.alt + up, terrainAt(camX, camZ) + 16, 15);
}
const FOCAL = () => H * 1.05;
function project(x, z, alt) {
  const dx = x - camX, dz = z - camZ;
  const s = Math.sin(camHdg), c = Math.cos(camHdg);
  const fwd = dx * s + dz * c;
  const right = dx * c - dz * s;
  if (fwd < 6) return null;
  const f = FOCAL();
  return { x: W / 2 + (right / fwd) * f, y: H * 0.52 - ((alt - camAlt) / fwd) * f + P.pitch * H * 0.16,
    d: fwd, s: f / fwd };
}
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, '#02040d'); g.addColorStop(0.45, '#071228');
  g.addColorStop(0.78, '#12304a'); g.addColorStop(1, '#2c4a5e');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // stars (parallax with heading)
  for (const st of stars) {
    const sx = ((st.x - camHdg / TAU) % 1 + 1) % 1 * W;
    const tw = 0.55 + 0.45 * Math.sin(G.t * 2 + st.tw);
    ctx.fillStyle = 'rgba(220,235,255,' + (0.75 * tw).toFixed(3) + ')';
    ctx.fillRect(sx, st.y * H, st.s, st.s);
  }
  // moon
  const mx = W * (0.78 - angDiff(camHdg, 2.4) * 0.22), my = H * 0.15;
  if (mx > -80 && mx < W + 80) {
    const mg = ctx.createRadialGradient(mx, my, 4, mx, my, 90);
    mg.addColorStop(0, 'rgba(240,246,255,0.9)'); mg.addColorStop(0.25, 'rgba(200,220,255,0.28)');
    mg.addColorStop(1, 'rgba(200,220,255,0)');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, 90, 0, TAU); ctx.fill();
    ctx.fillStyle = '#eef3fb'; ctx.beginPath(); ctx.arc(mx, my, 21, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(170,190,215,0.55)';
    ctx.beginPath(); ctx.arc(mx - 7, my - 4, 4.5, 0, TAU); ctx.arc(mx + 6, my + 7, 3.4, 0, TAU);
    ctx.arc(mx + 9, my - 8, 2.6, 0, TAU); ctx.fill();
  }
  drawAurora();
  // far mountain silhouette
  ctx.fillStyle = '#0a1a2c';
  ctx.beginPath(); ctx.moveTo(0, H * 0.55);
  for (let x = 0; x <= W; x += 32) {
    const a = camHdg + (x / W - 0.5) * 1.5;
    const hgt = 26 + 44 * Math.abs(Math.sin(a * 3.1)) + 30 * Math.abs(Math.sin(a * 7.7 + 2));
    ctx.lineTo(x, H * 0.55 - hgt * (H / 800));
  }
  ctx.lineTo(W, H * 0.55); ctx.closePath(); ctx.fill();
}
function drawAurora() {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const bands = [
    { y: 0.10, amp: 46, col: '80,255,170', a: 0.20, ph: 0 },
    { y: 0.16, amp: 58, col: '60,230,210', a: 0.15, ph: 2.1 },
    { y: 0.07, amp: 36, col: '150,110,255', a: 0.11, ph: 4.4 },
    { y: 0.22, amp: 64, col: '90,255,140', a: 0.09, ph: 1.2 },
  ];
  for (const b of bands) {
    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath();
      const thick = (54 - layer * 15) * (H / 800);
      for (let x = -40; x <= W + 40; x += 13) {
        const u = x / W;
        const wave = Math.sin(u * 5.2 + b.ph + G.t * 0.16 + camHdg * 1.4) * b.amp
          + Math.sin(u * 11.7 - G.t * 0.11 + b.ph) * b.amp * 0.35;
        const y = H * b.y + wave * (H / 800) + layer * 10;
        if (x === -40) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let x = W + 40; x >= -40; x -= 13) {
        const u = x / W;
        const wave = Math.sin(u * 5.2 + b.ph + G.t * 0.16 + camHdg * 1.4) * b.amp
          + Math.sin(u * 11.7 - G.t * 0.11 + b.ph) * b.amp * 0.35;
        const rays = 0.86 + 0.14 * Math.sin(u * 44 + G.t * 0.7 + b.ph * 3);
        ctx.lineTo(x, H * b.y + wave * (H / 800) + layer * 10 + thick * rays);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(' + b.col + ',' + (b.a * (1 - layer * 0.28)).toFixed(3) + ')';
      ctx.fill();
    }
  }
  ctx.restore();
}
function drawSea() {
  const horizon = H * 0.52 + P.pitch * H * 0.16 - clamp((camAlt - 15) / 900, 0, 0.5) * H * 0.06;
  const g = ctx.createLinearGradient(0, horizon, 0, H);
  g.addColorStop(0, '#16344c'); g.addColorStop(0.35, '#0d2740'); g.addColorStop(1, '#06182c');
  ctx.fillStyle = g; ctx.fillRect(0, horizon, W, H - horizon);
  // moon glitter path
  const mx = W * (0.78 - angDiff(camHdg, 2.4) * 0.22);
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 90; i++) {
    const yy = horizon + Math.pow(i / 90, 1.7) * (H - horizon);
    const spread = 14 + (yy - horizon) * 0.34;
    const xx = mx + Math.sin(i * 12.9898 + Math.floor(G.t * 2.4)) * spread;
    ctx.fillStyle = 'rgba(190,220,255,' + (0.05 + 0.13 * (i / 90)).toFixed(3) + ')';
    ctx.fillRect(xx, yy, 6 + (yy - horizon) * 0.10, 1.6);
  }
  // aurora sheen on water
  const ag = ctx.createLinearGradient(0, horizon, 0, H);
  ag.addColorStop(0, 'rgba(70,255,170,0.10)'); ag.addColorStop(0.5, 'rgba(60,220,200,0.04)');
  ag.addColorStop(1, 'rgba(60,220,200,0)');
  ctx.fillStyle = ag; ctx.fillRect(0, horizon, W, H - horizon);
  ctx.restore();
  // wave sparkle grid, projected
  ctx.fillStyle = 'rgba(160,205,240,0.35)';
  const step = 260, baseX = Math.round(camX / step) * step, baseZ = Math.round(camZ / step) * step;
  for (let gx = -6; gx <= 6; gx++) for (let gz = -6; gz <= 6; gz++) {
    const wx = baseX + gx * step + Math.sin(gx * 7 + gz * 13) * 60;
    const wz = baseZ + gz * step + Math.cos(gx * 11 + gz * 5) * 60;
    if (terrainAt(wx, wz) > 2) continue;
    const p = project(wx, wz, 0);
    if (!p || p.y < horizon || p.y > H || p.x < -20 || p.x > W + 20) continue;
    const wlen = clamp(p.s * 26, 2, 46);
    ctx.globalAlpha = clamp(0.5 - p.d / 5200, 0.05, 0.45);
    ctx.fillRect(p.x - wlen / 2, p.y, wlen, Math.max(1, p.s * 1.4));
  }
  ctx.globalAlpha = 1;
}
function poly(points, fill) {
  if (points.length < 3) return;
  ctx.fillStyle = fill; ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath(); ctx.fill();
}
function drawIsland(isle) {
  const c = project(isle.x, isle.z, 0);
  const dCam = dist2d(camX, camZ, isle.x, isle.z);
  if (dCam > 6800) return;
  // coastline + raised interior rings
  const rings = [
    { f: 1.0, alt: 0, col: '#274b57' },          // wet shore
    { f: 0.9, alt: isle.h * 0.22, col: '#1d4038' },
    { f: 0.68, alt: isle.h * 0.55, col: '#17362e' },
    { f: 0.42, alt: isle.h * 0.85, col: '#122b26' },
    { f: 0.18, alt: isle.h, col: '#0e241f' },
  ];
  for (const ring of rings) {
    const pts = [];
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * TAU;
      const rr = isle.r * ring.f * isle.coast[i];
      const p = project(isle.x + Math.cos(a) * rr, isle.z + Math.sin(a) * rr, ring.alt);
      if (p) pts.push(p);
    }
    if (pts.length > 8) poly(pts, ring.col);
  }
  if (!c) return;
  // foam edge sparkle
  if (dCam < 3600) {
    ctx.strokeStyle = 'rgba(200,235,245,0.28)'; ctx.lineWidth = clamp(c.s * 2.2, 1, 4);
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * TAU, rr = isle.r * 1.02 * isle.coast[i % 28];
      const p = project(isle.x + Math.cos(a) * rr, isle.z + Math.sin(a) * rr, 0.4);
      if (!p) { started = false; continue; }
      if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  if (dCam > 4200) return;
  // pine trees
  for (const tr of isle.trees) {
    const alt = terrainAt(tr.x, tr.z);
    const p = project(tr.x, tr.z, alt);
    if (!p || p.d > 3400) continue;
    const th = clamp(p.s * 15 * tr.s, 1.5, 30), tw = th * 0.34;
    ctx.fillStyle = '#0b2e24';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - th); ctx.lineTo(p.x - tw, p.y); ctx.lineTo(p.x + tw, p.y);
    ctx.closePath(); ctx.fill();
    if (th > 9) { ctx.fillStyle = 'rgba(190,225,235,0.5)'; ctx.fillRect(p.x - 1, p.y - th, 2, th * 0.22); }
  }
  // houses with lit windows
  for (const hs of isle.houses) {
    const alt = terrainAt(hs.x, hs.z);
    const p = project(hs.x, hs.z, alt);
    if (!p || p.d > 3600) continue;
    const bw = clamp(p.s * 17, 2, 30), bh = bw * 0.62;
    ctx.fillStyle = hs.hue > 0.5 ? '#3a2f33' : '#2e3542';
    ctx.fillRect(p.x - bw / 2, p.y - bh, bw, bh);
    ctx.fillStyle = '#1c2129';
    ctx.beginPath(); ctx.moveTo(p.x - bw * 0.62, p.y - bh); ctx.lineTo(p.x, p.y - bh * 1.55);
    ctx.lineTo(p.x + bw * 0.62, p.y - bh); ctx.closePath(); ctx.fill();
    if (hs.lit && bw > 4) {
      ctx.fillStyle = 'rgba(255,196,96,0.95)';
      const ww = Math.max(1.4, bw * 0.16);
      ctx.fillRect(p.x - bw * 0.3, p.y - bh * 0.68, ww, ww * 1.2);
      ctx.fillRect(p.x + bw * 0.14, p.y - bh * 0.68, ww, ww * 1.2);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,180,80,0.10)';
      ctx.beginPath(); ctx.arc(p.x, p.y - bh * 0.5, bw * 0.9, 0, TAU); ctx.fill(); ctx.restore();
    }
  }
  // shore rocks
  ctx.fillStyle = '#22303c';
  for (const rk of isle.rocks) {
    const p = project(rk.x, rk.z, 1);
    if (!p || p.d > 3000) continue;
    const s = clamp(p.s * rk.s, 1.5, 26);
    ctx.beginPath(); ctx.ellipse(p.x, p.y, s, s * 0.45, 0, 0, TAU); ctx.fill();
  }
  if (isle.harbour) drawHarbour();
}
function drawHarbour() {
  // dock pier + lamps + fuel hut + moored boats
  const a = project(DOCK.x - 190, DOCK.z - 120, 2), b = project(DOCK.x + 130, DOCK.z + 90, 2);
  if (a && b) {
    ctx.strokeStyle = '#4a3a2c'; ctx.lineWidth = clamp(a.s * 15, 2, 16); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,210,130,0.35)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(a.x, a.y - 2); ctx.lineTo(b.x, b.y - 2); ctx.stroke();
  }
  for (let i = 0; i < 6; i++) {
    const lx = DOCK.x - 170 + i * 58, lz = DOCK.z - 108 + i * 40;
    const p = project(lx, lz, 13);
    if (!p) continue;
    const r = clamp(p.s * 5, 1.6, 6);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const lg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 7);
    lg.addColorStop(0, 'rgba(255,214,140,0.85)'); lg.addColorStop(1, 'rgba(255,214,140,0)');
    ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(p.x, p.y, r * 7, 0, TAU); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#ffe2a8'; ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.55, 0, TAU); ctx.fill();
    const base = project(lx, lz, 0);
    if (base) { ctx.strokeStyle = 'rgba(20,26,34,0.9)'; ctx.lineWidth = Math.max(1, r * 0.4);
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(p.x, p.y); ctx.stroke(); }
  }
  // refuel ring on the water
  const dp = project(DOCK.x, DOCK.z, 0.5);
  if (dp) {
    const rr = clamp(dp.s * 150, 6, 320);
    ctx.strokeStyle = 'rgba(110,255,190,' + (0.35 + 0.25 * Math.sin(G.t * 3)).toFixed(3) + ')';
    ctx.lineWidth = 2; ctx.setLineDash([8, 7]);
    ctx.beginPath(); ctx.ellipse(dp.x, dp.y, rr, rr * 0.30, 0, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    if (dp.d < 2600) {
      ctx.fillStyle = 'rgba(190,255,220,0.95)'; ctx.font = '700 13px system-ui,sans-serif';
      ctx.textAlign = 'center'; ctx.fillText('HARBOUR DOCK — fuel & repair', dp.x, dp.y - rr * 0.30 - 10);
    }
  }
  // lighthouse on the harbour point, sweeping beam
  const lh = { x: -430, z: 430 };
  const lp = project(lh.x, lh.z, terrainAt(lh.x, lh.z));
  if (lp && lp.d < 5200) {
    const th = clamp(lp.s * 44, 4, 74), tw = th * 0.20;
    ctx.fillStyle = '#d8dde2'; ctx.fillRect(lp.x - tw / 2, lp.y - th, tw, th);
    ctx.fillStyle = '#c23b3b';
    ctx.fillRect(lp.x - tw / 2, lp.y - th * 0.72, tw, th * 0.2);
    ctx.fillRect(lp.x - tw / 2, lp.y - th * 0.34, tw, th * 0.2);
    ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(lp.x, lp.y - th - tw * 0.3, tw * 0.42, 0, TAU); ctx.fill();
    const beamA = G.t * 0.55;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const bl = th * 7;
    const grad = ctx.createLinearGradient(lp.x, lp.y - th, lp.x + Math.cos(beamA) * bl, lp.y - th + Math.sin(beamA) * bl * 0.24);
    grad.addColorStop(0, 'rgba(255,236,170,0.30)'); grad.addColorStop(1, 'rgba(255,236,170,0)');
    ctx.fillStyle = grad; ctx.beginPath();
    ctx.moveTo(lp.x, lp.y - th);
    ctx.lineTo(lp.x + Math.cos(beamA) * bl, lp.y - th + Math.sin(beamA) * bl * 0.24 - th * 0.5);
    ctx.lineTo(lp.x + Math.cos(beamA) * bl, lp.y - th + Math.sin(beamA) * bl * 0.24 + th * 0.5);
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  // moored boats
  for (let i = 0; i < 5; i++) {
    const bx = DOCK.x - 60 + i * 52, bz = DOCK.z + 130 + (i % 2) * 46;
    const p = project(bx, bz, 1);
    if (!p || p.d > 3000) continue;
    const bw = clamp(p.s * 30, 3, 44);
    ctx.fillStyle = i % 2 ? '#5a3327' : '#2c4a63';
    ctx.beginPath();
    ctx.moveTo(p.x - bw / 2, p.y); ctx.lineTo(p.x + bw / 2, p.y);
    ctx.lineTo(p.x + bw * 0.34, p.y + bw * 0.2); ctx.lineTo(p.x - bw * 0.34, p.y + bw * 0.2);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(220,230,240,0.8)'; ctx.lineWidth = Math.max(1, bw * 0.04);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - bw * 0.95); ctx.stroke();
    ctx.fillStyle = 'rgba(255,214,140,0.9)';
    ctx.beginPath(); ctx.arc(p.x, p.y - bw * 0.95, Math.max(1.2, bw * 0.05), 0, TAU); ctx.fill();
  }
}

function drawBeacon(job, active) {
  const ground = terrainAt(job.x, job.z);
  const base = project(job.x, job.z, ground);
  if (!base) return;
  const pulse = 0.5 + 0.5 * Math.sin(G.t * 3.4);
  const col = job.type === 'drop' ? '255,176,66' : '255,92,92';
  // light pillar so the beacon reads from far away
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const top = project(job.x, job.z, ground + 340);
  if (top) {
    const wdt = clamp(base.s * 9, 2, 26) * (active ? 1 : 0.5);
    const pg = ctx.createLinearGradient(0, top.y, 0, base.y);
    pg.addColorStop(0, 'rgba(' + col + ',0)');
    pg.addColorStop(1, 'rgba(' + col + ',' + (active ? 0.34 + pulse * 0.2 : 0.14) + ')');
    ctx.fillStyle = pg;
    ctx.fillRect(base.x - wdt / 2, top.y, wdt, base.y - top.y);
  }
  const glowR = clamp(base.s * 60, 8, 130) * (0.8 + pulse * 0.45);
  const gg = ctx.createRadialGradient(base.x, base.y - 6, 0, base.x, base.y - 6, glowR);
  gg.addColorStop(0, 'rgba(' + col + ',0.75)'); gg.addColorStop(1, 'rgba(' + col + ',0)');
  ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(base.x, base.y - 6, glowR, 0, TAU); ctx.fill();
  ctx.restore();
  // target ring on ground/water
  const rr = clamp(base.s * (job.type === 'drop' ? 150 : 62), 5, 300);
  ctx.strokeStyle = 'rgba(' + col + ',' + (active ? 0.9 : 0.4) + ')';
  ctx.lineWidth = active ? 2.6 : 1.6; ctx.setLineDash(job.type === 'drop' ? [10, 8] : []);
  ctx.beginPath(); ctx.ellipse(base.x, base.y, rr, rr * 0.3, 0, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  if (job.type === 'drop') {
    const rr2 = clamp(base.s * 70, 3, 150);
    ctx.strokeStyle = 'rgba(255,230,170,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(base.x, base.y, rr2, rr2 * 0.3, 0, 0, TAU); ctx.stroke();
    // camp tent + fire
    const s = clamp(base.s * 16, 2, 26);
    ctx.fillStyle = '#7a4a2b';
    ctx.beginPath(); ctx.moveTo(base.x - s, base.y); ctx.lineTo(base.x, base.y - s * 0.95);
    ctx.lineTo(base.x + s, base.y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,150,50,' + (0.75 + pulse * 0.25) + ')';
    ctx.beginPath(); ctx.arc(base.x + s * 1.3, base.y - s * 0.22, s * 0.24, 0, TAU); ctx.fill();
  } else {
    // life raft with survivors, or a half-sunk wreck
    const bobY = Math.sin(G.t * 1.8 + job.bob) * clamp(base.s * 2.2, 0.5, 4);
    const s = clamp(base.s * 26, 3, 52);
    ctx.fillStyle = '#8c3a26';
    ctx.beginPath();
    ctx.moveTo(base.x - s * 1.5, base.y + bobY); ctx.lineTo(base.x + s * 1.4, base.y + bobY);
    ctx.lineTo(base.x + s * 1.05, base.y + bobY + s * 0.34); ctx.lineTo(base.x - s * 1.1, base.y + bobY + s * 0.34);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5d2a1c'; ctx.fillRect(base.x - s * 0.2, base.y + bobY - s * 0.85, s * 0.16, s * 0.9);
    ctx.fillStyle = 'rgba(240,240,235,0.9)';
    ctx.beginPath(); ctx.moveTo(base.x - s * 0.04, base.y + bobY - s * 0.82);
    ctx.lineTo(base.x + s * 0.72, base.y + bobY - s * 0.1); ctx.lineTo(base.x - s * 0.04, base.y + bobY - s * 0.1);
    ctx.closePath(); ctx.fill();
    // orange raft alongside + waving figures
    ctx.fillStyle = '#e86a1e';
    ctx.beginPath(); ctx.ellipse(base.x + s * 1.7, base.y + bobY + s * 0.16, s * 0.62, s * 0.24, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#ffd9a0'; ctx.lineWidth = Math.max(1.2, s * 0.07); ctx.lineCap = 'round';
    for (let i = 0; i < Math.min(4, job.souls || 2); i++) {
      const fx = base.x + s * (1.35 + i * 0.26), fy = base.y + bobY - s * 0.05;
      const wave = Math.sin(G.t * 6 + i * 1.7) * s * 0.16;
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + wave, fy - s * 0.42); ctx.stroke();
      ctx.fillStyle = '#ffd9a0'; ctx.beginPath(); ctx.arc(fx, fy - s * 0.2, s * 0.11, 0, TAU); ctx.fill();
    }
  }
  if (active && base.d < 3200) {
    ctx.font = '700 13px system-ui,sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(4,10,18,0.55)';
    const label = job.type === 'drop' ? 'DROP ZONE' : 'SURVIVORS — LAND & TAXI IN';
    const tw = ctx.measureText(label).width + 16;
    ctx.fillRect(base.x - tw / 2, base.y - clamp(base.s * 70, 26, 90) - 12, tw, 20);
    ctx.fillStyle = '#ffe9c4';
    ctx.fillText(label, base.x, base.y - clamp(base.s * 70, 26, 90) + 2);
  }
}
function drawCratesAndFlares() {
  for (const c of G.crates) {
    const p = project(c.x, c.z, c.alt);
    if (!p) continue;
    const s = clamp(p.s * 13, 2.5, 30);
    if (!c.landed) {
      // parachute canopy + lines
      const swayX = Math.sin(c.sway) * s * 0.5;
      ctx.fillStyle = '#e8542e';
      ctx.beginPath(); ctx.arc(p.x + swayX, p.y - s * 1.7, s * 1.25, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f4f0e6';
      ctx.beginPath(); ctx.arc(p.x + swayX, p.y - s * 1.7, s * 0.62, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(230,235,240,0.8)'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x + swayX - s * 1.2, p.y - s * 1.7); ctx.lineTo(p.x, p.y - s * 0.4);
      ctx.moveTo(p.x + swayX + s * 1.2, p.y - s * 1.7); ctx.lineTo(p.x, p.y - s * 0.4);
      ctx.stroke();
      // predicted landing marker
      const job = curJob();
      if (job && job.type === 'drop') {
        const tFall = Math.max(0, (c.alt - terrainAt(c.x, c.z)) / 7.5);
        const lx = c.x + c.vx * tFall, lz = c.z + c.vz * tFall;
        const lp = project(lx, lz, terrainAt(lx, lz));
        if (lp) {
          ctx.strokeStyle = 'rgba(255,220,140,0.8)'; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.ellipse(lp.x, lp.y, clamp(lp.s * 34, 4, 60), clamp(lp.s * 10, 2, 18), 0, 0, TAU); ctx.stroke();
        }
      }
    }
    ctx.fillStyle = '#8a6a3c'; ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s * 0.8);
    ctx.strokeStyle = '#5e4726'; ctx.lineWidth = Math.max(1, s * 0.08);
    ctx.strokeRect(p.x - s / 2, p.y - s / 2, s, s * 0.8);
    ctx.beginPath(); ctx.moveTo(p.x - s / 2, p.y - s / 2); ctx.lineTo(p.x + s / 2, p.y + s * 0.3);
    ctx.moveTo(p.x + s / 2, p.y - s / 2); ctx.lineTo(p.x - s / 2, p.y + s * 0.3); ctx.stroke();
    ctx.fillStyle = '#ff5a3c'; ctx.beginPath(); ctx.arc(p.x, p.y - s * 0.62, Math.max(1.4, s * 0.13), 0, TAU); ctx.fill();
  }
  for (const f of G.flares) {
    const p = project(f.x, f.z, f.alt);
    if (!p) continue;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const r = clamp(p.s * 90, 14, 190) * clamp(f.life / 4, 0.25, 1);
    const fg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    fg.addColorStop(0, 'rgba(255,120,60,0.85)'); fg.addColorStop(0.4, 'rgba(255,80,40,0.30)');
    fg.addColorStop(1, 'rgba(255,80,40,0)');
    ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#fff2d8'; ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, TAU); ctx.fill();
  }
  for (const s of G.splashes) {
    const p = project(s.x, s.z, s.alt);
    if (!p) continue;
    const rr = clamp(p.s * (14 + s.t * 90), 3, 190);
    ctx.strokeStyle = 'rgba(220,240,250,' + Math.max(0, 0.75 - s.t * 0.34).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rr, rr * 0.3, 0, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rr * 0.6, rr * 0.18, 0, 0, TAU); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(225,242,250,0.75)';
  for (const s of G.spray) {
    const p = project(s.x, s.z, Math.max(0, s.alt));
    if (!p) continue;
    ctx.globalAlpha = clamp(0.85 - s.t, 0, 0.85);
    ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 2.2, 1, 4.5), 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawStorms() {
  for (const s of G.storms) {
    const d = dist2d(camX, camZ, s.x, s.z);
    if (d > 7000) continue;
    const base = project(s.x, s.z, 420);
    if (!base) continue;
    const wdt = clamp(base.s * s.r * 1.7, 60, 1500);
    const hgt = wdt * 0.34;
    for (let i = 0; i < 9; i++) {
      const ox = Math.sin(i * 2.39 + s.r) * wdt * 0.36;
      const oy = Math.cos(i * 1.71) * hgt * 0.30;
      const rr = wdt * (0.20 + 0.09 * Math.sin(i * 3.3));
      const cg = ctx.createRadialGradient(base.x + ox, base.y + oy, rr * 0.1, base.x + ox, base.y + oy, rr);
      cg.addColorStop(0, 'rgba(24,32,48,0.92)'); cg.addColorStop(0.75, 'rgba(20,28,44,0.62)');
      cg.addColorStop(1, 'rgba(20,28,44,0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.ellipse(base.x + ox, base.y + oy, rr, rr * 0.52, 0, 0, TAU); ctx.fill();
    }
    // rain shaft
    const foot = project(s.x, s.z, 0);
    if (foot) {
      ctx.fillStyle = 'rgba(120,160,200,0.10)';
      ctx.beginPath();
      ctx.moveTo(base.x - wdt * 0.34, base.y + hgt * 0.3);
      ctx.lineTo(base.x + wdt * 0.34, base.y + hgt * 0.3);
      ctx.lineTo(foot.x + wdt * 0.42, foot.y);
      ctx.lineTo(foot.x - wdt * 0.42, foot.y);
      ctx.closePath(); ctx.fill();
    }
    if (G.flash > 0.25 && d < 3000) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(220,235,255,0.9)'; ctx.lineWidth = 2.4;
      ctx.beginPath();
      let lx = base.x + Math.sin(G.t * 13) * wdt * 0.2, ly = base.y + hgt * 0.3;
      ctx.moveTo(lx, ly);
      for (let i = 0; i < 5; i++) { lx += (Math.sin(i * 7.7 + G.t * 31) * 26); ly += hgt * 0.55; ctx.lineTo(lx, ly); }
      ctx.stroke(); ctx.restore();
    }
  }
  // rain streaks when inside a cell
  const inside = stormAt(P.x, P.z);
  if (inside > 0.12 && G.mode === 'fly') {
    ctx.strokeStyle = 'rgba(190,220,245,' + (0.14 + inside * 0.3).toFixed(3) + ')';
    ctx.lineWidth = 1.2; ctx.beginPath();
    for (let i = 0; i < 130 * inside; i++) {
      const rx = ((i * 173.3 + G.t * 640) % W), ry = ((i * 291.7 + G.t * 980) % H);
      ctx.moveTo(rx, ry); ctx.lineTo(rx - 7, ry + 22);
    }
    ctx.stroke();
  }
}
function drawSearchlight() {
  if (!P.searchlight || P.onWater && P.speed < 4) return;
  const ahead = P.onWater ? 260 : 420 + P.alt * 0.9;
  const tx = P.x + Math.sin(P.hdg) * ahead, tz = P.z + Math.cos(P.hdg) * ahead;
  const spot = project(tx, tz, terrainAt(tx, tz));
  const plane = planeScreenPos();
  if (!spot) return;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const grad = ctx.createLinearGradient(plane.x, plane.y, spot.x, spot.y);
  grad.addColorStop(0, 'rgba(255,244,200,0.30)'); grad.addColorStop(1, 'rgba(255,244,200,0.05)');
  ctx.fillStyle = grad;
  const sw = clamp(spot.s * 120, 26, 260);
  ctx.beginPath();
  ctx.moveTo(plane.x, plane.y + 8);
  ctx.lineTo(spot.x - sw, spot.y);
  ctx.lineTo(spot.x + sw, spot.y);
  ctx.closePath(); ctx.fill();
  const sg = ctx.createRadialGradient(spot.x, spot.y, 0, spot.x, spot.y, sw);
  sg.addColorStop(0, 'rgba(255,246,210,0.34)'); sg.addColorStop(1, 'rgba(255,246,210,0)');
  ctx.fillStyle = sg;
  ctx.beginPath(); ctx.ellipse(spot.x, spot.y, sw, sw * 0.3, 0, 0, TAU); ctx.fill();
  ctx.restore();
}
function planeScreenPos() {
  return { x: W / 2, y: H * (P.cam ? 0.66 : 0.62) + Math.sin(G.t * 1.7) * 3 };
}
function drawPlane() {
  const pos = planeScreenPos();
  const s = (P.cam ? 0.78 : 1.0) * clamp(H / 800, 0.7, 1.25);
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(P.roll * 0.82);
  ctx.scale(s, s * (1 - Math.abs(P.pitch) * 0.25));
  // wake shadow / reflection hint on water below
  if (P.alt < 160) {
    ctx.save(); ctx.rotate(-P.roll * 0.82);
    ctx.fillStyle = 'rgba(3,10,18,' + clamp(0.34 - P.alt / 520, 0.04, 0.34).toFixed(3) + ')';
    ctx.beginPath(); ctx.ellipse(0, 96 + P.alt * 0.35, 118, 17, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // tail fin + stabiliser
  ctx.fillStyle = '#b8352c';
  ctx.beginPath(); ctx.moveTo(-6, -34); ctx.lineTo(0, -86); ctx.lineTo(16, -84); ctx.lineTo(14, -30);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e8e2d4';
  ctx.fillRect(-2, -80, 15, 9);
  ctx.fillStyle = '#8e2a24';
  ctx.beginPath(); ctx.ellipse(0, -26, 74, 11, 0, 0, TAU); ctx.fill();
  // fuselage (seen from behind-above)
  const fg = ctx.createLinearGradient(-34, 0, 34, 0);
  fg.addColorStop(0, '#7e2a26'); fg.addColorStop(0.5, '#d8453a'); fg.addColorStop(1, '#7e2a26');
  ctx.fillStyle = fg;
  ctx.beginPath(); ctx.ellipse(0, 6, 33, 74, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#f2ead8';
  ctx.beginPath(); ctx.ellipse(0, 30, 27, 40, 0, 0, TAU); ctx.fill();
  // cabin glass with warm interior
  const cg = ctx.createLinearGradient(0, -34, 0, 6);
  cg.addColorStop(0, '#9fd4e8'); cg.addColorStop(1, '#274b63');
  ctx.fillStyle = cg;
  ctx.beginPath(); ctx.ellipse(0, -14, 21, 27, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,214,140,0.75)';
  ctx.beginPath(); ctx.ellipse(0, -6, 12, 10, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(20,30,40,0.65)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, -14, 21, 27, 0, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -40); ctx.lineTo(0, 12); ctx.stroke();
  // high wing
  const wg = ctx.createLinearGradient(-168, 0, 168, 0);
  wg.addColorStop(0, '#9c322b'); wg.addColorStop(0.5, '#e05246'); wg.addColorStop(1, '#9c322b');
  ctx.fillStyle = wg;
  ctx.beginPath();
  ctx.moveTo(-172, -6); ctx.lineTo(-30, -20); ctx.lineTo(30, -20); ctx.lineTo(172, -6);
  ctx.lineTo(166, 12); ctx.lineTo(28, 2); ctx.lineTo(-28, 2); ctx.lineTo(-166, 12);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f2ead8';
  ctx.fillRect(-172, -7, 34, 17); ctx.fillRect(138, -7, 34, 17);
  ctx.fillStyle = 'rgba(30,40,55,0.85)';
  ctx.font = '700 11px system-ui,sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('RESCUE', -86, 4); ctx.fillText('RESCUE', 86, 4);
  // wing struts
  ctx.strokeStyle = '#5d2320'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-24, 34); ctx.lineTo(-92, 2); ctx.moveTo(24, 34); ctx.lineTo(92, 2);
  ctx.moveTo(-24, 44); ctx.lineTo(-70, 6); ctx.moveTo(24, 44); ctx.lineTo(70, 6);
  ctx.stroke();
  // twin floats on struts
  for (const side of [-1, 1]) {
    ctx.strokeStyle = '#4c4c52'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(side * 16, 40); ctx.lineTo(side * 56, 84);
    ctx.moveTo(side * 16, 62); ctx.lineTo(side * 56, 92);
    ctx.stroke();
    const fl = ctx.createLinearGradient(side * 40, 0, side * 72, 0);
    fl.addColorStop(0, '#8e2a24'); fl.addColorStop(0.5, '#e8e2d4'); fl.addColorStop(1, '#8e2a24');
    ctx.fillStyle = fl;
    ctx.beginPath(); ctx.ellipse(side * 56, 98, 15, 52, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#c23b3b';
    ctx.beginPath(); ctx.ellipse(side * 56, 62, 13, 14, 0, 0, TAU); ctx.fill();
  }
  // prop blur at nose (top of frame = ahead)
  ctx.save(); ctx.translate(0, -58);
  ctx.fillStyle = 'rgba(210,225,240,' + (0.10 + P.throttle * 0.13).toFixed(3) + ')';
  ctx.beginPath(); ctx.ellipse(0, 0, 62, 13, Math.sin(P.prop) * 0.16, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(230,240,250,0.35)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, 0, 62, 13, Math.sin(P.prop) * 0.16, 0, TAU); ctx.stroke();
  ctx.fillStyle = '#2c2c30'; ctx.beginPath(); ctx.arc(0, 0, 8, 0, TAU); ctx.fill();
  ctx.restore();
  // nav lights + strobe
  const strobe = (G.t % 1.1) < 0.07;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const nav = (x, y, col, r) => {
    const ng = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
    ng.addColorStop(0, col); ng.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ng; ctx.beginPath(); ctx.arc(x, y, r * 4, 0, TAU); ctx.fill();
  };
  nav(-170, 2, 'rgba(255,60,60,0.95)', 4);
  nav(170, 2, 'rgba(60,255,130,0.95)', 4);
  if (strobe) nav(0, -86, 'rgba(255,255,255,1)', 6);
  nav(0, 76, 'rgba(255,240,200,0.8)', 3);
  ctx.restore();
  // exhaust shimmer
  if (P.throttle > 0.55 && !P.onWater) {
    ctx.strokeStyle = 'rgba(200,220,240,0.16)'; ctx.lineWidth = 3;
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(side * 20, 66);
      ctx.quadraticCurveTo(side * 30, 120, side * 44 + Math.sin(G.t * 9 + side) * 6, 178);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/* ---------------- HUD ---------------- */
function panel(x, y, w, h, alpha) {
  ctx.fillStyle = 'rgba(5,14,24,' + (alpha || 0.62) + ')';
  ctx.strokeStyle = 'rgba(120,200,235,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 9); ctx.fill(); ctx.stroke();
}
function bar(x, y, w, frac, col, label, valText) {
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 9, 4); ctx.fill();
  ctx.fillStyle = col;
  if (frac > 0.01) { ctx.beginPath(); ctx.roundRect(x, y, w * clamp(frac, 0, 1), 9, 4); ctx.fill(); }
  ctx.fillStyle = '#cfe6f5'; ctx.font = '700 10.5px system-ui,sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 4);
  ctx.textAlign = 'right'; ctx.fillText(valText, x + w, y - 4);
}
function drawHUD() {
  const hdgDeg = ((P.hdg * 180 / Math.PI) % 360 + 360) % 360;
  // compass tape
  const cw = Math.min(560, W * 0.52), cx = W / 2 - cw / 2;
  panel(cx, 12, cw, 44);
  ctx.save(); ctx.beginPath(); ctx.rect(cx + 4, 14, cw - 8, 40); ctx.clip();
  ctx.font = '700 13px system-ui,sans-serif'; ctx.textAlign = 'center';
  const pxPerDeg = cw / 110;
  for (let d = -70; d <= 70; d += 5) {
    const deg = Math.round((hdgDeg + d) / 5) * 5;
    const x = W / 2 + (deg - hdgDeg) * pxPerDeg;
    const norm = ((deg % 360) + 360) % 360;
    ctx.strokeStyle = 'rgba(190,225,250,0.75)'; ctx.lineWidth = norm % 30 === 0 ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(x, 44); ctx.lineTo(x, norm % 30 === 0 ? 34 : 39); ctx.stroke();
    if (norm % 30 === 0 && x > cx + 16 && x < cx + cw - 16) {
      const names = { 0: 'N', 30: 'NE', 60: 'NE', 90: 'E', 120: 'SE', 150: 'SE', 180: 'S', 210: 'SW', 240: 'SW', 270: 'W', 300: 'NW', 330: 'NW' };
      ctx.fillStyle = norm === 0 ? '#ffd166' : '#dceefb';
      ctx.fillText(names[norm] || String(norm), x, 30);
    }
  }
  // beacon bug on compass
  const job = curJob();
  if (job) {
    const brg = Math.atan2(job.x - P.x, job.z - P.z);
    const rel = angDiff(brg, P.hdg) * 180 / Math.PI;
    if (Math.abs(rel) < 55) {
      const x = W / 2 + rel * pxPerDeg;
      ctx.fillStyle = job.type === 'drop' ? '#ffb042' : '#ff6b6b';
      ctx.beginPath(); ctx.moveTo(x, 50); ctx.lineTo(x - 7, 40); ctx.lineTo(x + 7, 40); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.moveTo(W / 2, 58); ctx.lineTo(W / 2 - 8, 47); ctx.lineTo(W / 2 + 8, 47); ctx.closePath(); ctx.fill();
  ctx.font = '800 15px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
  ctx.fillText(String(Math.round(hdgDeg)).padStart(3, '0') + '°', W / 2, 76);

  // left instrument stack
  panel(14, 96, 168, 196);
  ctx.textAlign = 'left'; ctx.fillStyle = '#8fc7e8'; ctx.font = '700 10.5px system-ui,sans-serif';
  ctx.fillText('AIRSPEED', 26, 118); ctx.fillText('ALTITUDE', 26, 166); ctx.fillText('VERT SPEED', 26, 214);
  ctx.fillStyle = '#ffffff'; ctx.font = '800 30px system-ui,sans-serif';
  ctx.fillText(Math.round(P.speed) + '', 26, 150);
  ctx.fillText(Math.round(P.alt * 3.28) + '', 26, 198);
  ctx.font = '800 22px system-ui,sans-serif';
  ctx.fillText((P.vs >= 0 ? '+' : '') + Math.round(P.vs * 197) + '', 26, 240);
  ctx.fillStyle = '#8fc7e8'; ctx.font = '700 12px system-ui,sans-serif';
  ctx.fillText('kt', 104, 150); ctx.fillText('ft', 118, 198); ctx.fillText('ft/min', 104, 240);
  ctx.fillStyle = P.onWater ? '#7df0c0' : '#ffd166'; ctx.font = '800 13px system-ui,sans-serif';
  ctx.fillText(P.onWater ? 'ON THE WATER' : 'AIRBORNE', 26, 268);
  // artificial horizon mini
  ctx.save();
  ctx.beginPath(); ctx.arc(146, 130, 24, 0, TAU); ctx.clip();
  ctx.translate(146, 130); ctx.rotate(-P.roll * 0.8);
  ctx.fillStyle = '#1d4e6e'; ctx.fillRect(-30, -30 + P.pitch * 44, 60, 30);
  ctx.fillStyle = '#123524'; ctx.fillRect(-30, P.pitch * 44, 60, 34);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-30, P.pitch * 44); ctx.lineTo(30, P.pitch * 44); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(140,210,245,0.6)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(146, 130, 24, 0, TAU); ctx.stroke();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(130, 130); ctx.lineTo(142, 130); ctx.moveTo(150, 130); ctx.lineTo(162, 130); ctx.stroke();

  // right: objective + minimap
  const rx = W - 232;
  panel(rx, 96, 218, 118);
  ctx.textAlign = 'left'; ctx.fillStyle = '#8fc7e8'; ctx.font = '700 10.5px system-ui,sans-serif';
  ctx.fillText(SHIFTS[G.shift].name.toUpperCase(), rx + 12, 116);
  ctx.fillStyle = '#fff'; ctx.font = '800 19px system-ui,sans-serif';
  ctx.fillText('⏱ ' + fmtTime(G.timeLeft), rx + 12, 142);
  ctx.font = '800 15px system-ui,sans-serif'; ctx.fillStyle = '#ffd166';
  ctx.fillText('Score ' + G.score, rx + 118, 142);
  ctx.font = '600 12.5px system-ui,sans-serif'; ctx.fillStyle = '#dceefb';
  if (job) {
    const d = dist2d(P.x, P.z, job.x, job.z);
    const brg = ((Math.atan2(job.x - P.x, job.z - P.z) * 180 / Math.PI) + 360) % 360;
    wrapText((job.type === 'drop' ? '📦 ' : '🛟 ') + job.label, rx + 12, 164, 194, 16);
    ctx.fillStyle = '#9fe8c8'; ctx.font = '800 14px system-ui,sans-serif';
    ctx.fillText('Beacon ' + (d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m') +
      ' · brg ' + String(Math.round(brg)).padStart(3, '0') + '°', rx + 12, 202);
  } else {
    ctx.fillText('All beacons answered.', rx + 12, 168);
  }
  drawMinimap(rx + 109, 330, 104);

  // bottom bars
  panel(14, H - 108, 300, 94);
  bar(28, H - 74, 272, P.throttle, '#ffd166', 'THROTTLE  (Shift / Ctrl)', Math.round(P.throttle * 100) + '%');
  bar(28, H - 44, 128, P.fuel / 100, P.fuel < 22 ? '#ff6b6b' : '#5ad08a', 'FUEL', Math.round(P.fuel) + '%');
  bar(172, H - 44, 128, P.hull / 100, P.hull < 35 ? '#ff6b6b' : '#6ec3ff', 'HULL', Math.round(P.hull) + '%');
  // status chips bottom right
  panel(W - 300, H - 108, 286, 94);
  ctx.textAlign = 'left'; ctx.font = '700 13px system-ui,sans-serif'; ctx.fillStyle = '#dceefb';
  ctx.fillText('🛟 Aboard: ' + G.aboard + '    Delivered: ' + G.delivered, W - 284, H - 78);
  ctx.fillText('📦 Crates dropped: ' + G.cratesUsed + '    Jobs: ' + G.jobIdx + '/' + G.jobs.length, W - 284, H - 54);
  ctx.fillStyle = '#8fc7e8'; ctx.font = '600 11.5px system-ui,sans-serif';
  ctx.fillText('SPACE crate · F flare · L light · C camera · P pause', W - 284, H - 30);

  drawWarnings(job);
  if (G.msgT > 0 && G.msg) {
    ctx.globalAlpha = clamp(G.msgT / 0.7, 0, 1);
    ctx.textAlign = 'center';
    ctx.font = '800 27px system-ui,sans-serif';
    ctx.fillStyle = 'rgba(3,10,18,0.55)';
    const tw = Math.max(ctx.measureText(G.msg).width, ctx.measureText(G.subMsg).width * 0.72) + 44;
    ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2, H * 0.185, tw, G.subMsg ? 66 : 44, 12); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillText(G.msg, W / 2, H * 0.185 + 32);
    if (G.subMsg) { ctx.font = '600 14.5px system-ui,sans-serif'; ctx.fillStyle = '#bfe3f7'; ctx.fillText(G.subMsg, W / 2, H * 0.185 + 55); }
    ctx.globalAlpha = 1;
  }
}
function wrapText(text, x, y, maxW, lh) {
  const words = text.split(' '); let line = '', yy = y;
  for (const w of words) {
    if (ctx.measureText(line + w).width > maxW && line) { ctx.fillText(line, x, yy); yy += lh; line = ''; }
    line += w + ' ';
  }
  if (line) ctx.fillText(line.trim(), x, yy);
  return yy;
}
function drawWarnings(job) {
  const warns = [];
  if (G.mode === 'fly') {
    if (!P.onWater && P.speed < 58) warns.push(['STALL — nose down, add power', '#ff6b6b']);
    if (P.fuel < 22) warns.push(['LOW FUEL — harbour dock refuels you', '#ffb042']);
    if (P.hull < 35) warns.push(['HULL CRITICAL — dock repairs floats', '#ff6b6b']);
    const storm = stormAt(P.x, P.z);
    if (storm > 0.18) warns.push(['STORM CELL — turbulence, drift', '#c9a7ff']);
    if (job && job.type === 'drop' && !P.onWater) {
      const d = dist2d(P.x, P.z, job.x, job.z);
      if (d < 900 && (P.alt > 330 || P.speed > 108)) warns.push(['TOO ' + (P.alt > 330 ? 'HIGH' : 'FAST') + ' TO DROP — aim under 1,080 ft, under 108 kt', '#ffb042']);
      else if (d < 900) warns.push(['DROP WINDOW GOOD — SPACE when the ring is under you', '#7df0c0']);
    }
    if (job && job.type === 'pickup' && !P.onWater && dist2d(P.x, P.z, job.x, job.z) < 700)
      warns.push(['LAND ON THE WATER — gentle sink, under 118 kt', '#7dd7f0']);
    if (!P.onWater && P.alt < terrainAt(P.x, P.z) + 55 && terrainAt(P.x, P.z) > 8)
      warns.push(['TERRAIN — climb!', '#ff6b6b']);
  }
  ctx.textAlign = 'center'; ctx.font = '800 15px system-ui,sans-serif';
  warns.slice(0, 2).forEach((w, i) => {
    const y = H * 0.135 + i * 26;
    ctx.fillStyle = 'rgba(30,6,6,0.55)';
    const tw = ctx.measureText(w[0]).width + 30;
    ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2, y - 17, tw, 24, 7); ctx.fill();
    ctx.fillStyle = w[1]; ctx.fillText(w[0], W / 2, y);
  });
}
function drawMinimap(cx, cy, r) {
  panel(cx - r - 8, cy - r - 8, (r + 8) * 2, (r + 8) * 2, 0.55);
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
  ctx.fillStyle = '#0a2438'; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  const scale = r / 4600;
  for (const isle of islands) {
    ctx.fillStyle = isle.harbour ? '#2e6b52' : '#1e4a3c';
    ctx.beginPath();
    ctx.ellipse(cx + isle.x * scale, cy - isle.z * scale, Math.max(2.5, isle.r * scale), Math.max(2, isle.r * scale * 0.85), 0, 0, TAU);
    ctx.fill();
  }
  // storms
  for (const s of G.storms) {
    ctx.fillStyle = 'rgba(150,130,220,0.30)';
    ctx.beginPath(); ctx.arc(cx + s.x * scale, cy - s.z * scale, s.r * scale, 0, TAU); ctx.fill();
  }
  // dock
  ctx.fillStyle = '#7df0c0';
  ctx.beginPath(); ctx.arc(cx + DOCK.x * scale, cy - DOCK.z * scale, 3.4, 0, TAU); ctx.fill();
  // jobs
  G.jobs.forEach((j, i) => {
    if (j.done) return;
    const active = i === G.jobIdx;
    ctx.fillStyle = j.type === 'drop' ? '#ffb042' : '#ff6b6b';
    const jx = cx + j.x * scale, jy = cy - j.z * scale;
    ctx.beginPath(); ctx.arc(jx, jy, active ? 4.6 + Math.sin(G.t * 5) * 1.2 : 3, 0, TAU); ctx.fill();
    if (active) { ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(jx, jy, 8, 0, TAU); ctx.stroke(); }
  });
  // plane arrow
  const px = cx + P.x * scale, py = cy - P.z * scale;
  ctx.save(); ctx.translate(px, py); ctx.rotate(P.hdg);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6);
  ctx.closePath(); ctx.fill(); ctx.restore();
  ctx.restore();
  ctx.strokeStyle = 'rgba(120,200,235,0.5)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
  ctx.fillStyle = '#ffd166'; ctx.font = '800 12px system-ui,sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('N', cx, cy - r + 14);
}

/* ---------------- screens ---------------- */
function centrePanel(w, h) {
  const x = W / 2 - w / 2, y = H / 2 - h / 2;
  ctx.fillStyle = 'rgba(4,12,22,0.78)';
  ctx.strokeStyle = 'rgba(110,230,190,0.45)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 18); ctx.fill(); ctx.stroke();
  return { x, y };
}
function drawTitle() {
  const p = centrePanel(Math.min(780, W * 0.92), Math.min(560, H * 0.92));
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7df0c0'; ctx.font = '700 15px system-ui,sans-serif';
  ctx.fillText('✦  POLAR NIGHT RESCUE SERVICE  ✦', W / 2, p.y + 46);
  ctx.fillStyle = '#ffffff'; ctx.font = '900 54px system-ui,sans-serif';
  ctx.fillText('AURORA RESCUE', W / 2, p.y + 102);
  ctx.fillStyle = '#ffd166'; ctx.font = '800 21px system-ui,sans-serif';
  ctx.fillText('— Night Seaplane —', W / 2, p.y + 134);
  ctx.fillStyle = '#dceefb'; ctx.font = '600 15.5px system-ui,sans-serif';
  const lines = [
    'Distress beacons are blinking across the archipelago.',
    'Drop supply crates by parachute on a low, slow pass —',
    'or splash down beside a raft and taxi the survivors aboard.',
    'Mind your fuel, your hull, and the storm cells. The harbour',
    'dock refuels, repairs, and takes your passengers.',
  ];
  lines.forEach((l, i) => ctx.fillText(l, W / 2, p.y + 172 + i * 23));
  ctx.textAlign = 'left'; ctx.font = '600 14.5px system-ui,sans-serif'; ctx.fillStyle = '#bfe3f7';
  const controls = [
    ['↑ ↓ / W S', 'climb / descend'], ['← → / A D · mouse', 'bank & turn'],
    ['Shift / Ctrl', 'throttle up / down'], ['SPACE', 'drop supply crate'],
    ['F', 'drop flare'], ['L', 'searchlight'], ['C', 'camera'],
    ['P', 'pause'], ['R', 'restart shift'], ['M', 'mute'],
  ];
  const colX = [W / 2 - 330, W / 2 + 26];
  controls.forEach((c, i) => {
    const x = colX[i % 2], y = p.y + 308 + Math.floor(i / 2) * 25;
    ctx.fillStyle = '#ffd166'; ctx.font = '800 13.5px system-ui,sans-serif'; ctx.fillText(c[0], x, y);
    ctx.fillStyle = '#dceefb'; ctx.font = '600 13.5px system-ui,sans-serif'; ctx.fillText(c[1], x + 132, y);
  });
  ctx.textAlign = 'center';
  const blink = 0.65 + 0.35 * Math.sin(G.t * 4);
  ctx.fillStyle = 'rgba(125,240,192,' + blink.toFixed(3) + ')';
  ctx.font = '900 22px system-ui,sans-serif';
  ctx.fillText('Press ENTER to start Shift 1', W / 2, p.y + 512);
}
function drawEndScreen() {
  const p = centrePanel(Math.min(680, W * 0.92), 400);
  ctx.textAlign = 'center';
  let title = '', sub = '', cta = '';
  if (G.mode === 'pause') { title = 'PAUSED'; sub = 'The aurora waits for no one. Well — just this once.'; cta = 'P to resume · R to restart shift'; }
  if (G.mode === 'shiftDone') { title = 'SHIFT COMPLETE ✓'; sub = SHIFTS[G.shift].name + ' — every beacon answered.'; cta = 'ENTER for ' + SHIFTS[G.shift + 1].name; }
  if (G.mode === 'win') { title = 'ALL SHIFTS FLOWN 🏆'; sub = 'Every beacon answered under the aurora. The harbour lights stay on for you.'; cta = 'ENTER to return to the title'; }
  if (G.mode === 'lose') { title = 'SHIFT OVER'; sub = G.subMsg || 'The clock beat you this time.'; cta = 'R to fly the shift again · ENTER for title'; }
  if (G.mode === 'crash') { title = 'SEAPLANE DOWN'; sub = G.subMsg || 'The rescue boat is already on its way.'; cta = 'R to fly the shift again · ENTER for title'; }
  ctx.fillStyle = '#ffffff'; ctx.font = '900 40px system-ui,sans-serif';
  ctx.fillText(title, W / 2, p.y + 84);
  ctx.fillStyle = '#dceefb'; ctx.font = '600 15.5px system-ui,sans-serif';
  wrapText(sub, W / 2 - 290, p.y + 126, 580, 22);
  ctx.font = '700 17px system-ui,sans-serif'; ctx.fillStyle = '#ffd166';
  const stats = [
    'Score: ' + G.score,
    'Survivors rescued: ' + G.rescued + '   ·   Delivered to harbour: ' + G.delivered,
    'Crates dropped: ' + G.cratesUsed + '   ·   Hull: ' + Math.max(0, Math.round(P.hull)) + '%   ·   Fuel: ' + Math.round(P.fuel) + '%',
  ];
  stats.forEach((s, i) => ctx.fillText(s, W / 2, p.y + 206 + i * 32));
  ctx.fillStyle = '#7df0c0'; ctx.font = '900 19px system-ui,sans-serif';
  ctx.fillText(cta, W / 2, p.y + 348);
}

/* ---------------- render orchestration ---------------- */
function render() {
  setupCamera();
  ctx.save();
  if (G.shake > 0) ctx.translate((Math.random() - 0.5) * G.shake * 16, (Math.random() - 0.5) * G.shake * 12);
  drawSky();
  drawSea();
  // islands far-to-near
  const sorted = [...islands].sort((a, b) =>
    dist2d(camX, camZ, b.x, b.z) - dist2d(camX, camZ, a.x, a.z));
  for (const isle of sorted) drawIsland(isle);
  // upcoming beacons faint, active bright
  G.jobs.forEach((j, i) => { if (!j.done && i !== G.jobIdx) drawBeacon(j, false); });
  const job = curJob();
  if (job && G.mode !== 'title') drawBeacon(job, true);
  drawCratesAndFlares();
  drawStorms();
  drawSearchlight();
  if (G.mode !== 'crash') drawPlane();
  ctx.restore();
  if (G.flash > 0) { ctx.fillStyle = 'rgba(210,230,255,' + (G.flash * 0.35).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
  // vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,10,0.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if (G.mode === 'title') drawTitle();
  else {
    drawHUD();
    if (G.mode !== 'fly') drawEndScreen();
  }
}

/* ---------------- screenshot staging ---------------- */
function stageTitle() {
  G.mode = 'title'; G.shift = 0; G.jobs = SHIFTS[0].jobs.map(j => ({ ...j, done: false, bob: 1 }));
  G.jobIdx = 0; G.storms = [{ x: -2600, z: 2400, r: 800, vx: 0, vz: 0, bolt: 9 }];
  G.crates = []; G.flares = []; G.aboard = 0; G.score = 0; G.timeLeft = SHIFTS[0].time;
  P.x = 820; P.z = -1150; P.alt = 300; P.speed = 98; P.throttle = 0.64;
  P.hdg = Math.atan2(1500 - P.x, 900 - P.z); P.roll = -0.18; P.pitch = 0.03;
  P.onWater = false; P.searchlight = false; P.fuel = 100; P.hull = 100;
}
function stageShot(name) {
  startShift(0, false);
  G.msgT = 0;
  if (name === 'start') { stageTitle(); }
  else if (name === 'play') {
    // banking toward the Gull Rock drop beacon, searchlight on the water
    P.x = 620; P.z = -260; P.alt = 330; P.speed = 104; P.throttle = 0.7;
    P.hdg = Math.atan2(1500 - P.x, 900 - P.z) - 0.24; P.roll = 0.34; P.pitch = 0.05;
    P.fuel = 86; G.score = 420;
  } else if (name === 'drop') {
    // low slow pass, crate already falling toward the camp
    P.x = 1180; P.z = 560; P.alt = 150; P.speed = 82; P.throttle = 0.5;
    P.hdg = Math.atan2(1500 - P.x, 900 - P.z); P.roll = -0.12; P.pitch = -0.04;
    G.cratesUsed = 1; G.crates = [{ x: 1490, z: 640, alt: 86, vx: 16, vz: 17, va: -7.5, landed: false, sway: 1.2 }];
    G.flares = [{ x: 1405, z: 560, alt: 60, life: 10 }];
    G.score = 420; P.fuel = 78;
  } else if (name === 'land') {
    // on the water taxiing toward the harbour dock lamps, survivors aboard
    G.jobIdx = 1; G.aboard = 2; G.rescued = 2; G.score = 1180;
    P.x = 905; P.z = -180; P.alt = 0; P.speed = 26; P.throttle = 0.34;
    P.hdg = Math.atan2(DOCK.x - P.x, DOCK.z - P.z); P.roll = 0.03; P.pitch = 0.02;
    P.onWater = true; P.fuel = 54; P.hull = 88;
    for (let i = 0; i < 26; i++) {
      G.spray.push({ x: P.x - Math.sin(P.hdg) * (10 + i * 2.4) + (rng() - 0.5) * 14,
        z: P.z - Math.cos(P.hdg) * (10 + i * 2.4) + (rng() - 0.5) * 14,
        alt: 1 + rng() * 7, vx: 0, vz: 0, va: 3, t: rng() * 0.5 });
    }
  }
  G.t = 12.5;               // fixed aurora/strobe phase for stills
}

/* ---------------- main loop ---------------- */
let last = performance.now(), statusTick = 0;
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (SHOT) { G.t += dt; if (G.msgT > 0) G.msgT -= dt; }
  else if (G.mode !== 'pause') update(dt);
  render();
  statusTick -= dt;
  if (statusTick <= 0) {
    statusTick = 0.2;
    const job = curJob();
    statusEl.textContent = 'mode=' + G.mode + ' shift=' + (G.shift + 1) +
      ' alt=' + Math.round(P.alt * 3.28) + 'ft speed=' + Math.round(P.speed) + 'kt' +
      ' hdg=' + Math.round(((P.hdg * 180 / Math.PI) % 360 + 360) % 360) +
      ' fuel=' + Math.round(P.fuel) + ' hull=' + Math.round(P.hull) +
      ' water=' + P.onWater + ' score=' + G.score + ' aboard=' + G.aboard +
      ' job=' + (job ? job.type + '@' + Math.round(dist2d(P.x, P.z, job.x, job.z)) + 'm' : 'none') +
      ' crates=' + G.crates.length + ' time=' + fmtTime(G.timeLeft);
  }
  requestAnimationFrame(frame);
}
if (SHOT) stageShot(SHOT); else stageTitle();
requestAnimationFrame(frame);
