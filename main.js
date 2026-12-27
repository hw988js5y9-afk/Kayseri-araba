// Game shell: loading, controls, cameras, HUD, settings, main loop.
import * as T from './vendor.js';
import { World, toXZ, inside, KPARK } from './world.js';
import { Geo } from './geo.js';
import { statue } from './landmarks.js';
import { CarPhysics, loadCarModel, poseCar, PAINTS } from './car.js';
import { Sky } from './sky.js';
import { Street } from './traffic.js';
import { Sound } from './audio.js';
import { Post, Flames, softShadows } from './post.js';
const $ = s => document.querySelector(s), app = $('#app'), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const QUAL = {
  Low: { px: 1, view: 440, fog: [90, 430], shadow: 0, tex: 256, trees: 240, treeR: 170, cars: 14, peds: 10, an: 2, det: 70, bal: 350, refl: 0, fx: 1, ms: 2, cast: 90 },
  Medium: { px: 1.5, view: 680, fog: [160, 670], shadow: 1024, sr: 44, tex: 512, trees: 480, treeR: 230, cars: 24, peds: 20, an: 4, det: 120, bal: 800, refl: .25, fx: 2, ms: 2, cast: 140 },
  High: { px: 2, view: 950, fog: [240, 940], shadow: 2048, sr: 60, tex: 512, trees: 760, treeR: 300, cars: 32, peds: 32, an: 8, det: 165, bal: 1300, refl: .4, dry: 1, fx: 3, ms: 4, cast: 210 },
  Ultra: { px: 2.6, view: 1350, fog: [360, 1330], shadow: 3072, sr: 78, tex: 512, trees: 1100, treeR: 370, cars: 42, peds: 44, an: 16, det: 210, bal: 1500, refl: .55, dry: 1, fx: 3, ms: 4, cast: 260 }
};
const PLACES = [['Cumhuriyet Meydanı', 8, 60], ['Kayseri Castle', 40, 90], ['Hunat Hatun Mosque', 290, 190], ['Forum Kayseri', 860, -190], ['Kocasinan: train station', -820, -850], ['Kocasinan: town hall', -250, -340], ['Döner Kümbet', 700, 940],
  ['Kayseri Park', KPARK[0], KPARK[1], 1], ['Talas centre', ...toXZ(35.5535, 38.6905), 1], ['Erciyes University', ...toXZ(35.5290, 38.7080), 1], ['Kocasinan north', ...toXZ(35.4800, 38.7560), 1]];
const ASSIST = ['Off', 'Sport', 'Full'];
const DEF = { q: 'High', steer: 'wheel', sens: 1, vol: .8, paint: 'Red', time: 17.25, cycle: false, blur: true, look: 3, weather: 'Clear', assist: 1, traffic: 1, auto: true, fps: false };
let set = { ...DEF }; try { Object.assign(set, JSON.parse(localStorage.kayseriSet || '{}')); } catch { } if (!QUAL[set.q]) set.q = 'High'; if (set.look !== 3 || !('blur' in set)) { set.look = 3; set.time = DEF.time; set.cycle = false; } if (typeof set.assist === 'boolean') set.assist = set.assist ? 1 : 0;
const save = () => { try { localStorage.kayseriSet = JSON.stringify(set); } catch { } };
const inp = { steer: 0, thr: 0, brk: 0, hb: 0 }, raw = { slide: 0, l: 0, r: 0, tilt: 0, keys: {} };
let post, flames, W, H, rot = false, renderer, scene, cam, world, sky, street, phys, car, snd = new Sound(), playing = false, menu = false, camMode = 0, lights = 'auto', q = QUAL[set.q], scale = 1;
const CAMS = ['Chase', 'Far', 'Cockpit', 'Bonnet'];

/* ---------- loading ---------- */
const bar = (v, t) => { $('#bar i').style.width = Math.round(v * 100) + '%'; if (t) $('#msg').textContent = t; };
async function getJSON(u, a, b) { const r = await fetch(u); if (!r.ok) throw Error(u + ' ' + r.status); const j = await r.json(); bar(b); return j; }
const img = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
async function boot() {
  try {
    layout(); bar(.06, 'Loading the streets of Kayseri');
    const [R, B, G, P] = await Promise.all([getJSON('./roads.json', 0, .2), getJSON('./buildings.json', 0, .35), img('./ndvi.png'), getJSON('./pois.json', 0, .3)]);
    softShadows(); renderer = new T.WebGLRenderer({ canvas: $('#gl'), antialias: false, powerPreference: 'high-performance', stencil: false }); renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = .82; renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.info.autoReset = true;
    $('#gl').addEventListener('webglcontextlost', e => { e.preventDefault(); fail('The graphics memory was reset by iOS. Reload to continue; a lower graphics setting helps.'); });
    scene = new T.Scene(); cam = new T.PerspectiveCamera(60, 2, .15, 6000); cam.layers.enable(1); world = new World(scene, { aniso: Math.min(q.an, renderer.capabilities.getMaxAnisotropy()), texSize: q.tex }); bar(.45, 'Laying out 311 km of real roads'); await tick();
    world.loadCore(R, B, G, P); bar(.55, 'Placing shops, stops and landmarks'); await tick(); landmarks(); bar(.6, 'Raising Erciyes'); await tick();
    sky = new Sky(scene, renderer, world); sky.tod = set.time; phys = new CarPhysics(world); bar(.68, 'Rolling out the car');
    car = await loadCarModel('./car.glb', e => bar(.68 + .2 * Math.min(1, e.loaded / 1330000))); scene.add(car.root); car.paint(set.paint); lamps(); street = new Street(scene, world, { cars: q.cars, peds: q.peds, trees: q.trees, treeR: q.treeR, det: q.det, bal: q.bal }); fx(); mirror(); contact(); post = new Post(renderer); flames = new Flames(car, car.pipes);
    applyQ(); applySet(); place(PLACES[0]); layout(); bar(.92, 'Building the city centre'); await tick(); world.stream(phys.x, phys.z, q.view); while (world.work(24)) { bar(.92 + .08 * Math.min(1, world.cellMesh.size / 40)); await tick(); }
    step(.016, 0); if (!post.check(() => draw(.016))) console.warn('Effects are not supported here; drawing without them.'); post.cut();
    ui(); $('#load').hidden = true; $('#start').hidden = false; last = performance.now(); requestAnimationFrame(loop); world.liveStart(window.TILES).then(ok => { $('#net').textContent = ok ? 'Online: Talas and outer Kocasinan load as you drive.' : 'City-centre map only: the live map for Talas and outer Kocasinan is not reachable here.'; });
  } catch (e) { console.error(e); fail('The game could not start: ' + e.message); }
}
const tick = () => new Promise(r => setTimeout(r, 0)); function fail(t) { $('#load').hidden = false; $('#start').hidden = true; $('#msg').textContent = t; $('#again').hidden = false; playing = false; }

function landmarks() { // the gilded Atatürk statue stands near the clock tower; its exact spot is approximate
  const free = (x, z) => { for (let r = 0; r < 60; r += 3) for (let a = 0; a < 12; a++) { const X = x + Math.cos(a * .5236) * r, Z = z + Math.sin(a * .5236) * r; if (!world.onRoad(X, Z, null, 3.8) && !world.wallNear(X, Z, 4.5) && !world.within(X, Z)) return [X, Z]; } return [x, z]; }; const [x, z] = free(24, 44), g = new Geo(); statue(g, x, z, 2.6); const m = new T.Mesh(g.build(), world.mBld); m.castShadow = m.receiveShadow = true; scene.add(m); world.post(x, z, 3.2);
  world.landmarks.push({ name: 'Cumhuriyet Meydanı', x: 5, z: 40, r: 60 });
}
/* ---------- true mirror for wet streets: the ground is flat, so one extra low-resolution view from below is exact ---------- */
let mir; function mirror() { mir = { cam: new T.PerspectiveCamera(), rt: null, m: new T.Matrix4() }; mir.cam.matrixAutoUpdate = false; }
function mirrorPass() {
  const R = world.refl, on = q.refl && (q.dry && scale > .6 || sky.wet > .12); R.on.value = 0; if (!on) return; const w = Math.round(W * renderer.getPixelRatio() * q.refl), h = Math.round(H * renderer.getPixelRatio() * q.refl); if (!mir.rt) mir.rt = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType }); if (mir.rt.width !== w || mir.rt.height !== h) mir.rt.setSize(w, h); cam.updateMatrixWorld(); const e = cam.matrixWorld.elements, m = mir.cam.matrix.elements;
  for (let i = 0; i < 16; i++) m[i] = e[i]; m[1] = -e[1]; m[4] = -e[4]; m[6] = -e[6]; m[9] = -e[9]; m[13] = -e[13]; mir.cam.matrixWorldNeedsUpdate = true; const mc = mir.cam; mc.fov = cam.fov; mc.aspect = cam.aspect; mc.near = cam.near; mc.far = sky.wet > .12 ? 900 : 190; mc.updateProjectionMatrix(); sky.dome.scale.setScalar(mc.far / 3600);
  R.tex.value = null; R.on.value = 0; const au = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; const hv = street.halo.visible, dp = sky.dome.position.clone(); sky.dome.position.set(cam.position.x, -cam.position.y, cam.position.z); renderer.setRenderTarget(mir.rt); renderer.render(scene, mir.cam); renderer.setRenderTarget(null); sky.dome.position.copy(dp); sky.dome.scale.setScalar(1); street.halo.visible = hv; renderer.shadowMap.autoUpdate = au; R.tex.value = mir.rt.texture; R.on.value = 1; renderer.getDrawingBufferSize(R.res.value);
}

/* ---------- one finished picture ---------- */
function draw(dt) {
  mirrorPass(); if (!post.ok) { renderer.render(scene, cam); post.info = [renderer.info.render.calls, renderer.info.render.triangles]; return; }
  renderer.getDrawingBufferSize(dbs); post.size(dbs.x, dbs.y, post.maxS ?? q.ms); post.blur = set.blur; post.tier = scale < .62 ? Math.min(2, q.fx) : q.fx; post.render(scene, cam, sky, car, phys, dt, world.uniforms.uTime.value);
} const dbs = new T.Vector2();
function contact() { // tyre contact patches and the dark core under the body, which a shadow map alone cannot resolve
  const w = 128, h = 256, c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'), I = x.createImageData(w, h), box = (X, Z, a, b) => Math.hypot(Math.max(Math.abs(X) - a, 0), Math.max(Math.abs(Z) - b, 0)); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const X = (i / (w - 1) - .5) * 3, Z = (j / (h - 1) - .5) * 6, d = box(X, Z, .72, 1.85); let k = 1 - .66 * Math.exp(-d * d * 9); for (const [a, b] of [[.98, 1.49], [-.98, 1.49], [.98, -1.31], [-.98, -1.31]]) { const e = box(X - a, Z - b, .10, .07); k *= 1 - .92 * Math.exp(-e * 11); } const f = Math.min(1, (1.5 - Math.abs(X)) * 6, (3 - Math.abs(Z)) * 6); I.data[(j * w + i) * 4 + 3] = 255 * (1 - k) * Math.max(0, f); } x.putImageData(I, 0, 0);
  const t = new T.CanvasTexture(c); t.flipY = false; const m = new T.Mesh(new T.PlaneGeometry(3, 6).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: t, color: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.position.y = .012; m.renderOrder = -13; m.layers.set(1); car.root.add(m); car.shade = m;
}

/* ---------- lights, smoke, skid marks ---------- */
let spot, smoke, skid; function lamps() { spot = new T.SpotLight(0xfff3dc, 0, 95, .52, .55, 1.15); spot.position.set(0, .68, 2.0); spot.target.position.set(0, -.15, 16); car.root.add(spot, spot.target); }
function fx() {
  const n = 90, g = new T.BufferGeometry(); smoke = { n, i: 0, p: new Float32Array(n * 3), a: new Float32Array(n), s: new Float32Array(n), v: Array.from({ length: n }, () => [0, 0, 0]) }; smoke.p.fill(-99); g.setAttribute('position', smoke.bp = new T.BufferAttribute(smoke.p, 3)); g.setAttribute('al', smoke.ba = new T.BufferAttribute(smoke.a, 1)); g.setAttribute('sz', smoke.bs = new T.BufferAttribute(smoke.s, 1)); smoke.u = { h: { value: 400 }, c: { value: new T.Vector3(.8, .8, .8) } };
  smoke.m = new T.Points(g, new T.ShaderMaterial({ uniforms: smoke.u, transparent: true, depthWrite: false, vertexShader: 'attribute float al,sz;varying float vA;uniform float h;void main(){vA=al;vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=min(260.,sz*h/-p.z);gl_Position=projectionMatrix*p;}', fragmentShader: 'varying float vA;uniform vec3 c;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(c*c,vA*pow(max(0.,1.-d),1.4));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' })); smoke.m.frustumCulled = false; scene.add(smoke.m);
  const m = 700, sg = new T.BufferGeometry(); skid = { m, i: 0, p: new Float32Array(m * 12), a: new Float32Array(m * 4), last: [null, null] }; const ix = []; for (let i = 0; i < m; i++) ix.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3); sg.setAttribute('position', skid.bp = new T.BufferAttribute(skid.p, 3)); sg.setAttribute('al', skid.ba = new T.BufferAttribute(skid.a, 1)); sg.setIndex(ix); skid.mesh = new T.Mesh(sg, new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, vertexShader: 'attribute float al;varying float vA;void main(){vA=al;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float vA;void main(){gl_FragColor=vec4(.02,.02,.022,vA*.6);}' })); skid.mesh.frustumCulled = false; skid.mesh.renderOrder = -15; skid.mesh.layers.set(1); scene.add(skid.mesh);
}
function fxUpdate(dt) {
  const p = phys, sl = clamp((p.slipRl || 0) * 3 + Math.min(p.slipR, 1) * .7 + (p.hb && p.speed > 4 ? .8 : 0), 0, 1), wet = sky.wet, s = Math.sin(p.h), c = Math.cos(p.h), wv = [s * p.vx + c * p.vy, c * p.vx - s * p.vy];
  const spray = wet * clamp((p.speed - 7) / 25, 0, 1), dust = p.off > 3 ? clamp(p.speed / 15, 0, 1) : 0, rate = Math.max(sl > .25 ? sl : 0, spray, dust); smoke.acc = (smoke.acc || 0) + rate * dt * 46; const nt = sky.night; smoke.u.c.value.setScalar((dust && !spray ? .42 : .55) * (1 - nt * .85)); if (dust > .1 && !spray) smoke.u.c.value.set(.55, .47, .36).multiplyScalar(1 - nt * .85);
  while (smoke.acc > 1) { smoke.acc--; const i = smoke.i = (smoke.i + 1) % smoke.n, sd = Math.random() < .5 ? .95 : -.95; smoke.p[i * 3] = p.x - s * 1.4 + c * sd; smoke.p[i * 3 + 1] = .2; smoke.p[i * 3 + 2] = p.z - c * 1.4 - s * sd; smoke.a[i] = .34 * rate; smoke.s[i] = .7; smoke.v[i] = [wv[0] * .35 + (Math.random() - .5) * 1.4, .7 + Math.random(), wv[1] * .35 + (Math.random() - .5) * 1.4]; }
  for (let i = 0; i < smoke.n; i++) if (smoke.a[i] > .002) { const v = smoke.v[i], k = Math.exp(-dt * 1.4); for (let j = 0; j < 3; j++) { smoke.p[i * 3 + j] += v[j] * dt; v[j] *= k; } smoke.a[i] *= Math.exp(-dt * 1.7); smoke.s[i] += dt * 2.6; } else smoke.a[i] = 0; smoke.bp.needsUpdate = smoke.ba.needsUpdate = smoke.bs.needsUpdate = true;
  const mk = p.off < .5 && wet < .5 && (sl > .3 || p.brk > .95 && p.speed > 10); [.95, -.95].forEach((sd, w) => { const x = p.x - s * 1.31 + c * sd, z = p.z - c * 1.31 - s * sd, L = skid.last[w]; if (!mk) { skid.last[w] = null; return; } if (!L) { skid.last[w] = [x, z]; return; } if (Math.hypot(x - L[0], z - L[1]) < .35) return; const dx = x - L[0], dz = z - L[1], q = Math.hypot(dx, dz), nx = -dz / q * .12, nz = dx / q * .12, i = skid.i = (skid.i + 1) % skid.m; skid.p.set([L[0] + nx, .012, L[1] + nz, L[0] - nx, .012, L[1] - nz, x + nx, .012, z + nz, x - nx, .012, z - nz], i * 12); skid.a.fill(clamp(sl, .35, 1), i * 4, i * 4 + 4); skid.last[w] = [x, z]; skid.bp.needsUpdate = skid.ba.needsUpdate = true; });
}

/* ---------- placing the car ---------- */
function findRoad(x, z, R = 500) { let b = null, bd = R; for (const r of world.roads) { if (!r.drive || r.cls > 5 || r.len < 25 || r.rnd) continue; for (let s = 6; s < r.len; s += 8) { const q = world.at(r, s), d = Math.hypot(q.x - x, q.z - z) + r.cls * 2; if (d < bd) { bd = d; b = { r, s }; } } } return b; }
function put(x, z, R) { const f = findRoad(x, z, R); if (!f) return false; const { r } = f, s = clamp(f.s, 8, r.len - 6), q0 = world.at(r, s), off = r.one ? 0 : Math.min(r.w / 4, r.cls > 3 ? 1.1 : 2); phys.reset(q0.x - q0.dz * off, q0.z + q0.dx * off, Math.atan2(q0.dx, q0.dz)); if (street) street.clear(); camInit = true; return true; }
async function place(p) {
  if (p[3]) { if (!world.live.on) { toast('Needs the online map. Open the installed version with an internet connection.'); return; } toast('Loading ' + p[0] + '…'); for (let i = 0; i < 60 && !world.liveReady(p[1], p[2]); i++) { world.liveUpdate(p[1], p[2], 10); await new Promise(r => setTimeout(r, 250)); } if (!world.liveReady(p[1], p[2])) { toast('The live map did not answer. Try again in a moment.'); return; } }
  if (put(p[1], p[2], p[3] ? 900 : 300)) { if (playing) toast(p[0]); world.stream(phys.x, phys.z, q.view); }
}
/* ---------- settings ---------- */
function applyQ() { q = QUAL[set.q]; scale = 1; world.castR = q.cast; sky.fogN = q.fog[0]; sky.fogF = q.fog[1]; sky.sun.castShadow = !!q.shadow; if (q.shadow) sky.shadow(q.shadow, q.sr); Object.assign(street.o, { cars: Math.round(q.cars * set.traffic), peds: Math.round(q.peds * Math.min(1, set.traffic)), trees: q.trees, treeR: q.treeR, det: q.det, bal: q.bal }); street.peds.length = Math.min(street.peds.length, street.o.peds); street.last.set(1e9, 0, 0); layout(); }
function applySet() { car.paint(set.paint); snd.vol = set.vol; phys.assist = set.assist; sky.speed = set.cycle ? 1 / 180 : 0; sky.rainT = set.weather === 'Rain' ? 1 : 0; app.dataset.steer = set.steer; $('#fps').hidden = !set.fps; }
function layout() {
  const w = innerWidth, h = innerHeight; rot = h > w; W = rot ? h : w; H = rot ? w : h; app.style.width = W + 'px'; app.style.height = H + 'px'; app.style.transform = rot ? `translateX(${w}px) rotate(90deg)` : ''; app.classList.toggle('rot', rot);
  if (renderer) { renderer.setPixelRatio(Math.min(devicePixelRatio || 1, q.px) * scale); renderer.setSize(W, H, false); if (cam) { cam.aspect = W / H; cam.updateProjectionMatrix(); } if (smoke) smoke.u.h.value = H * renderer.getPixelRatio() * .9; if (street) street.halo.material.uniforms.h.value = H * renderer.getPixelRatio() * .9; }
}
addEventListener('resize', layout); addEventListener('orientationchange', () => setTimeout(layout, 250));

/* ---------- controls ---------- */
const loc = e => rot ? [e.clientY, innerWidth - e.clientX] : [e.clientX, e.clientY]; // screen -> game coordinates when the view is turned
const centre = el => { let x = 0, y = 0, e = el; while (e && e !== app) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; } return [x + el.offsetWidth / 2, y + el.offsetHeight / 2]; };
function hold(el, on, off, move) { let id = null; el.addEventListener('pointerdown', e => { e.preventDefault(); if (id !== null) return; id = e.pointerId; try { el.setPointerCapture(id); } catch { } el.classList.add('on'); on(e); }); el.addEventListener('pointermove', e => { if (e.pointerId === id && move) move(e); }); const up = e => { if (e.pointerId !== id) return; id = null; el.classList.remove('on'); off(e); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up); }
let wheelA = 0, wheelHeld = false;
function controls() {
  const wh = $('#wheel'); let a0 = 0, w0 = 0; const ang = e => { const [x, y] = loc(e), [cx, cy] = centre(wh); return Math.atan2(y - cy, x - cx); }; hold(wh, e => { a0 = ang(e); w0 = wheelA; wheelHeld = true; }, () => { wheelHeld = false; }, e => { let a = ang(e), d = a - a0; d = Math.atan2(Math.sin(d), Math.cos(d)); a0 = a; wheelA = clamp(wheelA + d, -1.8, 1.8); });
  const sl = $('#slide'); let x0 = 0; hold(sl, e => { x0 = loc(e)[0] - raw.slide * W * .10; }, () => { raw.slideHeld = false; }, e => { raw.slideHeld = true; raw.slide = clamp((loc(e)[0] - x0) / (W * .10), -1, 1); if (Math.abs(raw.slide) === 1) x0 = loc(e)[0] - raw.slide * W * .10; });
  const pedal = (el, k) => { const v = e => { const [, y] = loc(e), [, cy] = centre(el), h = el.offsetHeight; return clamp(1.05 - (y - (cy - h / 2)) / h * .75, .35, 1); }; hold(el, e => { raw[k] = v(e); }, () => { raw[k] = 0; }, e => { raw[k] = v(e); }); }; pedal($('#gas'), 'thr'); pedal($('#brake'), 'brk');
  hold($('#hb'), () => raw.hb = 1, () => raw.hb = 0); hold($('#left'), () => raw.l = 1, () => raw.l = 0); hold($('#right'), () => raw.r = 1, () => raw.r = 0); hold($('#horn'), () => snd.horn(true), () => snd.horn(false));
  $('#cam').onclick = nextCam; $('#lamp').onclick = () => { lights = lights === 'auto' ? (isLit() ? 'off' : 'on') : lights === 'on' ? 'off' : 'on'; }; $('#pause').onclick = () => openMenu(true); $('#reset').onclick = () => { put(phys.x, phys.z, 2500); toast('Back on the road'); };
  const K = { ArrowUp: 'thr', KeyW: 'thr', ArrowDown: 'brk', KeyS: 'brk', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', Space: 'hb' }; const kd = v => e => { if (e.target.tagName === 'INPUT') return; const k = K[e.code]; if (k) { raw.keys[k] = v; e.preventDefault(); } if (v && !e.repeat) { if (e.code === 'KeyC') nextCam(); if (e.code === 'KeyL') $('#lamp').click(); if (e.code === 'KeyR') $('#reset').click(); if (e.code === 'Escape' && playing) openMenu(!menu); } }; addEventListener('keydown', kd(1)); addEventListener('keyup', kd(0));
  document.addEventListener('gesturestart', e => e.preventDefault()); document.addEventListener('touchmove', e => { if (!e.target.closest('.scroll')) e.preventDefault(); }, { passive: false }); document.addEventListener('contextmenu', e => e.preventDefault()); document.addEventListener('dblclick', e => e.preventDefault());
  addEventListener('deviceorientation', e => { if (e.beta === null) return; const o = screen.orientation ? screen.orientation.angle : window.orientation || 0; let t = rot ? e.beta : (o === 90 ? e.beta : -e.beta); raw.tilt = clamp(t / 30, -1, 1); }); document.addEventListener('visibilitychange', () => { if (document.hidden && playing) openMenu(true); });
}
const shapeS = x => x * (.58 + .42 * x * x); // gentle around the centre, full lock at the end
function readInput(dt) {
  const k = raw.keys, sp = phys.speed, back = 5 + Math.min(9, sp * .5); if (!wheelHeld) wheelA -= wheelA * Math.min(1, dt * back); if (!raw.slideHeld) raw.slide -= raw.slide * Math.min(1, dt * (back + 4)); let s = 0; const lr = (raw.r || k.r ? 1 : 0) - (raw.l || k.l ? 1 : 0), rate = lr ? 3.6 - Math.min(1.8, sp * .045) : 6.5; raw.but = (raw.but || 0) + clamp(lr - (raw.but || 0), -dt * rate, dt * rate);
  if (set.steer === 'wheel') s = shapeS(wheelA / 1.8) * set.sens; else if (set.steer === 'slide') s = shapeS(raw.slide) * set.sens; else if (set.steer === 'tilt') { raw.ts = (raw.ts || 0) + (raw.tilt - (raw.ts || 0)) * Math.min(1, dt * 14); s = shapeS(clamp(Math.sign(raw.ts) * Math.max(0, Math.abs(raw.ts) - .03) * 1.08, -1, 1)) * set.sens; } if (raw.but) s += raw.but * (set.steer === 'buttons' ? set.sens : 1);
  inp.steer = -clamp(s, -1, 1); inp.thr = Math.max(raw.thr || 0, k.thr || 0); inp.brk = Math.max(raw.brk || 0, k.brk || 0); inp.hb = raw.hb || k.hb ? 1 : 0; $('#wheel svg').style.transform = `rotate(${set.steer === 'wheel' && !raw.but ? wheelA : -inp.steer * 1.8}rad)`; $('#knob').style.transform = `translateX(${raw.slide * 62}px)`;
}
/* ---------- cameras ---------- */
let camInit = true, cy = 0, cd = 5.6, look = new T.Vector3(), shake = 0; function nextCam() { camMode = (camMode + 1) % CAMS.length; camInit = true; toast(CAMS[camMode] + ' camera'); }
let cyv = 0, ch = 0, lat = 0; const fw = new T.Vector3();
function camera(dt, t) {
  const p = phys, X = p.rx ?? p.x, Z = p.rz ?? p.z, hd = p.rh ?? p.h, s = Math.sin(hd), c = Math.cos(hd), sp = p.speed, gy = p.rgy || 0; shake = Math.max(0, shake - dt * 2.6); const sh = shake * .09, jx = Math.sin(t * .071) * sh, jy = Math.sin(t * .093 + 1) * sh; let fov = 58; car.glass.opacity = .42; ch += (gy - ch) * Math.min(1, dt * 8);
  if (!playing) { const a = t * .00012 + 2.2, R = 7.2; cam.position.set(X + Math.sin(a) * R, 1.7 + Math.sin(t * .0002) * .4, Z + Math.cos(a) * R); look.set(X, 1.1, Z); cam.up.copy(UP); cam.lookAt(look); }
  else if (camMode >= 2) { const cock = camMode === 2, ey = (cock ? 1.0 : 1.14) + gy + p.heave * .8, ez = cock ? .40 : .78; cam.position.set(X + s * ez + jx, ey + jy, Z + c * ez); lat += (clamp(p.r * .05 + p.steer * .10, -.12, .12) - lat) * Math.min(1, dt * 5); const ya = hd + (cock ? lat : lat * .4); look.set(X + Math.sin(ya) * 20, ey - (cock ? 1.55 : 1.3) - p.pitch * 12, Z + Math.cos(ya) * 20); cam.up.copy(UP); cam.lookAt(look); cam.rotateZ(p.roll * .45); fov = (cock ? 67 : 64) + Math.min(14, sp * .16); if (cock) car.glass.opacity = .06; }
  else { // chase: yaw follows through a damped spring aimed between nose and direction of travel, so slides are visible and nothing snaps
    const far = camMode === 1, B = far ? 8.8 : 5.5, Ht = far ? 3.0 : 1.86, slip = sp > 3 && p.vx > 1 ? Math.atan2(p.vy, p.vx) : 0, aim = hd + slip * .62; if (camInit) { cy = aim; cyv = 0; cd = B; } let d = aim - cy; d = Math.atan2(Math.sin(d), Math.cos(d)); const w = 6.2 + Math.min(4, sp * .08), n = Math.max(1, Math.ceil(dt / .008)), q = dt / n; for (let i = 0; i < n; i++) { cyv += (w * w * d - 2 * w * cyv) * q; const st = cyv * q; cy += st; d -= st; } let want = B + clamp(p.ax * .055, -.55, .65) + sp * .010; const bx = -Math.sin(cy), bz = -Math.cos(cy); for (let k = 1.5; k < want + .8; k += .7) if (world.wallNear(X + bx * k, Z + bz * k, .45)) { want = Math.max(2.6, k - .8); break; } cd += (want - cd) * Math.min(1, dt * (want < cd - .6 ? 11 : 3)); lat += (clamp(p.ay * .012, -.16, .16) - lat) * Math.min(1, dt * 3);
    cam.position.set(X + bx * cd - bz * lat + jx, Ht * (.62 + .38 * cd / B) + ch + jy, Z + bz * cd + bx * lat); look.set(X - bx * (far ? 2.6 : 2.2) + s * .9, (far ? 1.15 : 1.0) + ch, Z - bz * (far ? 2.6 : 2.2) + c * .9); cam.up.copy(UP); cam.lookAt(look); cam.rotateZ(p.roll * .22); fov = 56 + Math.min(19, sp * .23); }
  if (camInit) { cam.fov = fov; camInit = false; post && post.cut(); } cam.fov += (fov - cam.fov) * Math.min(1, dt * 3.5); cam.updateProjectionMatrix();
} const UP = new T.Vector3(0, 1, 0);
/* ---------- HUD ---------- */
let toastT = 0, hudT = 0, mapT = 0, lmLast = ''; function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); toastT = 2.6; }
const isLit = () => lights === 'on' || (lights === 'auto' && (sky.night > .25 || sky.rain > .5));
function hud(dt) {
  if (toastT > 0 && (toastT -= dt) <= 0) $('#toast').classList.remove('on'); hudT += dt; if (hudT > .07) { hudT = 0; $('#kmh').textContent = Math.round(Math.abs(phys.vx) * 3.6); $('#gear').textContent = phys.rev ? 'R' : phys.speed < .4 && !inp.thr ? 'N' : phys.gear; $('#rpm').style.strokeDashoffset = 236 * (1 - phys.rpm / 8600); $('#rpm').style.stroke = phys.rpm > 7500 ? '#ff4a36' : '#fff'; const n = phys.street && phys.off < 12 ? phys.street.r.name : ''; const e = $('#street'); if (e.textContent !== n) { e.textContent = n; e.hidden = !n; } $('#lamp').classList.toggle('on', isLit()); const h = Math.floor(sky.tod), m = Math.floor(sky.tod % 1 * 60); $('#clock').textContent = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    let b = null, bd = 1e9; for (const l of world.landmarks) { if (l.minor) continue; const d = Math.hypot(l.x - phys.x, l.z - phys.z) - l.r; if (d < 14 && d < bd) { bd = d; b = l; } } const t = b ? b.name : ''; const L = $('#place'); if (t !== lmLast) { lmLast = t; if (t) L.textContent = t; L.classList.toggle('on', !!t); } }
  mapT += dt; if (mapT > .09) { mapT = 0; minimap(); }
}
function minimap() {
  const cv = $('#map'), S = cv.width, x = cv.getContext('2d'), R = 230 + phys.speed * 3, k = S / 2 / R, p = phys; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, S, S); x.save(); x.beginPath(); x.arc(S / 2, S / 2, S / 2 - 2, 0, 7); x.clip(); x.fillStyle = 'rgba(22,24,27,.82)'; x.fillRect(0, 0, S, S); const a = p.h, c = Math.cos(a + Math.PI), s = Math.sin(a + Math.PI); x.setTransform(c * k, -s * k * -1 * -1, s * k, c * k, 0, 0); x.setTransform(k * c, k * s, -k * s, k * c, S / 2, S / 2 + S * .14); x.translate(-p.x, -p.z);
  const seen = new Set(), G = 32, n = Math.ceil(R * 1.3 / G), gx = Math.floor(p.x / G), gz = Math.floor(p.z / G); x.lineCap = 'round'; const L = [[], [], []]; for (let i = -n; i <= n; i += 1) for (let j = -n; j <= n; j += 1) for (const r of world.rgrid.get((gx + i) + ',' + (gz + j)) || []) if (!seen.has(r) && r.drive) { seen.add(r); L[r.cls < 2 ? 2 : r.cls < 4 ? 1 : 0].push(r); }
  L.forEach((g, i) => { x.strokeStyle = ['#767c84', '#c9cdd2', '#ffc53d'][i]; x.lineWidth = [5, 8, 10][i]; x.beginPath(); for (const r of g) { x.moveTo(r.pts[0][0], r.pts[0][1]); for (let q = 1; q < r.pts.length; q++) x.lineTo(r.pts[q][0], r.pts[q][1]); } x.stroke(); }); x.restore(); x.setTransform(1, 0, 0, 1, 0, 0); x.translate(S / 2, S / 2 + S * .14); x.fillStyle = '#ff4a36'; x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, -13); x.lineTo(9, 11); x.lineTo(0, 6); x.lineTo(-9, 11); x.closePath(); x.fill(); x.stroke();
}
/* ---------- menu ---------- */
function openMenu(on) { menu = on; $('#menu').hidden = !on; app.classList.toggle('menu', on); if (on) { raw.thr = raw.brk = raw.hb = 0; raw.keys = {}; syncUI(); } }
const seg = (id, opts, get, on) => { const e = $(id); e.innerHTML = ''; for (const o of opts) { const b = document.createElement('button'); b.type = 'button'; b.textContent = o[0].toUpperCase() + o.slice(1); b.dataset.v = o; b.onclick = () => { on(o); syncUI(); save(); }; e.append(b); } e._get = get; };
const segs = ['#s-q', '#s-steer', '#s-w', '#s-paint', '#s-tr', '#s-as']; function syncUI() { for (const s of segs) { const e = $(s); if (e._get) for (const b of e.children) b.setAttribute('aria-pressed', String(b.dataset.v === e._get())); } $('#s-time').value = sky.tod; $('#s-cycle').checked = set.cycle;  $('#s-auto').checked = set.auto; $('#s-blur').checked = set.blur; $('#s-fps').checked = set.fps; $('#s-vol').value = set.vol; $('#s-sens').value = set.sens; }
async function tiltOK() { try { if (window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) return (await DeviceOrientationEvent.requestPermission()) === 'granted'; return 'DeviceOrientationEvent' in window; } catch { return false; } }
function ui() {
  controls(); seg('#s-q', Object.keys(QUAL), () => set.q, v => { set.q = v; applyQ(); }); seg('#s-steer', ['wheel', 'slide', 'buttons', 'tilt'], () => set.steer, async v => { if (v === 'tilt' && !await tiltOK()) { toast('Tilt steering is not allowed here'); return; } set.steer = v; applySet(); syncUI(); save(); }); seg('#s-as', ASSIST.slice().reverse(), () => ASSIST[set.assist], v => { set.assist = ASSIST.indexOf(v); applySet(); }); seg('#s-w', ['Clear', 'Rain'], () => set.weather, v => { set.weather = v; applySet(); }); seg('#s-paint', Object.keys(PAINTS), () => set.paint, v => { set.paint = v; applySet(); }); seg('#s-tr', ['Off', 'Light', 'Normal'], () => ['Off', 'Light', 'Normal'][set.traffic * 2], v => { set.traffic = ['Off', 'Light', 'Normal'].indexOf(v) / 2; applyQ(); });
  const on = (id, ev, f) => $(id).addEventListener(ev, e => { f(e.target); save(); }); on('#s-time', 'input', e => { sky.tod = set.time = +e.value; sky.force = true; }); on('#s-cycle', 'change', e => { set.cycle = e.checked; applySet(); }); on('#s-blur', 'change', e => { set.blur = e.checked; }); on('#s-auto', 'change', e => { set.auto = e.checked; if (!e.checked) { scale = 1; layout(); } }); on('#s-fps', 'change', e => { set.fps = e.checked; applySet(); }); on('#s-vol', 'input', e => { set.vol = +e.value; applySet(); }); on('#s-sens', 'input', e => { set.sens = +e.value; });
  const pl = $('#places'); for (const p of PLACES) { const b = document.createElement('button'); b.type = 'button'; b.textContent = p[0] + (p[3] ? ' (online)' : ''); b.onclick = () => { openMenu(false); place(p); }; pl.append(b); }
  $('#resume').onclick = () => openMenu(false); $('#go').onclick = () => { snd.start(); playing = true; $('#start').hidden = true; app.classList.add('play'); camInit = true; street.fresh = 2; try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => { }); } catch { } toast('Hold the pedal to go'); }; syncUI();
}
/* ---------- main loop ---------- */
let last = 0, ft = 16, ftN = 0, strT = 0, edge = 0; const foc = new T.Vector3(), vel = new T.Vector3();
function step(dt, t) {
  readInput(dt); if (!playing) { inp.thr = inp.brk = inp.steer = 0; } phys.update(dt, inp, sky.wet); street.update(dt, phys, cam, sky.night); if (phys.impact > 1) { snd.hit(phys.impact); shake = Math.min(1.4, shake + phys.impact * .12); if (phys.impact > 5 && navigator.vibrate) navigator.vibrate(40); }
  car.shade.position.y = .012 + (phys.rgy || 0); flames.update(dt, phys, phys.shifted > 0 && phys.thr > .7, snd); if (phys.shifted) { if (phys.thr > .7 && phys.shifted > 0) shake = Math.max(shake, .18); phys.shifted = 0; } street.halos(sky.night, phys, isLit()); poseCar(car, phys, isLit(), phys.brk > .06 || phys.hb); spot.intensity = isLit() ? 420 * (.25 + .75 * Math.max(sky.night, sky.rain * .4)) : 0; fxUpdate(dt); camera(dt, t); foc.set(phys.x, 0, phys.z); vel.set(Math.sin(phys.h) * phys.vx, 0, Math.cos(phys.h) * phys.vx); sky.update(dt, cam, foc.addScaledVector(vel, .5), vel);
  strT += dt; if (strT > .35) { strT = 0; rescue(); world.stream(phys.x, phys.z, q.view); world.liveUpdate(phys.x + vel.x * 8, phys.z + vel.z * 8, Math.max(700, q.view)); const b = world.coreBox, o = Math.max(b[0] - phys.x, phys.x - b[2], b[1] - phys.z, phys.z - b[3]); if (!world.live.on && o > 30) { if (o > 160) { put(phys.x, phys.z, 2500); toast('End of the offline map'); } else if (!edge) { edge = 1; toast('End of the offline map ahead'); } } else edge = 0; } world.work(4);
}
function rescue() { // if a hard crash ever wedges the car inside a building, put it back on the street
  const k = Math.floor(phys.x / 256) + ',' + Math.floor(phys.z / 256); for (const b of world.cellB.get(k) || []) if (!b.skip && inside(b.ring, phys.x, phys.z)) { put(phys.x, phys.z, 600); toast('Back on the road'); return; } }
function loop(t) {
  requestAnimationFrame(loop); let dt = (t - last) / 1000; last = t; if (dt > .25) dt = .016; if (!menu) step(Math.min(dt, .06), t); snd.update(phys, sky.wet, sky.rain, camMode === 2, menu || !playing); hud(dt); world.uniforms.uTime.value += dt; draw(dt);
  ft += (dt * 1000 - ft) * .05; if (++ftN > 90) { ftN = 0; if (set.auto && playing && !menu) { const o = scale; if (ft > 21 && scale > .55) scale *= .88; else if (ft < 17.6 && scale < 1) scale = Math.min(1, scale * 1.06); if (o !== scale) layout(); } if (set.fps) $('#fps').textContent = Math.round(1000 / ft) + ' fps · ' + post.info[0] + ' draws · ' + Math.round(post.info[1] / 1000) + 'k tris · ' + renderer.getPixelRatio().toFixed(2) + 'x'; }
}
window.GAME = { step, get: () => ({ world, sky, street, phys, car, cam, scene, renderer, set, inp, raw, snd }), place, PLACES, put, setCam: i => { camMode = i; camInit = true; }, play: () => { playing = true; app.classList.add('play'); $('#start').hidden = true; camInit = true; }, applySet, applyQ, render: (dt = .0167) => draw(dt), post: () => post, flames: () => flames, hud };
boot();
