import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Synth } from '../synth.js';
import { Firing, buildKiln, IronFlowers, Mark, HITS } from './scene.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = Math.min(innerWidth, innerHeight) < 600 || matchMedia('(pointer: coarse)').matches;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('scene'), antialias: false, powerPreference: 'high-performance' });
} catch (e) {
  document.querySelector('.fallback').hidden = false;
  $('start').hidden = true;
  throw e;
}
renderer.toneMapping = THREE.NeutralToneMapping;
let pixelRatio = Math.min(devicePixelRatio, 2);

const color = (hex) => new THREE.Color(hex);
const GLAZES = [
  { name: '天青', a: '#a9cdc9', b: '#7fb0b1', d: '#d9ebe4', ink: '#33261d', sky: '#8fb9bf', ground: '#e6eee8' },
  { name: '月白', a: '#e9eee9', b: '#cfdde0', d: '#f8f6ec', ink: '#1f4a8c', sky: '#a9bfca', ground: '#eceff0' },
  { name: '霁红', a: '#a3141c', b: '#6d0a14', d: '#d2483c', ink: '#f0c98a', sky: '#9fbfbd', ground: '#eaf0ea' },
  { name: '玫瑰紫', a: '#8a4f9e', b: '#4d74b8', d: '#e39bb4', ink: '#2a1430', sky: '#a3bfc8', ground: '#edf1ee' },
  { name: '乌金釉', a: '#15171a', b: '#2b2320', d: '#8a5a26', ink: '#e6b566', sky: '#a5bdb6', ground: '#ecefe6' },
];
const U = {
  uTex: { value: null }, uMark: { value: null }, uC: { value: new THREE.Vector2() }, uR: { value: 0.27 }, uAspect: { value: 1 }, uPx: { value: 0.001 },
  uTime: { value: 0 }, uHeat: { value: 0.5 }, uDay: { value: 0 }, uBoost: { value: 0 }, uDone: { value: 0 }, uFresh: { value: 0 }, uFlash: { value: 0 },
  uInv: { value: new THREE.Matrix3() }, uHit: { value: Array.from({ length: HITS }, () => new THREE.Vector4()) },
  uA: { value: color('#fff') }, uB: { value: color('#fff') }, uD: { value: color('#fff') }, uInk: { value: color('#000') }, uSky: { value: color('#fff') }, uGround: { value: color('#fff') },
};
const camera = new THREE.Camera(), scene = new THREE.Scene();
const firing = new Firing(renderer, small ? 2048 : 4096);
const mark = new Mark();
const iron = new IronFlowers(U, small ? 9 : 12, small ? 1100 : 2400);
U.uTex.value = firing.target.texture;
U.uMark.value = mark.texture;
scene.add(buildKiln(U), iron.group);

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.5, 0.75, 0.85);
composer.addPass(bloom);
composer.addPass(new OutputPass());

let glazeAt = 0;
function setGlaze(i, now) {
  glazeAt = i % GLAZES.length;
  const g = GLAZES[glazeAt];
  aim = { uA: color(g.a), uB: color(g.b), uD: color(g.d), uInk: color(g.ink), uSky: color(g.sky), uGround: color(g.ground) };
  if (now) for (const k in aim) U[k].value.copy(aim[k]);
}
let aim = {};
// 窑变无双：每次开窑的纹路和釉色都不一样
function newFiring() {
  firing.bake(1 + Math.random() * 60);
  setGlaze(Math.floor(Math.random() * GLAZES.length), true);
  mend();
}
function mend() {
  for (const h of U.uHit.value) h.w = 0;
  cracks = 0; U.uDone.value = 0; finished = false;
}
let cracks = 0, finished = false;

function resize() {
  const w = innerWidth, h = innerHeight, tall = w < h;
  const r = tall ? Math.min(0.37 * w, 0.23 * h) : Math.min(0.29 * h, 0.2 * w), cy = tall ? 0.42 : 0.455;
  U.uAspect.value = w / h;
  U.uR.value = r / h;
  U.uC.value.set(0, 0.5 - cy);
  const s = document.documentElement.style;
  s.setProperty('--cx', w / 2 + 'px'); s.setProperty('--cy', cy * h + 'px'); s.setProperty('--r', r + 'px');
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(w, h);
  U.uPx.value = Math.max(tall || h < 500 ? 0.62 : 0.95, 0.6 / pixelRatio) / h;
}

// ---- 时间：z 是距离零点的秒数，零点前为负。预演和重温只是把时钟拨一下 ----
const MIDNIGHT = new Date(2027, 0, 1).getTime();
const REPLAY = -11.4, SHOW_END = 90;
let offset = 0, waitingLate = Date.now() >= MIDNIGHT, started = false;
const isPast = () => Date.now() >= MIDNIGHT;
const clock = () => (Date.now() + offset - MIDNIGHT) / 1000;
const pad = (n) => String(n).padStart(2, '0');

// ---- 声音：乐曲用媒体元素播放，iPhone 静音模式下也能响；敲瓷和报时用 Web Audio ----
const player = new Audio();
player.setAttribute('playsinline', '');
const tracks = { vigil: 'music/vigil.m4a', midnight: 'music/midnight.m4a' };
let playing = false, track = '', fx = null;
const audible = () => playing && !player.paused;
function showPlaying() { $('play').textContent = audible() ? '暂停音乐' : '播放音乐'; }
for (const type of ['play', 'playing', 'pause']) player.addEventListener(type, showPlaying);
player.addEventListener('ended', () => playTrack('vigil'));
player.addEventListener('playing', preload);
function playTrack(name) {
  track = name;
  player.src = tracks[name];
  player.loop = name === 'vigil';
  if (playing) player.play().catch(showPlaying);
}
// 守夜曲响起后再预下载零点那首，免得两边抢带宽
let preloaded = false;
function preload() {
  if (preloaded) return;
  preloaded = true;
  fetch(tracks.midnight).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b) tracks.midnight = URL.createObjectURL(new Blob([b], { type: 'audio/mp4' })); }).catch(() => {});
}
function wake(e) {
  if (!playing || e?.target.closest?.('#play')) return;
  if (player.paused) player.play().catch(showPlaying);
  if (fx?.ctx.state !== 'running') fx?.ctx.resume().catch(() => {});
}
for (const type of ['touchend', 'click', 'keydown']) document.addEventListener(type, wake, true);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) wake();
  else if (matchMedia('(pointer: coarse)').matches && playing) player.pause();
});
const canSound = () => audible() && fx?.ctx.state === 'running';
function tick(n) {
  if (!canSound()) return;
  const at = fx.ctx.currentTime;
  fx.tone('sine', n <= 3 ? 98 : 73, at, 0.42, 0.004, 0.4, fx.master);
  fx.tone('triangle', n <= 3 ? 880 : 660, at, 0.09, 0.003, 0.22, fx.bus);
}
// 开片声：釉面收缩时一串细碎的“叮”，取五声音阶，和乐曲同调
const CHIME = [89, 91, 93, 96, 98, 101, 103, 105];
function tinkle(n = 6) {
  if (!canSound()) return;
  for (let i = 0; i < n; i++) {
    const at = fx.ctx.currentTime + i * 0.07 + Math.random() * 0.09, f = 440 * 2 ** ((CHIME[Math.floor(Math.random() * CHIME.length)] - 69) / 12);
    fx.tone('sine', f, at, 0.05 * (1 - (i / n) * 0.6), 0.002, 0.7, fx.bus);
    fx.tone('sine', f * 2.76, at, 0.018, 0.001, 0.16, fx.bus);
  }
}
const roar = () => { if (canSound()) fx.firework(); };

// ---- 打铁花 ----
const half = () => U.uAspect.value / 2;
const reach = () => (U.uAspect.value < 1 ? 0.62 : 1);
function forge(x, y, opts = {}) { iron.throw(x, y, { ...opts, power: (opts.power ?? 1) * reach() }); }
let nextThrow = 0;
function show(z, time) {
  if (z < 0 || z > 21 || time < nextThrow) return;
  const { x, y } = U.uC.value;
  if (z < 0.6) { forge(x, y, { power: 1.5 }); forge(x, y, { power: 0.9 }); roar(); }
  else {
    const side = (Math.random() * 2 - 1) * half() * 0.85;
    forge(side, -0.36 + Math.random() * 0.2, { spread: 2.3, power: 1.15 + Math.random() * 0.45 });
    if (Math.random() > 0.35) roar();
  }
  nextThrow = time + (calm ? 1.6 : z < 9 ? 0.42 : 0.8);
}

// ---- 月亮：拖动转，点一下开片 ----
let yaw = 0.4, pitch = 0.12, spin = 0.07, vPitch = 0, turnTo = null;
const m4 = new THREE.Matrix4(), my = new THREE.Matrix4();
function pose() {
  m4.makeRotationX(pitch).multiply(my.makeRotationY(yaw)).transpose();
  U.uInv.value.setFromMatrix4(m4);
}
function onMoon(e) {
  const h = innerHeight, x = ((e.clientX - innerWidth / 2) / h - U.uC.value.x) / U.uR.value, y = (0.5 - e.clientY / h - U.uC.value.y) / U.uR.value;
  const rr = x * x + y * y;
  return rr < 1 ? new THREE.Vector3(x, y, Math.sqrt(1 - rr)) : null;
}
function crack(view, max = 0.75) {
  const h = U.uHit.value[cracks % HITS];
  h.copy(view.clone().applyMatrix3(U.uInv.value)); h.w = 0.02;
  h.max = max + Math.random() * 0.25;
  cracks++;
  U.uFresh.value = 1;
  tinkle();
  if (cracks === 8 && !finished) finish();
}
function finish() {
  finished = true;
  setTimeout(() => {
    for (const h of U.uHit.value) { if (!h.w) h.set(0, 1, 0, 0.02); h.max = 2.4; }
    U.uDone.value = 1.3; spin = 1.1;
    tinkle(16);
    say('金丝铁线，开片已成');
  }, 700);
}
// 回窑重烧：裂纹抹平，月亮扶正
function upright() { mend(); turnTo = { yaw, pitch: 0.12, then: true }; }
let grab = null;
$('scene').addEventListener('pointerdown', (e) => {
  grab = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
  $('scene').setPointerCapture(e.pointerId);
});
$('scene').addEventListener('pointermove', (e) => {
  if (!grab || grab.id !== e.pointerId) return;
  const dx = e.clientX - grab.x, dy = e.clientY - grab.y, k = 1 / (U.uR.value * innerHeight);
  grab.moved += Math.abs(dx) + Math.abs(dy);
  if (grab.moved < 7) return;
  turnTo = null;
  yaw += dx * k; pitch = Math.min(Math.max(pitch + dy * k, -1.57), 1.57);
  spin = Math.min(Math.max(dx * k * 40, -5), 5); vPitch = 0;
  grab.x = e.clientX; grab.y = e.clientY;
});
const release = (e) => {
  if (!grab || grab.id !== e.pointerId) return;
  const tap = grab.moved < 7;
  grab = null;
  // 翻到底面附近就吸过去，让底款端正地朝着人
  if (!tap && pitch < -0.7) turnTo = { yaw: Math.round(yaw / (Math.PI * 2)) * Math.PI * 2, pitch: -1.57 };
  if (!tap || !started) return;
  const hit = onMoon(e), x = (e.clientX - innerWidth / 2) / innerHeight, y = 0.5 - e.clientY / innerHeight;
  if (U.uHeat.value < 0.12) { if (hit) crack(hit); }
  else { forge(x, y, { power: hit ? 0.7 : 0.45, share: 0.4 }); U.uBoost.value = 1; if (canSound()) fx.burst(fx.ctx.currentTime, 0.35, 'bandpass', 900, 240, 0.12, fx.bus); }
};
$('scene').addEventListener('pointerup', release);
$('scene').addEventListener('pointercancel', () => { grab = null; });

// ---- 界面 ----
let noteTimer = 0;
function say(text, ms = 4200) {
  $('note').textContent = text;
  $('note').classList.add('show');
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => $('note').classList.remove('show'), ms);
}
let mood = '';
function setMood(next) {
  if (next === mood) return;
  mood = next;
  document.body.dataset.mood = next;
  const copy = {
    late: ['新年好', '月色初成'], vigil: ['今夜封窑', '零点开窑'], final: [], open: ['开窑'], day: ['雨过天青', '万事顺遂'],
  }[next];
  $('headline').replaceChildren(...copy.map((t) => Object.assign(document.createElement('span'), { textContent: t })));
}
let cooled = null;
function setCooled(on) {
  if (on === cooled) return;
  cooled = on;
  $('pen').textContent = on ? '写底款' : '投一件旧事';
  $('glaze').hidden = !on;
  if (!$('write').hidden) toggleWrite(false);
}
function setRehearsal() {
  $('rehearse').textContent = isPast() ? '重新开窑' : offset ? '回到倒计时' : '先看开窑';
}
function jump(z) { offset = MIDNIGHT + z * 1000 - Date.now(); nextThrow = 0; upright(); setRehearsal(); }
function backToNow() { offset = 0; upright(); if (playing) playTrack('vigil'); setRehearsal(); }

$('start').addEventListener('click', () => {
  if (started) return;
  started = true;
  document.body.classList.remove('waiting');
  playing = true;
  if (waitingLate || clock() > 20) { waitingLate = false; jump(REPLAY); }
  playTrack(clock() >= 0 ? 'midnight' : 'vigil');
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    fx = new Synth(new (window.AudioContext || window.webkitAudioContext)());
    fx.ctx.resume().catch(() => {});
  } catch { /* 没有音效也不影响音乐 */ }
  setRehearsal();
  if (clock() < -20) setTimeout(() => say('点一下，添把火'), 1800);
});
$('play').addEventListener('click', () => {
  playing = !audible();
  if (playing) player.play().catch(showPlaying); else player.pause();
});
$('glaze').addEventListener('click', () => { setGlaze(glazeAt + 1); say(GLAZES[glazeAt].name, 2200); tinkle(3); });
$('rehearse').addEventListener('click', () => {
  if (offset && !isPast()) return backToNow();
  jump(REPLAY);
  if (track !== 'vigil') playTrack('vigil');
});

function toggleWrite(open) {
  $('write').hidden = !open;
  $('pen').setAttribute('aria-expanded', String(open));
  $('note').classList.remove('show');
  if (!open) return;
  $('write-label').textContent = cooled ? '在月亮底下写四个字' : '写一件旧事，投进窑里烧掉';
  $('text').maxLength = cooled ? 4 : 12;
  $('text').placeholder = cooled ? '元旦新制' : '';
  $('send').textContent = cooled ? '写上去' : '投进去';
  $('text').value = '';
  $('text').focus();
}
$('pen').addEventListener('click', () => toggleWrite($('write').hidden));
$('write').addEventListener('keydown', (e) => { if (e.key === 'Escape') { toggleWrite(false); $('pen').focus(); } });
$('write').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('text').value.trim(), wasCool = cooled;
  toggleWrite(false);
  if (wasCool) {
    mark.write(text || '元旦新制');
    turnTo = { yaw: Math.round(yaw / (Math.PI * 2)) * Math.PI * 2, pitch: -1.57 };
    tinkle(4);
  } else if (text) burn(text);
});
// 旧事逐字飞进窑里，到了月亮跟前化成火星
function burn(text) {
  const cx = innerWidth / 2, cy = (0.5 - U.uC.value.y) * innerHeight, from = innerHeight - 170;
  const chars = [...text], step = Math.min(44, (innerWidth - 40) / chars.length);
  chars.forEach((c, i) => {
    const el = Object.assign(document.createElement('span'), { className: 'ash', textContent: c });
    const x = cx + (i - (chars.length - 1) / 2) * step;
    el.style.cssText = 'left:' + (x - 20) + 'px;top:' + (from - 20) + 'px;font-size:' + Math.min(40, step) + 'px';
    document.body.append(el);
    const run = el.animate([
      { transform: 'none', opacity: 0 }, { transform: 'translateY(-8px)', opacity: 1, offset: 0.25 },
      { transform: 'translate(' + (cx - x) * 0.4 + 'px,' + (cy - from) * 0.45 + 'px) rotate(' + (i % 2 ? 14 : -14) + 'deg)', color: '#ff9a3c', opacity: 1, offset: 0.7 },
      { transform: 'translate(' + (cx - x) * 0.8 + 'px,' + (cy - from) * 0.8 + 'px) scale(.3) rotate(' + (i % 2 ? 60 : -60) + 'deg)', color: '#ff3a00', opacity: 0 },
    ], { duration: 2300, delay: i * 110, easing: 'cubic-bezier(.5, 0, .7, .6)', fill: 'both' });
    run.onfinish = () => {
      el.remove();
      forge((cx - innerWidth / 2 + (x - cx) * 0.2) / innerHeight, U.uC.value.y - U.uR.value * 0.7, { power: 0.75, share: 0.45 });
      U.uBoost.value = 1;
      if (canSound()) fx.burst(fx.ctx.currentTime, 0.5, 'bandpass', 1200, 200, 0.14, fx.bus);
      if (i === chars.length - 1) say('烧掉了');
    };
  });
}

// ---- 主循环 ----
const smooth = (a, b, x) => { const k = Math.min(Math.max((x - a) / (b - a), 0), 1); return k * k * (3 - 2 * k); };
function heatAt(z) {
  if (waitingLate || z > 17) return 0;
  if (z >= 0) return 1.05 * (1 - smooth(0.6, 16, z));
  return z > -10 ? 0.56 + 0.49 * smooth(-10, 0, z) : 0.44 + 0.12 * smooth(-3600, -10, z);
}
function drawTime(z) {
  let rows = [];
  if (waitingLate || z >= 0) rows = ['2027'];
  else { const s = Math.ceil(-z); rows = [pad(Math.floor(s / 3600)), pad(Math.floor(s / 60) % 60), pad(s % 60)]; }
  const key = rows.join(':');
  if (key === drawTime.key) return;
  drawTime.key = key;
  $('time').innerHTML = rows.map((r) => '<b>' + [...r].map((c) => '<i>' + c + '</i>').join('') + '</b>').join('');
  const s = Math.ceil(-z), last = !waitingLate && z < 0 && s <= 10;
  $('count').textContent = last ? s : '';
  $('count').classList.remove('beat');
  if (last) { void $('count').offsetWidth; $('count').classList.add('beat'); tick(s); }
  const spoken = rows.length === 1 ? '2027' : last ? String(s) : '还有 ' + +rows[0] + ' 小时 ' + +rows[1] + ' 分';
  if (spoken !== $('timer').textContent) $('timer').textContent = spoken;
}

let last = performance.now(), prevZ = null, slow = 0, frames = 0, autoCrack = 0;
function frame(now) {
  const raw = Math.max((now - last) / 1000, 0);
  last = now;
  const dt = Math.min(raw, 0.05), time = (U.uTime.value += dt);
  let z = clock();
  if (offset && z > SHOW_END && !isPast()) { backToNow(); z = clock(); }
  drawTime(z);
  if (prevZ !== null && prevZ < 0 && z >= 0) {
    if (z < 3) { if (started) playTrack('midnight'); newFiring(); if (!calm) U.uFlash.value = 0.5; autoCrack = 0; }
    setRehearsal();
  }
  prevZ = z;

  setMood(waitingLate ? 'late' : z < -10 ? 'vigil' : z < 1.4 ? 'final' : z < 21 ? 'open' : 'day');
  const heat = heatAt(z), day = waitingLate ? 1 : smooth(18, 27, z);
  U.uHeat.value += (heat - U.uHeat.value) * Math.min(1, dt * 5);
  U.uDay.value += Math.min(Math.max(day - U.uDay.value, -dt), dt);
  U.uFlash.value *= Math.exp(-dt * 2.6);
  U.uBoost.value *= Math.exp(-dt * 1.4);
  U.uDone.value *= Math.exp(-dt * 0.55);
  U.uFresh.value *= Math.exp(-dt * 0.9);
  bloom.strength = 0.42 * (1 - U.uDay.value * 0.75);
  bloom.threshold = 0.7 + 0.25 * U.uDay.value;
  document.body.classList.toggle('day', U.uDay.value > 0.45);
  setCooled(U.uHeat.value < 0.12);
  for (const k in aim) U[k].value.lerp(aim[k], Math.min(1, dt * 2.5));

  // 冷下来以后自己先开两处，再请访客动手
  if (cooled && !waitingLate && autoCrack < 2 && z > 20 + autoCrack * 2.6) {
    crack(new THREE.Vector3(autoCrack ? 0.45 : -0.4, autoCrack ? -0.2 : 0.35, 0.8).normalize(), 0.5);
    if (++autoCrack === 2) say('点一点月亮，听它开片；转到底下，有字', 7000);
  }
  for (const h of U.uHit.value) if (h.w) h.w += ((h.max ?? 0.8) - h.w) * Math.min(1, dt * 1.6);

  if (turnTo) {
    const k = Math.min(1, dt * 2.4);
    yaw += (turnTo.yaw - yaw) * k; pitch += (turnTo.pitch - pitch) * k; spin = 0;
    if (turnTo.then && Math.abs(turnTo.pitch - pitch) < 0.01) turnTo = null;
  } else if (!grab) {
    const rest = calm ? 0 : Math.abs(pitch) > 1.1 ? 0 : 0.07;
    spin += (rest - spin) * Math.min(1, dt * 1.3);
    yaw += spin * dt;
  }
  pose();
  if (!document.hidden && !waitingLate) show(z, time);
  iron.update(dt);
  composer.render(dt);

  // 设备吃力时逐级降低分辨率
  if (raw < 0.2) { slow += raw; frames++; }
  if (frames === 80) {
    if (slow / frames > 1 / 38 && pixelRatio > 0.8) { pixelRatio = Math.max(pixelRatio * 0.78, 0.75); resize(); }
    slow = frames = 0;
  }
}

if (waitingLate) { $('start').textContent = '重新开窑'; U.uHeat.value = 0; U.uDay.value = 1; }
newFiring();
resize();
addEventListener('resize', resize);
Promise.race([document.fonts.load('40px "Ma Shan Zheng"', '二〇二七元旦新制'), new Promise((r) => setTimeout(r, 2500))])
  .catch(() => {})
  .then(() => { mark.write('元旦新制'); last = performance.now(); renderer.setAnimationLoop(frame); });
