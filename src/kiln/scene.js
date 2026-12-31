import * as THREE from 'three';

// 画面坐标：以屏幕高度为 1，原点在屏幕中心
const NOISE = /* glsl */ `
  vec3 h3(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
  float h1(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vn(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(mix(h1(i), h1(i + vec3(1,0,0)), f.x), mix(h1(i + vec3(0,1,0)), h1(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h1(i + vec3(0,0,1)), h1(i + vec3(1,0,1)), f.x), mix(h1(i + vec3(0,1,1)), h1(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
`;
const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

// 每一窑的纹理预先算好：r 粗开片 g 细开片（到裂纹的距离），b 釉色流淌 a 斑驳
export class Firing {
  constructor(renderer, width) {
    this.renderer = renderer;
    this.target = new THREE.WebGLRenderTarget(width, width / 2, { depthBuffer: false, wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearFilter });
    this.u = { uSeed: { value: 1 } };
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.u, depthTest: false, depthWrite: false, vertexShader: QUAD,
      fragmentShader: NOISE + /* glsl */ `
        varying vec2 vUv; uniform float uSeed;
        float fbm(vec3 p) { float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
        float edge(vec3 x) {
          vec3 n = floor(x), f = fract(x), mg, mr; float md = 8.;
          for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec3 g = vec3(i, j, k), r = g + h3(n + g + uSeed) - f; float d = dot(r, r);
            if (d < md) { md = d; mr = r; mg = g; }
          }
          md = 8.;
          for (int k = -2; k <= 2; k++) for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
            vec3 g = mg + vec3(i, j, k), r = g + h3(n + g + uSeed) - f;
            if (dot(mr - r, mr - r) > 1e-4) md = min(md, dot(.5 * (mr + r), normalize(r - mr)));
          }
          return md;
        }
        void main() {
          float lon = (vUv.x - .5) * 6.2831853, lat = (vUv.y - .5) * 3.1415927;
          vec3 p = vec3(sin(lon) * cos(lat), sin(lat), cos(lon) * cos(lat)), s = vec3(uSeed * 3.7);
          vec3 w = p + .07 * (vec3(vn(p * 5. + s), vn(p * 5. + s + 9.), vn(p * 5. + s + 19.)) - .5);
          float flow = fbm(vec3(p.x * 2.1, p.y * .8, p.z * 2.1) + s + 1.6 * fbm(p * 1.7 + s));
          gl_FragColor = vec4(min(edge(w * 2.3 + s) * 3., 1.), min(edge(w * 5.6 + s + 40.) * 3., 1.), flow, fbm(p * 9. + s));
        }`,
    }));
    quad.frustumCulled = false;
    this.scene.add(quad);
  }
  bake(seed) {
    this.u.uSeed.value = seed;
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
  }
}

export const HITS = 10;
export function buildKiln(U) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: U, depthTest: false, depthWrite: false, vertexShader: QUAD,
    fragmentShader: NOISE + /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D uTex, uMark;
      uniform vec2 uC; uniform float uR, uAspect, uTime, uHeat, uDay, uBoost, uDone, uFresh, uFlash;
      uniform mat3 uInv; uniform vec4 uHit[${HITS}];
      uniform vec3 uA, uB, uD, uInk, uSky, uGround;
      vec3 fire(float t) {
        t = max(t, 0.);
        vec3 x = vec3(3., .3, .015) * pow(t, 1.4) + vec3(.6, .5, .035) * smoothstep(.6, 1.1, t) + vec3(1., 1.3, 1.) * smoothstep(1., 1.6, t);
        return (1. - exp(-x)) * .84;
      }
      void main() {
        vec2 q = (vUv - .5) * vec2(uAspect, 1.), d = (q - uC) / uR;
        float r = length(d);

        // 窑膛：火舌从下面卷上来，绕着月亮走
        float below = clamp(1. - vUv.y, 0., 1.);
        vec2 fl = q * vec2(7.5, 2.5) + vec2(d.x * .5 / (r * r + .6), -uTime * .8);
        fl.x += (vn(vec3(q * vec2(6., 5.) - vec2(0., uTime * .9), 2.)) - .5) * 1.1;
        float n = vn(vec3(fl, uTime * .22)) * .6 + vn(vec3(fl * 2.3 + 3., uTime * .4)) * .28 + vn(vec3(fl * 5.1, uTime * .7)) * .12;
        float tongues = smoothstep(.46, 1.05, n + below * below * .56 - .16) * smoothstep(.2, .8, below);
        float hot = .34 + .5 * uHeat;
        vec3 dark = vec3(.018, .006, .005) + vec3(.075, .012, .006) * below;
        dark += fire(tongues * hot * 1.25 * (.55 + .45 * smoothstep(0., .4, vUv.y))) * .72;
        dark += vec3(1., .17, .03) * (.12 + .3 * uHeat * uHeat) * exp(-max(r - 1., 0.) * 3.4) * uHeat;
        dark *= mix(1., .55, smoothstep(.3, 1., vUv.y));
        // 出窑以后：雨过天青
        float mist = vn(vec3(q * vec2(1.3, 3.2) + vec2(uTime * .02, 0.), 4.)) * .6 + vn(vec3(q * vec2(3., 7.) - uTime * .015, 8.)) * .4;
        vec3 day = mix(uGround, uSky, smoothstep(0., .95, vUv.y + (mist - .5) * .24));
        vec2 sh = (q - uC - vec2(0., -uR * 1.17)) / (uR * vec2(.95, .085));
        day *= 1. - .3 * exp(-dot(sh, sh) * 1.5);
        vec3 col = mix(dark, day, uDay);

        if (r < 1.01) {
          vec3 N = vec3(d, sqrt(max(1. - r * r, 0.)));
          vec3 p = uInv * N;
          vec4 t = texture2D(uTex, vec2(atan(p.x, p.z) / 6.2831853 + .5, asin(clamp(p.y, -1., 1.)) / 3.1415927 + .5));
          float seen = 0., front = 0.;
          for (int i = 0; i < ${HITS}; i++) {
            float g = uHit[i].w - distance(uHit[i].xyz, p) - (t.a - .5) * .3;
            seen = max(seen, smoothstep(0., .06, g)); front = max(front, smoothstep(.1, 0., abs(g)) * step(.01, uHit[i].w) * step(uHit[i].w, 2.35));
          }
          // 釉：三种色在表面流淌，口沿处釉薄色浅
          float k = smoothstep(.3, .72, t.b);
          vec3 glaze = mix(uA, uB, k);
          glaze = mix(glaze, uD, smoothstep(.6, .8, t.b + (t.a - .5) * .5) * .75);
          glaze *= .93 + .14 * t.a;
          float iron = (1. - smoothstep(.014, .04, t.r)) * seen, gold = (1. - smoothstep(.014, .05, t.g)) * seen;
          vec2 m = p.xz * vec2(1., -1.) / .86 + .5;
          float base = p.y < -.4 ? smoothstep(.475, .467, length(m - .5)) * smoothstep(.2, .45, N.z) : 0.;
          iron *= 1. - base; gold *= 1. - base;
          vec3 goldCol = vec3(.72, .43, .13);
          glaze = mix(glaze, goldCol, gold * .62);
          glaze = mix(glaze, uInk, iron * .86);

          float mark = p.y < -.4 ? texture2D(uMark, vec2(m.x, 1. - m.y)).a : 0.;
          glaze = mix(glaze, mix(vec3(.86, .86, .8), vec3(.012, .05, .24), mark * .93), base);

          vec3 L = normalize(vec3(-.5, .72, .62));
          vec3 bump = normalize(N + (t.a - .5) * .05);
          float dif = smoothstep(-.55, 1., dot(bump, L));
          float fres = pow(1. - N.z, 3.);
          vec3 lamp = mix(vec3(1., .5, .24), vec3(1.), uDay);
          vec3 body = glaze * (mix(.13, .36, uDay) + mix(.8, .82, uDay) * dif) * lamp;
          body += glaze * uGround * .25 * uDay * smoothstep(.2, -1., N.y);
          vec3 R = reflect(vec3(0., 0., -1.), bump);
          vec2 wn = vec2(N.x + .36 + (N.y - .4) * .28, N.y - .42);
          float win = smoothstep(.1, .055, abs(wn.x)) * smoothstep(.17, .11, abs(wn.y)) * (.55 + 1.6 * max(wn.y + .1, 0.));
          float soft = pow(max(dot(R, L), 0.), 26.);
          body += lamp * (win * .42 + soft * .16) ;
          body += mix(vec3(1., .2, .04) * .9, uSky * .5, uDay) * fres * .55;
          body += vec3(1.7, .85, .25) * (gold + iron) * (front * 1.6 * uFresh + uDone);

          // 热：斑块先后冷却，裂处最后才暗
          float local = uHeat * 1.5 - (1. - uHeat) * (t.b * .75 + t.a * .25) + uBoost * .25;
          float glow = max(local - .16 * (1. - smoothstep(.55, 1., uHeat)) + (t.b - .5) * 1.1 * (1. - uHeat * .7) + .05 * sin(uTime * 1.7 + t.b * 14.), 0.);
          float skin = smoothstep(.75, .08, glow);
          vec3 moon = body * skin + fire(glow) * mix(.42 + .62 * N.z, 1., smoothstep(.7, 1., uHeat));
          col = mix(col, moon, smoothstep(1.004, .992, r));
        }
        col += vec3(1.5, .9, .45) * uFlash;
        gl_FragColor = vec4(col, 1.);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

// 打铁花：铁水泼到空中炸开，每粒火星拖一小段尾巴，落下时再碎一次
export class IronFlowers {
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
      const u = { uAge: { value: 99 }, uFrom: { value: new THREE.Vector2() }, uDir: { value: 1.57 }, uSpread: { value: 6.28 }, uPower: { value: 1 }, uShare: { value: 1 }, uSalt: { value: 0 }, uAspect: U.uAspect, uPx: U.uPx };
      const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: u, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec4 seed; varying vec2 vP; varying vec3 vCol;
          uniform float uAge, uDir, uSpread, uPower, uShare, uSalt, uAspect, uPx; uniform vec2 uFrom;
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
            vCol = mix(vec3(3.4, 2.5, 1.35), vec3(2.6, .5, .05), smoothstep(.05, .85, k)) * tw * pow(1. - min(k, 1.), .7) * on;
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
  throw(x, y, { dir = Math.PI / 2, spread = Math.PI * 2, power = 1, share = 1 } = {}) {
    const { u, mesh } = this.waves[this.next++ % this.waves.length];
    u.uFrom.value.set(x, y);
    u.uDir.value = dir; u.uSpread.value = spread; u.uPower.value = power; u.uShare.value = share;
    u.uSalt.value = Math.random() * 10; u.uAge.value = 0;
    mesh.visible = true;
  }
  update(dt) {
    for (const { u, mesh } of this.waves) if (mesh.visible && (u.uAge.value += dt) > 3.2) mesh.visible = false;
  }
}

// 底款：双圈里两行字，写在月亮底部，转过来才看得到
export class Mark {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = 512;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
  }
  write(name) {
    const g = this.canvas.getContext('2d'), face = '"Ma Shan Zheng", "Kaiti SC", STKaiti, KaiTi, serif';
    g.clearRect(0, 0, 512, 512);
    g.strokeStyle = g.fillStyle = '#fff';
    g.lineWidth = 7; g.beginPath(); g.arc(256, 256, 236, 0, 7); g.stroke();
    g.lineWidth = 4; g.beginPath(); g.arc(256, 256, 220, 0, 7); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    [['二〇二七', 320], [name, 192]].forEach(([text, x]) => {
      const chars = [...text], step = Math.min(88, 352 / chars.length);
      g.font = Math.min(step * 1.02, 96) + 'px ' + face;
      chars.forEach((c, i) => g.fillText(c, x, 256 + (i - (chars.length - 1) / 2) * step));
    });
    this.texture.needsUpdate = true;
  }
}
