import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Synth } from '../synth.js';
import { digitAtlas, buildBackdrop, buildLiquid, Fireworks, SLOTS, RIPPLES } from './scene.js';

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

const LOOKS = [
  { back: '#d9141a', edge: '#5e0209', lo: '#9a2a06', mid: '#ffb84a', deep: '#6a1204', hi: '#ffeec4', fire: ['#ffc04a', '#ff5a3c', '#fff0c8', '#ff8a2a'] },
  { back: '#1440c8', edge: '#040d3c', lo: '#6b3a00', mid: '#ffcf5a', deep: '#2a1300', hi: '#fff3c4', fire: ['#ffd24a', '#5ab8ff', '#fff2d0', '#7a8cff'] },
  { back: '#0a7a58', edge: '#01231b', lo: '#5a1c22', mid: '#ffb0a0', deep: '#2c0a10', hi: '#ffeae2', fire: ['#ffb09a', '#6affc0', '#ffe9b8', '#ff7a8a'] },
  { back: '#e8518a', edge: '#6a1060', lo: '#3a1a80', mid: '#9ad4ff', deep: '#220a4a', hi: '#ffffff', fire: ['#ffffff', '#ffd05a', '#8ad8ff', '#ff9ac4'] },
];
const col = () => ({ value: new THREE.Color() });
const U = {
  uAtlas: { value: null }, uAspect: { value: 1 }, uTime: { value: 0 }, uFlash: { value: 0 }, uPx: { value: 0.001 }, uR: { value: 0.03 }, uMelt: { value: 0 },
  uSlot: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4()) }, uDigit: { value: Array.from({ length: SLOTS }, () => new THREE.Vector3(0, 0, 1)) },
  uRipple: { value: Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 9, 0)) }, uPull: { value: new THREE.Vector3() },
  uBack: col(), uEdge: col(), uLo: col(), uMid: col(), uDeep: col(), uHi: col(),
};
let lookAt = 0;
function setLook(i, now) {
  lookAt = i % LOOKS.length;
  const l = LOOKS[lookAt];
  aim = { uBack: l.back, uEdge: l.edge, uLo: l.lo, uMid: l.mid, uDeep: l.deep, uHi: l.hi };
  for (const k in aim) { aim[k] = new THREE.Color(aim[k]); if (now) U[k].value.copy(aim[k]); }
}
let aim = {};
setLook(0, true);

const scene = new THREE.Scene();
const fire = new Fireworks(U, small ? 9 : 14, small ? 700 : 1300);
scene.add(buildBackdrop(U), fire.group, buildLiquid(U));
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }));
composer.addPass(new RenderPass(scene, new THREE.Camera()));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.28, 0.6, 0.95));
composer.addPass(new OutputPass());

// ---- 数字排版：每个数字一个槽位，变排版时液滴自己流过去 ----
const slots = Array.from({ length: SLOTS }, () => ({ x: 0, y: 0, s: 0, tx: 0, ty: 0, ts: 0 }));
let shown = '';
function layout(text) {
  const a = innerWidth / innerHeight, tall = a < 1, W = 0.63;
  let rows;
  if (text.length === 6) rows = tall ? [text.slice(0, 2), text.slice(2, 4), text.slice(4)] : [text];
  else if (text.length === 4) rows = tall ? [text.slice(0, 2), text.slice(2)] : [text];
  else rows = [text];
  const gap = text.length === 6 && !tall ? 0.2 : 0, cols = rows[0].length, wide = cols * W + gap * 2;
  const s = Math.min((a * (tall ? 0.8 : 0.84)) / wide, (tall ? 0.62 : 0.72) / (rows.length * 0.78)), out = [];
  rows.forEach((row, r) => [...row].forEach((ch, i) => out.push({
    x: (i - (cols - 1) / 2) * W * s + (gap ? (Math.floor(i / 2) - 1) * gap * s : 0), y: ((rows.length - 1) / 2 - r) * 0.78 * s + 0.02, s, ch: +ch,
  })));
  return out;
}
function display(text, snap) {
  const spots = layout(text), regroup = text.length !== shown.length;
  shown = text;
  slots.forEach((o, i) => {
    const to = spots[i], v = U.uDigit.value[i];
    if (!to) { o.ts = 0; o.tx = 0; o.ty = 0; return; }
    if (o.s < 0.01) { o.x = to.x * 0.4; o.y = to.y * 0.4; v.set(to.ch, to.ch, 1); }
    else if (v.y !== to.ch) v.set(v.z > 0.5 ? v.y : v.x, to.ch, 0);
    o.tx = to.x; o.ty = to.y; o.ts = to.s;
    if (snap) { o.x = o.tx; o.y = o.ty; o.s = o.ts; }
  });
  if (regroup && !snap && !calm) U.uMelt.value = 1;
}
function resize() {
  const w = innerWidth, h = innerHeight;
  U.uAspect.value = w / h;
  renderer.setPixelRatio(pixelRatio); renderer.setSize(w, h, false);
  composer.setPixelRatio(pixelRatio); composer.setSize(w, h);
  U.uPx.value = Math.max(w < h || h < 500 ? 0.7 : 1, 0.6 / pixelRatio) / h;
  if (shown) display(shown, true);
}

// ---- 时间：z 是距离零点的秒数，零点前为负。预演和重温只是把时钟拨一下 ----
const MIDNIGHT = new Date(2027, 0, 1).getTime();
const REPLAY = -10.6, SHOW_END = 90;
let offset = 0, waitingLate = Date.now() >= MIDNIGHT, started = false;
const isPast = () => Date.now() >= MIDNIGHT;
const clock = () => (Date.now() + offset - MIDNIGHT) / 1000;
const pad = (n) => String(n).padStart(2, '0');
function textAt(z) {
  if (waitingLate || z >= 0.7) return '2027';
  if (z >= 0) return '2026';
  const s = Math.ceil(-z);
  return s <= 10 ? String(s) : pad(Math.floor(s / 3600)) + pad(Math.floor(s / 60) % 60) + pad(s % 60);
}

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

// ---- 烟花、涟漪 ----
const half = () => U.uAspect.value / 2;
function burst(x = (Math.random() * 2 - 1) * half() * 0.9, y = Math.random() * 0.72 - 0.26, power = 0.7 + Math.random() * 0.5) {
  const f = LOOKS[lookAt].fire;
  fire.throw(x, y, { power: power * (U.uAspect.value < 1 ? 0.62 : 1), tint: f[Math.floor(Math.random() * f.length)] });
  U.uFlash.value = Math.min(U.uFlash.value + 0.05, 0.4);
  if (canSound()) fx.firework();
}
let nextBurst = 0, nextRipple = 0;
function show(z, time) {
  if (z < 0.7 || time < nextBurst) return;
  if (z > 45) { nextBurst = time + 2.6; return burst(undefined, undefined, 0.6); }
  burst();
  if (z < 4 || (z > 24 && z < 36)) burst();
  nextBurst = time + (calm ? 1.8 : z < 6 ? 0.34 : 0.62);
}
const at = (e) => [(e.clientX - innerWidth / 2) / innerHeight, 0.5 - e.clientY / innerHeight];
let held = false;
$('scene').addEventListener('pointerdown', (e) => {
  const [x, y] = at(e);
  held = true;
  U.uPull.value.set(x, y, 0.004);
  U.uRipple.value[nextRipple++ % RIPPLES].set(x, y, 0, 0);
  if (started) burst(x, y, 0.75);
});
addEventListener('pointermove', (e) => { if (held) { const [x, y] = at(e); U.uPull.value.x = x; U.uPull.value.y = y; } });
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { held = false; });

// ---- 界面 ----
let mood = '';
function setMood(next) {
  if (next === mood) return;
  mood = next; document.body.dataset.mood = next;
  $('headline').textContent = { vigil: '距离二〇二七还有', final: '一起倒数', open: '新年快乐' }[next];
}
function setRehearsal() { $('rehearse').textContent = isPast() ? '再看一次零点' : offset ? '回到倒计时' : '先看零点'; }
function jump(z) { offset = MIDNIGHT + z * 1000 - Date.now(); nextBurst = 0; setRehearsal(); }
function backToNow() { offset = 0; if (playing) playTrack('vigil'); setRehearsal(); }
$('start').addEventListener('click', () => {
  if (started) return;
  started = true; playing = true;
  document.body.classList.remove('waiting');
  if (waitingLate || clock() > 20) { waitingLate = false; jump(REPLAY); }
  playTrack(clock() >= 0 ? 'midnight' : 'vigil');
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    fx = new Synth(new (window.AudioContext || window.webkitAudioContext)());
    fx.ctx.resume().catch(() => {});
  } catch { /* 没有音效也不影响音乐 */ }
  setRehearsal();
});
$('play').addEventListener('click', () => {
  playing = !audible();
  if (playing) player.play().catch(showPlaying); else player.pause();
});
$('look').addEventListener('click', () => setLook(lookAt + 1));
$('rehearse').addEventListener('click', () => {
  if (offset && !isPast()) return backToNow();
  jump(REPLAY);
  if (track !== 'vigil') playTrack('vigil');
});

// ---- 主循环 ----
let last = performance.now(), prevZ = null, slow = 0, frames = 0;
function frame(now) {
  const raw = Math.max((now - last) / 1000, 0);
  last = now;
  const dt = Math.min(raw, 0.05), time = (U.uTime.value += dt);
  let z = clock();
  if (offset && z > SHOW_END && !isPast()) { backToNow(); z = clock(); }
  const text = textAt(z);
  if (text !== shown) {
    display(text, !shown);
    if (text.length <= 2) { tick(+text); if (!calm) U.uRipple.value[nextRipple++ % RIPPLES].set(0, 0, 0, 0); }
    if (text === '2027' && !waitingLate && z < 3) { U.uFlash.value = calm ? 0.1 : 0.7; U.uMelt.value = calm ? 0 : 1; }
    const say = text.length === 6 ? '还有 ' + +text.slice(0, 2) + ' 小时 ' + +text.slice(2, 4) + ' 分' : text;
    if (say !== $('timer').textContent) $('timer').textContent = say;
  }
  if (prevZ !== null && prevZ < 0 && z >= 0) { if (z < 3 && started) playTrack('midnight'); setRehearsal(); }
  prevZ = z;
  setMood(waitingLate || z >= 0 ? 'open' : z < -10 ? 'vigil' : 'final');

  const ease = 1 - Math.exp(-dt * 6);
  let big = 0;
  slots.forEach((o, i) => {
    o.x += (o.tx - o.x) * ease; o.y += (o.ty - o.y) * ease; o.s += (o.ts - o.s) * ease;
    U.uSlot.value[i].set(o.x, o.y, o.s < 0.006 ? 0 : o.s, 0);
    const v = U.uDigit.value[i]; v.z = Math.min(1, v.z + dt * 2.6);
    big = Math.max(big, o.s);
  });
  U.uR.value = Math.max(big * 0.085, 0.004);
  U.uMelt.value *= Math.exp(-dt * 2.4);
  U.uFlash.value *= Math.exp(-dt * 3);
  for (const r of U.uRipple.value) r.z += dt;
  U.uPull.value.z += ((held ? 0.055 : 0) - U.uPull.value.z) * Math.min(1, dt * 7);
  for (const k in aim) U[k].value.lerp(aim[k], Math.min(1, dt * 3));
  if (!document.hidden && !waitingLate) show(z, time);
  fire.update(dt);
  composer.render(dt);
  if (raw < 0.2) { slow += raw; frames++; }
  if (frames === 60) {
    if (slow / frames > 1 / 38 && pixelRatio > 0.8) { pixelRatio = Math.max(pixelRatio * 0.78, 0.75); resize(); }
    slow = frames = 0;
  }
}
if (waitingLate) $('start').textContent = '再看一次零点';
Promise.race([document.fonts.load('800 100px "Rubik"', '0123456789'), new Promise((r) => setTimeout(r, 2500))]).catch(() => {}).then(() => {
  U.uAtlas.value = digitAtlas('"Rubik", "Arial Black", sans-serif');
  resize(); addEventListener('resize', resize);
  last = performance.now(); renderer.setAnimationLoop(frame);
});
