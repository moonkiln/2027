import * as THREE from 'three';

// 画面坐标：以屏幕高度为 1，原点在屏幕中心
const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
export const SLOTS = 6, RIPPLES = 6;
const TILE = 192;

// 十个数字的距离场，排成一行；两个数字的距离场一混合，就像液体一样互相熔化
export function digitAtlas(font) {
  const c = document.createElement('canvas');
  c.width = c.height = TILE;
  const g = c.getContext('2d', { willReadFrequently: true });
  const out = new Uint16Array(TILE * 10 * TILE), INF = 1e9;
  g.font = '800 ' + TILE * 0.94 + 'px ' + font;
  g.textAlign = 'center';
  const pass = (f, n, stride, at) => {
    const v = new Int32Array(n), z = new Float64Array(n + 1), d = new Float64Array(n), h = (i) => f[at + i * stride];
    let k = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s;
      do { const r = v[k]; s = (h(q) + q * q - h(r) - r * r) / (2 * q - 2 * r); } while (s <= z[k] && --k > -1);
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + h(v[k]); }
    for (let q = 0; q < n; q++) f[at + q * stride] = d[q];
  };
  const edt = (f) => { for (let x = 0; x < TILE; x++) pass(f, TILE, TILE, x); for (let y = 0; y < TILE; y++) pass(f, TILE, 1, y * TILE); };
  for (let n = 0; n < 10; n++) {
    g.clearRect(0, 0, TILE, TILE);
    g.fillText(String(n), TILE / 2, TILE * 0.83);
    const a = g.getImageData(0, 0, TILE, TILE).data, o = new Float64Array(TILE * TILE), i = new Float64Array(TILE * TILE);
    for (let k = 0; k < o.length; k++) { const on = a[k * 4 + 3] > 127; o[k] = on ? 0 : INF; i[k] = on ? INF : 0; }
    edt(o); edt(i);
    let d = o.map((v, k) => (Math.sqrt(v) - Math.sqrt(i[k])) / TILE);
    for (let r = 0; r < 4; r++) {
      const b = new Float64Array(d.length);
      for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
        let s = 0;
        for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) s += d[Math.min(Math.max(y + v, 0), TILE - 1) * TILE + Math.min(Math.max(x + u, 0), TILE - 1)];
        b[y * TILE + x] = s / 25;
      }
      d = b;
    }
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) out[(TILE - 1 - y) * TILE * 10 + n * TILE + x] = THREE.DataUtils.toHalfFloat(d[y * TILE + x]);
  }
  const t = new THREE.DataTexture(out, TILE * 10, TILE, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const full = (U, order, transparent, fragmentShader) => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: U, depthTest: false, depthWrite: false, transparent, vertexShader: QUAD, fragmentShader }));
  mesh.frustumCulled = false; mesh.renderOrder = order;
  return mesh;
};

export const buildBackdrop = (U) => full(U, -1, false, /* glsl */ `
  varying vec2 vUv; uniform float uAspect, uTime, uFlash; uniform vec3 uBack, uEdge;
  void main() {
    vec2 q = (vUv - .5) * vec2(uAspect, 1.);
    vec2 w = q * 1.5; float t = uTime * .09;
    w += .5 * sin(w.yx * 1.7 + vec2(t, -t * 1.3)); w += .28 * sin(w.yx * 3.1 + vec2(-t * 1.7, t));
    float silk = .5 + .5 * sin(w.x * 2.6 + w.y * 1.9);
    vec3 col = mix(uBack, uEdge, clamp(length(q) * .95 - .08 + (silk - .5) * .42, 0., 1.));
    col += uBack * pow(silk, 7.) * .28;
    col += vec3(1., .72, .4) * uFlash * uFlash * (.35 + .65 * exp(-dot(q, q) * 5.));
    gl_FragColor = vec4(col, 1.);
  }`);

export const buildLiquid = (U) => full(U, 2, true, /* glsl */ `
  varying vec2 vUv; uniform sampler2D uAtlas;
  uniform float uAspect, uTime, uFlash, uPx, uR, uMelt; uniform vec4 uSlot[${SLOTS}], uRipple[${RIPPLES}]; uniform vec3 uDigit[${SLOTS}], uPull;
  uniform vec3 uLo, uMid, uDeep, uHi, uBack;
  float glyph(float n, vec2 l) { return texture2D(uAtlas, vec2((n + l.x + .5) / 10., l.y + .5)).r; }
  float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
  float field(vec2 p) {
    float d = 9.;
    p += uMelt * .02 * vec2(sin(p.y * 21. + uTime * 5.), sin(p.x * 17. - uTime * 4.));
    for (int i = 0; i < ${SLOTS}; i++) {
      float s = uSlot[i].z; if (s < .004) continue;
      vec2 l = (p - uSlot[i].xy) / s, c = clamp(l, -.49, .49);
      float g = mix(glyph(uDigit[i].x, c), glyph(uDigit[i].y, c), uDigit[i].z) + length(l - c);
      d = smin(d, g * s, .03 + .05 * uMelt);
    }
    if (uPull.z > .001) d = smin(d, length(p - uPull.xy) - uPull.z, .13);
    return d;
  }
  float height(vec2 p) { float x = clamp(-field(p) / uR, 0., 1.); return sqrt(1. - (1. - x) * (1. - x)) * uR; }
  vec3 env(vec3 r) {
    float y = r.y + .09 * sin(r.x * 3.4 + uTime * .7) + .05 * sin(r.x * 7. - uTime * .5);
    vec3 c = mix(uLo, uMid, smoothstep(-.95, -.12, y));
    c = mix(c, uDeep, smoothstep(-.14, -.03, y) * smoothstep(.42, .06, y));
    c = mix(c, uHi, smoothstep(.16, .5, y));
    c += vec3(1.5) * smoothstep(.09, .02, abs(y - .66)) + vec3(.7) * smoothstep(.05, .01, abs(y + .5));
    c += vec3(.05, .035, .07) * cos(6.2832 * (r.x * .55 + y * .7 + uTime * .04 + vec3(0., .33, .67)));
    return c + vec3(1.2, .8, .4) * uFlash;
  }
  void main() {
    vec2 p = (vUv - .5) * vec2(uAspect, 1.), rip = vec2(0.);
    for (int i = 0; i < ${RIPPLES}; i++) {
      vec2 v = p - uRipple[i].xy; float a = uRipple[i].z, l = length(v) + 1e-4, k = l - a * .55;
      rip += v / l * sin(k * 60.) * exp(-k * k * 160.) * exp(-a * 1.9) * step(a, 4.);
    }
    vec2 q = p + rip * .009;
    float d = field(q), e = max(uR * .045, uPx);
    float shade = .42 * smoothstep(.05, -.03, field(p + vec2(-.006, .026)));
    float on = smoothstep(uPx, -uPx, d);
    float h = height(q);
    vec2 g = vec2(height(q + vec2(e, 0.)) - height(q - vec2(e, 0.)), height(q + vec2(0., e)) - height(q - vec2(0., e))) / (2. * e);
    vec3 n = normalize(vec3(-g + rip * .5 + .05 * sin(q.yx * 9. + uTime * .6), 1.));
    vec3 r = reflect(vec3(p * .35, -1.), n);
    vec3 col = env(r) * (.86 + .14 * n.z) + uBack * pow(1. - n.z, 2.5) * .7;
    gl_FragColor = vec4(mix(vec3(0.), col, on), max(on, shade * (1. - on)));
  }`);

// 烟花：每粒火星拖一小段尾巴，落下时再碎一次
export class Fireworks {
  constructor(U, waves, count) {
    this.group = new THREE.Group();
    this.waves = [];
    this.next = 0;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
    geo.instanceCount = count;
    for (let i = 0; i < waves; i++) {
      const u = { uAge: { value: 99 }, uFrom: { value: new THREE.Vector2() }, uDir: { value: 1.57 }, uSpread: { value: 6.28 }, uPower: { value: 1 }, uShare: { value: 1 }, uSalt: { value: 0 }, uTint: { value: new THREE.Color() }, uAspect: U.uAspect, uPx: U.uPx };
      const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: u, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec4 seed; varying vec2 vP; varying vec3 vCol;
          uniform float uAge, uDir, uSpread, uPower, uShare, uSalt, uAspect, uPx; uniform vec2 uFrom; uniform vec3 uTint;
          vec2 fly(vec4 s, float t) {
            float a = uDir + (s.x - .5) * uSpread, v = uPower * (.16 + 1.5 * s.y * s.y + .35 * s.z), k = 1.5;
            vec2 p = uFrom + vec2(cos(a), sin(a)) * v * (1. - exp(-k * t)) / k;
            p.y -= .16 * t * t;
            float split = max(t - .55 - s.w * .7, 0.), b = s.z * 40.;
            return p + vec2(cos(b), sin(b)) * .1 * uPower * (1. - exp(-3. * split));
          }
          void main() {
            vec4 s = fract(seed + uSalt * vec4(.37, .71, .13, .53));
            float life = 1. + 2.1 * s.w, t = uAge, k = t / life;
            vec2 a = fly(s, t), b = fly(s, max(t - .035 - .03 * s.y, 0.)), dir = a - b;
            float len = length(dir); dir = len > 1e-5 ? dir / len : vec2(0., 1.);
            float w = (.75 + 1.1 * s.z * s.z) * uPx * (1. - .5 * k);
            vec2 p = mix(b, a, position.x) + (position.x * 2. - 1.) * dir * w + vec2(-dir.y, dir.x) * position.y * w;
            float on = step(0., t) * step(k, 1.) * step(seed.w, uShare);
            float tw = .7 + .3 * sin(t * 40. * s.y + s.x * 60.);
            vCol = mix(vec3(3.2, 2.7, 2.), uTint * 2.6, smoothstep(.0, .35, k)) * tw * pow(1. - min(k, 1.), .7) * on;
            vP = position.xy;
            gl_Position = vec4(p.x * 2. / uAspect, p.y * 2., 0., 1.);
            if (on < .5) gl_Position = vec4(2., 2., 2., 1.);
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vP; varying vec3 vCol;
          void main() { float a = (1. - vP.y * vP.y) * (.12 + .88 * vP.x * vP.x); gl_FragColor = vec4(vCol * a, 1.); }`,
      }));
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.waves.push({ u, mesh });
      this.group.add(mesh);
    }
  }
  throw(x, y, { dir = Math.PI / 2, spread = Math.PI * 2, power = 1, share = 1, tint = "#ffb03a" } = {}) {
    const { u, mesh } = this.waves[this.next++ % this.waves.length];
    u.uFrom.value.set(x, y);
    u.uDir.value = dir; u.uSpread.value = spread; u.uPower.value = power; u.uShare.value = share; u.uTint.value.set(tint);
    u.uSalt.value = Math.random() * 10; u.uAge.value = 0;
    mesh.visible = true;
  }
  update(dt) {
    for (const { u, mesh } of this.waves) if (mesh.visible && (u.uAge.value += dt) > 3.2) mesh.visible = false;
  }
}

