// Player car. Four independent wheels: spring, damper and anti-roll bar give each tyre its own load; each tyre has its own
// spin, slip ratio and slip angle; grip is shared between steering and driving (friction circle) and fades past the peak.
import * as T from './vendor.js';
const G = 9.81, M = 1460, IZ = 2050, IX = 520, IY = 1750, LF = 1.40, LR = 1.40, WB = LF + LR, TW = .98, HCG = .44, RW = .38, IW = 1.5, HALF_W = 1.08;
const KS = [35000, 39000], CS = [3400, 3700], ARB = [21000, 16000], RATIO = [0, 3.85, 2.52, 1.83, 1.41, 1.14, .94, .77], FINAL = 3.7, REV = 3.4, IDLE = 950, RED = 8200;
const TQ = [[0, 260], [1000, 340], [2000, 470], [3500, 590], [5000, 620], [6500, 590], [7600, 510], [8200, 410], [8700, 0]];
const torque = r => { for (let i = 1; i < TQ.length; i++) if (r < TQ[i][0]) { const a = TQ[i - 1], b = TQ[i]; return a[1] + (b[1] - a[1]) * (r - a[0]) / (b[0] - a[0]); } return 0; };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
const WX = [TW, -TW, TW, -TW], WZ = [LF, LF, -LR, -LR]; // wheel positions: left/right (x to the left), front/rear
const grip = s => s < 1 ? Math.sin(s * 1.5708) * (1 + .0 * s) : Math.max(.80, 1 - .13 * (s - 1) / (1 + .35 * (s - 1))); // rises to a peak at s = 1, then slides

export class CarPhysics {
  constructor(world) { this.w = world; this.assist = 1; this.reset(0, 0, 0); } // assist: 2 full, 1 sport, 0 off
  reset(x, z, h) { Object.assign(this, { x, z, h, vx: 0, vy: 0, r: 0, steer: 0, gear: 1, rpm: IDLE, shift: 0, ax: 0, ay: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0, heave: 0, heaveV: 0, slipR: 0, slipF: 0, slipRl: 0, thr: 0, brk: 0, hb: 0, rev: false, stopT: 0, onRoad: true, impact: 0, off: 0, odo: 0, acc: 0, tcs: 0, abs: 0, held: 0 }); this.om = [0, 0, 0, 0]; this.spin = [0, 0, 0, 0]; this.Fz = [3600, 3600, 3600, 3600]; this.gy = [0, 0, 0, 0]; this.gt = [0, 0, 0, 0]; this.comp = [0, 0, 0, 0]; this.ws = [0, 0, 0, 0]; this.street = null; this.prev = null; this.surf = [1, 1, 1, 1]; this.lat = [0, 0, 0, 0]; }
  get speed() { return Math.hypot(this.vx, this.vy); }
  sense() { // what is under each wheel, once per frame
    const s = Math.sin(this.h), c = Math.cos(this.h), n = this.w.nearest(this.x, this.z, true); this.street = n && n.d < n.r.w / 2 + 14 ? n : null; this.off = n ? n.d - n.r.w / 2 : 9; this.onRoad = this.off < .4; for (let i = 0; i < 4; i++) { const x = this.x + s * WZ[i] + c * WX[i], z = this.z + c * WZ[i] - s * WX[i], q = this.w.nearest(x, z, true), o = q ? q.d - q.r.w / 2 : 9; this.surf[i] = o < .4 ? 1 : o < 3 ? .95 : .62; this.gt[i] = this.w.heightAt ? this.w.heightAt(x, z) : 0; if (o > 3) this.gt[i] += .022 * Math.sin(x * 2.1) * Math.sin(z * 1.7); }
  }
  update(dt, inp, wet) {
    this.impact = 0; this.sense(); this.acc += Math.min(dt, .1); const H = 1 / 300; let n = 0; while (this.acc >= H) { this.acc -= H; this.prev = [this.x, this.z, this.h]; this.step(H, inp, wet); if (++n % 2 === 0) this.collide(); } this.alpha = this.acc / H;
  }
  pose() { if (!this.prev) return [this.x, this.z, this.h]; const a = this.alpha, p = this.prev; return [lerp(p[0], this.x, a), lerp(p[1], this.z, a), lerp(p[2], this.h, a)]; } // drawn between two physics steps: no judder
  step(dt, inp, wet) {
    let thr = inp.thr, brk = inp.brk; const sp = this.speed, v = Math.abs(this.vx);
    // brake at a standstill engages reverse, gas engages drive again
    if (sp < .7) { this.stopT += dt; if (brk > .25 && !this.rev && this.stopT > .22) { this.rev = true; this.gear = 1; } if (thr > .1 && this.rev) this.rev = false; } else this.stopT = 0; if (this.rev) { const t = thr; thr = brk; brk = this.vx > .6 ? Math.max(t, brk) : t; if (this.vx > .6) thr = 0; }
    this.thr += (thr - this.thr) * (1 - Math.exp(-dt * (thr > this.thr ? 9 : 22))); this.brk += (brk - this.brk) * (1 - Math.exp(-dt * 16)); this.hb = inp.hb ? 1 : 0;
    // steering: rack follows the thumb with a short, speed-dependent lag; lock is matched to what the tyres can use
    const mu0 = 1.10 * lerp(1, .70, wet), lim = clamp(Math.atan(WB * mu0 * G / Math.max(20, sp * sp)) + .055, .07, .61); let want = inp.steer * lim; const beta = sp > 3 ? Math.atan2(this.vy, v) : 0; if (this.vx > 5) { const cast = Math.atan2(this.vy + LF * this.r, v); want = clamp(want + cast * (this.assist ? .55 : .25) * clamp((Math.abs(beta) - .03) * 9, 0, 1), -.62, .62); } // castor effect turns the wheels into a slide
    const rate = lerp(5.2, 2.0, clamp(sp / 45, 0, 1)), ds = clamp((want - this.steer) * 24, -rate, rate); this.steer += ds * dt;
    // engine, clutch, 7-speed dual-clutch gearbox
    const ratio = (this.rev ? REV : RATIO[this.gear]) * FINAL, wd = (this.om[0] + this.om[1]) * .15 + (this.om[2] + this.om[3]) * .35, wrpm = Math.abs(wd) * 9.549 * ratio, road = v / RW * 9.549; const clutch = wrpm < 2500 ? IDLE + this.thr * 2700 : 0, tgt = Math.max(IDLE, wrpm, clutch); this.rpm += clamp(tgt - this.rpm, -(this.shift > 0 ? 42000 : 16000) * dt, 15000 * dt); this.rpm = clamp(this.rpm, IDLE * .96, RED + 300); this.held += dt;
    if (this.shift > 0) this.shift -= dt; else if (!this.rev) { const k = clamp(this.thr * 1.08, 0, 1), up = lerp(2900, 7950, k ** 1.5), dn = lerp(1450, 4700, k ** 1.6), rr = road * ratio; if (Math.min(rr * 1.06, wrpm) > up && this.gear < 7 && this.held > .28) { this.gear++; this.shift = .075; this.shifted = 1; this.held = 0; } else if (rr < dn && this.gear > 1 && road * RATIO[this.gear - 1] * FINAL < up * .90 && this.held > .22) { this.gear--; this.shift = .07; this.shifted = -1; this.held = 0; } }
    let Te = this.shift > 0 ? 0 : torque(this.rpm) * this.thr; if (this.rpm > RED + 80) Te = 0; const eb = this.thr < .06 ? (38 + this.rpm * .0125) * clamp(v / 4, 0, 1) : 0; if (this.rev && this.vx < -11) Te = 0;
    // driver aids
    const sr = Math.max(this.kap ? Math.abs(this.kap[2]) : 0, this.kap ? Math.abs(this.kap[3]) : 0); this.tcs = 0; if (this.assist && !this.hb) { const lm = this.assist === 2 ? .085 : .17; if (sr > lm && this.vx > -.5) { const c = clamp(1 - (sr - lm) * (this.assist === 2 ? 9 : 5), .12, 1); Te *= c; this.tcs = 1 - c; } }
    const dirn = this.rev ? -1 : 1, Tax = (Te * .90 - eb) * ratio * dirn, Td = [Tax * .15, Tax * .15, Tax * .35, Tax * .35], lk = clamp((this.om[2] - this.om[3]) * 42, -900, 900); Td[2] -= lk; Td[3] += lk; // limited-slip rear differential
    // body: heave, pitch, roll on four springs; load transfer comes from here
    const s = Math.sin(this.h), c = Math.cos(this.h); let FxT = 0, FyT = 0, Mz = 0, Fh = 0, Mp = 0, Mr = 0; const aero = .95 * v * v; this.kap = this.kap || [0, 0, 0, 0]; let sf = 0, sb = 0;
    // spring compression at each wheel = ground height - body height there (body: heave, pitch about the left axis, roll about the forward axis)
    const cmp = [0, 0, 0, 0]; for (let i = 0; i < 4; i++) { this.gy[i] += clamp(this.gt[i] - this.gy[i], -1.6 * dt, 1.6 * dt); cmp[i] = this.gy[i] - this.heave + this.pitch * WZ[i] - this.roll * WX[i]; }
    for (let i = 0; i < 4; i++) { const a = i >> 1, cv = (cmp[i] - this.comp[i]) / dt; this.Fz[i] = clamp(M * G * .25 + KS[a] * cmp[i] + CS[a] * clamp(cv, -2.2, 2.2) + ARB[a] * (cmp[i] - cmp[i ^ 1]) * .5, 0, 15000); } this.comp = cmp;
    for (let i = 0; i < 4; i++) {
      const F = i < 2, d = F ? this.steer : 0, cd = Math.cos(d), sd = Math.sin(d), ux = this.vx - this.r * WX[i], uy = this.vy + this.r * WZ[i], lx = ux * cd + uy * sd, ly = uy * cd - ux * sd, Fz = this.Fz[i] + aero * (F ? .22 : .28), mu = mu0 * this.surf[i] * (1.06 - Fz * .0000165) * (F ? 1 : 1.05), cap = mu * Fz + 1;
      const den = Math.max(Math.abs(lx), 2.6), KP = .105, AP = .135; const k = (this.om[i] * RW - lx) / den, al = ly / den, sx = k / KP, sy = al / AP, S = Math.hypot(sx, sy) + 1e-6, f = grip(S) * cap; let Fx = f * sx / S, Fy = -f * sy / S; this.kap[i] = k;
      // tyres take a little distance to build side force
      const rl = 1 - Math.exp(-(Math.abs(lx) + 2) * dt / .15); this.lat[i] += (Fy - this.lat[i]) * rl; Fy = this.lat[i]; const tot = Math.hypot(Fx, Fy); if (tot > cap) { Fx *= cap / tot; Fy *= cap / tot; }
      // wheel spin, solved implicitly so it stays stable at walking pace
      let Tb = this.brk * (F ? 3350 : 2050); if (!F && this.hb) Tb += 3600; if (Tb > 0 && this.assist && Math.abs(lx) > 2 && !(this.hb && !F)) { const lock = -k * Math.sign(lx || 1); if (lock > .10) { Tb *= clamp(1 - (lock - .10) * 14, .12, 1); this.abs = 1; } } const dF = f / S / KP / den * RW, base = this.om[i] + dt * (Td[i] - RW * Fx) / (IW + dt * RW * dF); const db = Tb * dt / (IW + dt * RW * dF); this.om[i] = Math.abs(base) <= db ? 0 : base - Math.sign(base) * db;
      const rr = -.012 * Fz * clamp(lx, -1, 1) * (this.surf[i] < .7 ? 5 : 1); const X = (Fx + rr) * cd - Fy * sd, Y = (Fx + rr) * sd + Fy * cd; FxT += X; FyT += Y; Mz += Y * WZ[i] - X * WX[i]; const slide = clamp(S - 1.05, 0, 3) * clamp(sp / 4, 0, 1) * (Fz > 200 ? 1 : 0); if (F) sf = Math.max(sf, slide); else sb = Math.max(sb, slide); this.spin[i] += this.om[i] * dt;
    }
    this.slipF = lerp(this.slipF, sf * .16, dt * 14); this.slipRl = lerp(this.slipRl, sb * .16, dt * 14); this.slipR = lerp(this.slipR, clamp(Math.max(this.kap[2], this.kap[3]) * dirn - .12, 0, 1.5), dt * 14);
    const drag = .5 * 1.22 * .70 * this.vx * v; FxT -= drag; const ax = FxT / M, ay = FyT / M;
    if (this.assist && !this.hb && sp > 6) { const ref = clamp(this.vx * Math.tan(this.steer) / (WB * (1 + .0021 * sp * sp)), -mu0 * G / sp, mu0 * G / sp), e = this.r - ref, slack = this.assist === 2 ? .04 : .22; if (Math.abs(e) > slack) Mz -= (e - Math.sign(e) * slack) * (this.assist === 2 ? 9500 : 4200); if (Math.abs(beta) > (this.assist === 2 ? .07 : .42)) Mz += beta * (this.assist === 2 ? 14000 : 9000); } // stability control: subtle in Sport, a slide is allowed
    const ox = this.vx; this.vx += (ax + this.vy * this.r) * dt; this.vy += (ay - this.vx * this.r) * dt; this.r += Mz / IZ * dt; this.r *= 1 - .12 * dt; if (sp < .35 && this.brk > .1 && this.thr < .05) { this.vx *= .9; this.vy *= .9; this.r *= .9; }
    this.ax = lerp(this.ax, ax, dt * 20); this.ay = lerp(this.ay, ay, dt * 20);
    // vertical motion of the body. pitch > 0 is nose down, roll > 0 leans to the right
    for (let i = 0; i < 4; i++) { Fh += this.Fz[i]; Mp -= this.Fz[i] * WZ[i]; Mr += this.Fz[i] * WX[i]; } Mp += -FxT * HCG * .92; Mr += FyT * HCG * .92; this.heaveV += (Fh / M - G) * dt; this.heave += this.heaveV * dt; this.heaveV *= 1 - .6 * dt; this.pitchV += Mp / IY * dt; this.pitch += this.pitchV * dt; this.rollV += Mr / IX * dt; this.roll += this.rollV * dt; this.pitchV *= 1 - 1.2 * dt; this.rollV *= 1 - 1.5 * dt; this.heave = clamp(this.heave, -.09, .16); this.pitch = clamp(this.pitch, -.09, .09); this.roll = clamp(this.roll, -.10, .10);
    this.x += (s * this.vx + c * this.vy) * dt; this.z += (c * this.vx - s * this.vy) * dt; this.h += this.r * dt; this.odo += sp * dt;
  }
  push(nx, nz, depth, px, pz, rest = .12, mass = 1, fric = .28) { // impulse at contact point p with outward normal n
    this.x += nx * depth; this.z += nz * depth; if (this.prev) { this.prev[0] += nx * depth; this.prev[1] += nz * depth; } const s = Math.sin(this.h), c = Math.cos(this.h), wx = s * this.vx + c * this.vy, wz = c * this.vx - s * this.vy, rx = px - this.x, rz = pz - this.z, cx = wx + this.r * rz, cz = wz - this.r * rx, vn = cx * nx + cz * nz; if (vn >= 0) return 0;
    const rn = rz * nx - rx * nz, e = vn < -3 ? rest : 0, j = -(1 + e) * vn / (1 / M + rn * rn / IZ) * mass, tx = -nz, tz = nx, vt = cx * tx + cz * tz, rt = rz * tx - rx * tz, jt = clamp(-vt / (1 / M + rt * rt / IZ), -j * fric, j * fric), ux = wx + (nx * j + tx * jt) / M, uz = wz + (nz * j + tz * jt) / M; this.r = clamp(this.r + (rn * j + rt * jt) / IZ, -2.6, 2.6); this.vx = s * ux + c * uz; this.vy = c * ux - s * uz; const w = this.vx / RW; for (let i = 0; i < 4; i++) this.om[i] = lerp(this.om[i], w, .6); this.impact = Math.max(this.impact, -vn); if (-vn > 1.5) { this.pitchV += clamp(-vn * .06, 0, .7) * (nx * s + nz * c < 0 ? 1 : -1); this.rollV += clamp(vn * .05, -.6, 0) * (nx * c - nz * s); } return -vn;
  }
  circles() { const s = Math.sin(this.h), c = Math.cos(this.h); return [1.32, .2, -.95].map(o => [this.x + s * o, this.z + c * o]); }
  collide() {
    if (this.noclip) return; for (const o of [1.32, .2, -.95]) {
      const X = () => this.x + Math.sin(this.h) * o, Z = () => this.z + Math.cos(this.h) * o; let x = X(), z = Z();
      for (const e of this.w.edges(x, z)) { const dx = e[2] - e[0], dz = e[3] - e[1], l = dx * dx + dz * dz; if (!l) continue; const t = clamp(((x - e[0]) * dx + (z - e[1]) * dz) / l, 0, 1), qx = e[0] + dx * t, qz = e[1] + dz * t, nx = x - qx, nz = z - qz, D = Math.hypot(nx, nz); if (D < HALF_W && D > 1e-4) { this.push(nx / D, nz / D, HALF_W - D, qx, qz); x = X(); z = Z(); } }
      for (const p of this.w.posts(x, z)) { const nx = x - p.x, nz = z - p.z, D = Math.hypot(nx, nz), R = HALF_W + p.r; if (D < R && D > 1e-4) { this.push(nx / D, nz / D, R - D, p.x + nx / D * p.r, p.z + nz / D * p.r, .06); x = X(); z = Z(); } }
    }
  }
}

export const PAINTS = { Red: [0x9c0a0a, .75, .26], Silver: [0xb9bec4, .85, .28], Graphite: [0x24272b, .8, .3], Blue: [0x0b2f78, .75, .26], White: [0xe4e4e2, .15, .3], Yellow: [0xd99a06, .35, .3] };
export async function loadCarModel(url, onP) {
  const Ld = new T.GLTFLoader(); Ld.setMeshoptDecoder(T.MeshoptDecoder); const cib = window.createImageBitmap; window.createImageBitmap = undefined; let g; try { g = await Ld.loadAsync(url, onP); } finally { window.createImageBitmap = cib; } /* plain images work under stricter page rules */
  const root = g.scene, car = { root: new T.Group(), body: new T.Group(), wheels: [], mats: {} }, get = n => root.getObjectByName(n);
  car.body.add(get('Body')); car.steer = get('Steer'); const c = new T.Box3().setFromObject(car.steer).getCenter(new T.Vector3()); const sp = new T.Group(); sp.position.copy(c); sp.rotation.x = .38; car.spin = new T.Group(); sp.add(car.spin); const un = new T.Group(); un.rotation.x = -.38; un.add(car.steer); car.steer.position.sub(c); car.spin.add(un); car.body.add(sp);
  for (const n of ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR']) { const w = get(n), p = new T.Group(), s = new T.Group(); p.position.copy(w.position); w.position.set(0, 0, 0); s.add(w); p.add(s); car.wheels.push({ p, s, y: p.position.y }); car.root.add(p); } car.root.add(car.body);
  car.root.traverse(o => { if (!o.isMesh) return; let m = o.material; const n = m.name; if (n === 'Glass') { m = o.material = new T.MeshStandardMaterial({ name: 'Glass', color: 0x0c1114, roughness: .03, metalness: .1, transparent: true, opacity: .42, side: T.DoubleSide, depthWrite: false, envMapIntensity: 1.5 }); o.renderOrder = 5; car.glass = m; } o.castShadow = /Paint|Tire/.test(n); o.receiveShadow = !/light|Glass/.test(n); if (/Rim2|Hardware/.test(n)) m.envMapIntensity = 1.3; car.mats[n] = m; });
  const P1 = car.mats['Paint 1 Carmine']; car.paint = k => { const [col, me, ro] = PAINTS[k] || PAINTS.Red; P1.color.setHex(col); P1.metalness = me; P1.roughness = ro; }; for (const P of [P1, car.mats['Paint 2 Carmine']]) if (P) { P.clearcoat = 1; P.clearcoatRoughness = .025; P.envMapIntensity = 1.7; P.onBeforeCompile = s => { /* metallic flakes sit under the smooth lacquer: only the base normal is disturbed */ s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFl;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFl=position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFl;vec3 fh(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}').replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\nfloat fw=length(fwidth(vFl));vec3 fk=fh(floor(vFl/.0022))-.5;normal=normalize(normal+fk*.34*smoothstep(.006,.0012,fw));'); }; }
  P1.envMapIntensity = 1.7; car.pipes = [[.36, .5, -2.2], [-.36, .5, -2.2]]; return car;
}
export function poseCar(car, p, light, brake) {
  const [x, z, h] = p.pose(); p.rx = x; p.rz = z; p.rh = h; const gy = (p.gy[0] + p.gy[1] + p.gy[2] + p.gy[3]) / 4; car.root.position.set(x, 0, z); car.root.rotation.y = h; car.body.position.y = p.heave; car.body.rotation.set(p.pitch, 0, p.roll);
  car.wheels.forEach((w, i) => { w.p.position.y = w.y + p.gy[i]; if (i < 2) w.p.rotation.y = p.steer; w.s.rotation.x = p.spin[i]; }); car.spin.rotation.z = -p.steer * 4.2; p.rgy = gy;
  const m = car.mats; m.Brakelight.emissive.setRGB(1, .02, .01); m.Brakelight.emissiveIntensity = brake ? 9 : light ? 1.6 : .15; m.Headlight.emissive.setRGB(.9, .95, 1); m.Headlight.emissiveIntensity = light ? 9 : .9; if (m.Signallight) m.Signallight.emissiveIntensity = p.rev ? 3 : .25;
}
