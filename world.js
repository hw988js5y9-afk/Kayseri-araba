// World: real OpenStreetMap streets and buildings of Kayseri, built into 3D in small pieces around the car.
// Units are metres. x = east, z = south, y = up. Origin = Cumhuriyet Meydanı.
import * as T from './vendor.js';
import { L, facadeTextures, groundTextures, signAtlas } from './textures.js';
import { Geo, area2, centroid, hash, inset, inside, orient, rgb, wallFrame } from './geo.js';
import * as M from './landmarks.js';

export const LAT0 = 38.7225, LON0 = 35.4875;
export const KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KY = 110996;
export const toXZ = (lon, lat) => [(lon - LON0) * KX, -(lat - LAT0) * KY];
export const toLL = (x, z) => [LON0 + x / KX, LAT0 - z / KY];

const CLS = ['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'pedestrian', 'footway', 'steps', 'track'];
const DRIVE = 7, REG = 512, CELL = 256, GRID = 32, KERB = .13; // drivable classes, road region, building cell, collision grid, kerb height
const key = (x, z, s) => Math.floor(x / s) + ',' + Math.floor(z / s);
const WALLS = [[236, 226, 205], [226, 210, 182], [240, 236, 226], [216, 198, 172], [228, 216, 202], [208, 204, 195], [234, 212, 190], [204, 192, 174], [224, 224, 217], [214, 188, 162], [232, 224, 192], [222, 196, 178], [198, 202, 200], [240, 228, 210]].map(a => rgb(...a));
const TRIM = [[176, 112, 82], [120, 100, 84], [94, 108, 118], [168, 142, 96], [138, 62, 54], [212, 206, 196], [104, 122, 104]].map(a => rgb(...a));
const TUFF = rgb(196, 184, 164), WHITE = rgb(240, 238, 232), CREAM = rgb(226, 214, 190), GREYC = rgb(214, 220, 224);
export const KPARK = toXZ(35.5186, 38.72718); // published position of Kayseri Park (Org. Eşref Bitlis Bulvarı No 10)

export class World {
  constructor(scene, opt) {
    this.scene = scene; this.opt = opt; this.roads = []; this.blds = []; this.trees = []; this.nodes = []; this.signals = []; this.lamps = []; this.parked = []; this.signs = []; this.landmarks = []; this.hedges = []; this.shelters = []; this.bins = []; this.benches = []; this.wsigns = []; this.detVer = 0;
    this.nodeHash = new Map(); this.rgrid = new Map(); this.egrid = new Map(); this.pgrid = new Map(); this.regRoads = new Map(); this.cellB = new Map(); this.regMesh = new Map(); this.cellMesh = new Map(); this.queue = [];
    this.names = []; this.time = 0; this.uniforms = { night: { value: 0 }, wet: { value: 0 }, uTime: { value: 0 } }; this.version = 0;
    this.live = { on: false, tiles: new Map(), url: null, status: 'off', fails: 0 };
    this.materials();
  }
  materials() {
    const an = this.opt.aniso, U = this.uniforms, S = this.opt.texSize; const [A, B] = facadeTextures(S, an);
    this.mBld = new T.MeshStandardMaterial({ vertexColors: true, roughness: .92, metalness: 0 });
    this.mBld.onBeforeCompile = s => {
      s.uniforms.uA = { value: A }; s.uniforms.uB = { value: B }; s.uniforms.night = U.night; s.uniforms.wet = U.wet;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float layer;varying vec3 vF;varying vec3 vW;varying vec3 vNo;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF=vec3(uv,layer);vW=position;vNo=normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
uniform mediump sampler2DArray uA,uB;uniform float night,wet;varying vec3 vF;varying vec3 vW;varying vec3 vNo;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}`)
        .replace('#include <map_fragment>', `float ly=floor(vF.z+.5);vec4 fx=texture(uA,vec3(vF.xy,ly)),fn=texture(uB,vec3(vF.xy,ly));vec2 wc=floor(vF.xy*2.)+floor(vW.xz*.013)*7.;float wh=h21(wc),win=fn.a;
vec3 glassc=mix(fx.rgb*(.55+.9*wh),vec3(.42,.38,.31)*(.6+.5*wh),step(.80,wh)*step(ly,4.5));diffuseColor.rgb=vColor*vColor*mix(fx.rgb,vec3(1.),0.);diffuseColor.rgb=mix(diffuseColor.rgb,glassc,win);
float up=step(.7,abs(vNo.y));float dirt=mix(.70,1.,smoothstep(0.,4.5,vW.y+1.2*h21(floor(vW.xz*.7)))) ;float big=.90+.2*h21(floor(vW.xz*.05));diffuseColor.rgb*=mix(dirt*big,1.,up)*mix(.72,1.06,fn.b);`)
        .replace('#include <color_fragment>', '')
        .replace('#include <roughnessmap_fragment>', 'float gl=fx.a;float roughnessFactor=mix(mix(.96,.34,gl),.07+.10*wh,win);roughnessFactor=mix(roughnessFactor,.35,wet*up*.7);')
        .replace('#include <normal_fragment_maps>', `vec3 nO=normalize(vNo);vec3 tT=up>.5?vec3(1.,0.,0.):normalize(cross(vec3(0.,1.,0.),nO));vec3 tB=up>.5?vec3(0.,0.,1.):cross(nO,tT);vec2 nq=fn.xy*2.-1.;nq=mix(nq,(vec2(h21(wc+3.),h21(wc+9.))-.5)*.05,win);vec3 nW=normalize(tT*nq.x+tB*nq.y+nO*sqrt(max(.05,1.-dot(nq,nq))));normal=normalize((viewMatrix*vec4(nW,0.)).xyz);`)
        .replace('#include <emissivemap_fragment>', 'float shop=step(8.5,ly)*step(ly,10.5)+step(19.5,ly);float on=max(step(.70,h21(wc+1.7)),shop);vec3 wcol=mix(vec3(1.,.70,.36),vec3(.85,.93,1.),step(.82,h21(wc+7.)));totalEmissiveRadiance+=win*on*night*wcol*(.35+.5*h21(wc+3.));totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.66,.36)*night*(1.-win)*(.24*exp(-vW.y/5.)+.012)+shop*(1.-win)*fx.rgb*night*.5;');
    };
    const R = this.refl = { tex: { value: null }, on: { value: 0 }, res: { value: new T.Vector2(1, 1) } };
    const flat = (o, wetK, lay, solid) => {
      const m = new T.MeshStandardMaterial({ roughness: .95, metalness: 0, depthTest: !!solid, depthWrite: !!solid, envMapIntensity: .6, ...o }); m.userData.lay = lay;
      m.onBeforeCompile = s => {
        s.uniforms.wet = U.wet; s.uniforms.rTex = R.tex; s.uniforms.rOn = R.on; s.uniforms.rRes = R.res; s.uniforms.uTime = U.uTime; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=position.xz;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
uniform float wet,rOn,uTime;uniform sampler2D rTex;uniform vec2 rRes;varying vec2 vG;float hh(vec2 p){p=fract(p*vec2(.1031,.1130));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}`)
          .replace('#include <color_fragment>', `#include <color_fragment>
float big=vn(vG*.09)*.55+vn(vG*.021)*.45;diffuseColor.rgb*=.84+.30*big;${lay === 3 ? 'float patch1=smoothstep(.70,.71,vn(floor(vG*vec2(.21,.13))*3.7));diffuseColor.rgb*=1.-.16*patch1;float oil=smoothstep(.72,.95,vn(vG*.7));diffuseColor.rgb*=1.-.14*oil;' : ''}
float pud=wet*smoothstep(.50,.64,vn(vG*.16)*.7+vn(vG*.6)*.3)*${wetK.toFixed(2)};diffuseColor.rgb*=mix(1.,.50,wet*${wetK.toFixed(2)});`)
          .replace('#include <roughnessmap_fragment>', `float rl=dot(diffuseColor.rgb,vec3(.33));float rgh=clamp(roughness-${lay === 3 ? '.16+.30*rl+.14*(vn(vG*vec2(.5,.3))-.5)' : '.10+.10*vn(vG*2.)'},.3,1.);float roughnessFactor=mix(mix(rgh,.40,wet*${wetK.toFixed(2)}),.04,pud);`)
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(mix(normal,normalize(vNormal),pud*.93));')
          .replace('#include <opaque_fragment>', `if(rOn>.01){vec2 suv=gl_FragCoord.xy/rRes;suv.y=1.-suv.y;vec3 vd=normalize(vViewPosition);float fr=pow(1.-clamp(dot(normalize(vNormal),vd),0.,1.),4.);float jt=(vn(vG*9.)-.5)*.012*(1.-pud)+(vn(vG*3.+uTime*1.5)-.5)*.004;float wm=smoothstep(.1,.75,wet);float fd=pow(1.-clamp(dot(normalize(vNormal),vd),0.,1.),3.);float pol=.55+.9*vn(vG*vec2(.35,.22));float sp=mix(.045*(.4+.6*fd),mix(.030,.004,pud)*(.35+.65*fr),wm);jt+=(hh(vG*31.)-.5)*.016*(1.-wm);vec3 rc=vec3(0.);float dj=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));for(int i=0;i<5;i++)rc+=min(texture2D(rTex,suv+vec2(jt,(float(i)-2.+dj)*sp)).rgb,vec3(3.));rc/=5.;outgoingLight=mix(outgoingLight,rc,rOn*${wetK.toFixed(2)}*mix(${[0, .35, .3, 1, .8][lay].toFixed(2)}*clamp((.13+fd*.55)*pol,0.,.6),clamp(mix(.10,.35,pud)+fr*.75,0.,.92),wm));}\n#include <opaque_fragment>`);
      };
      return m;
    };
    const G = (k, q = 512) => groundTextures(k, Math.min(q, S), an), nz = v => new T.Vector2(v, v); const [as, asN] = G('asphalt'), [pv, pvN] = G('pave'), [gr] = G('grass'), [di, diN] = G('dirt', 256); this.tGrass = gr;
    this.mGround = flat({ color: 0xffffff, map: di, normalMap: diN, normalScale: nz(.5) }, .45, 0); this.mWalk = flat({ map: pv, normalMap: pvN, normalScale: nz(.7), color: 0xd9d6d0 }, .75, 1); this.mKerb = flat({ color: 0x9c9890 }, .7, 2); this.mRoad = flat({ map: as, normalMap: asN, normalScale: nz(.38), color: 0xd2d0ce }, 1, 3); this.mMark = flat({ color: 0xe6e6e0, vertexColors: true, map: di }, .8, 4); this.mWalkUp = flat({ map: pv, normalMap: pvN, normalScale: nz(.8), color: 0xe6e3dd }, .75, 1, true); this.mStone = flat({ color: 0xa9a59c }, .6, 2, true);
    const words = [['ECZANE', '#c8141e', '#fff'], ['GİYİM', '#1f2a44', '#fff'], ['ATM', '#0c5a34', '#fff'], ['BANKA', '#12376b', '#fff'], ['MARKET', '#d2551a', '#fff'], ['LOKANTA', '#7c2d12', '#ffe9b8'], ['OTEL', '#2b2b2b', '#f2d58a'], ['AYAKKABI', '#4a2c5e', '#fff'], ['NOTER', '#7a1f1f', '#fff'], ['KAFE', '#3b2a20', '#f2e2c4'], ['BÜFE', '#b5862a', '#1c1c1c'], ['TELEFON', '#0d5ea8', '#fff'], ['ELEKTRONİK', '#1c1c1c', '#7fd0ff'], ['KUYUMCU', '#5c1220', '#f4d679'], ['MUTFAK', '#556b2f', '#fff'], ['KOZMETİK', '#a23b72', '#fff'], ['KİTABEVİ', '#24523b', '#fff'], ['BİLET', '#c23b22', '#fff'], ['OPTİK', '#0f6b75', '#fff'], ['FIRIN', '#a5672a', '#fff'], ['PASTANE', '#8c2f55', '#fff'], ['SPOR', '#222', '#fff'], ['KUAFÖR', '#5b2b6b', '#fff'], ['KASAP', '#a01818', '#fff'], ['TERZİ', '#48545e', '#fff'], ['GÜZELLİK', '#b45a83', '#fff'], ['SAAT', '#303030', '#e8d9a0'], ['PARFÜM', '#6b4c8a', '#fff'], ['BİLGİSAYAR', '#1d4f8f', '#fff'], ['BEBEK', '#5aa3b8', '#fff'], ['ZÜCCACİYE', '#7b6a4f', '#fff'], ['SİGORTA', '#1c4b7a', '#fff'], ['EMLAK', '#0f5c4a', '#fff'], ['DİŞ HEKİMİ', '#2f7f8f', '#fff'], ['POSTANE', '#e2b400', '#1b2a5b'], ['KÜTÜPHANE', '#5a4632', '#fff'], ['POLİS', '#123c8c', '#fff'], ['BELEDİYE', '#1b5e3a', '#fff'], ['AKARYAKIT', '#c21f1f', '#fff'], ['MOTOSİKLET', '#333', '#ffb347'], ['BİSİKLET', '#2f6f2f', '#fff'], ['MAĞAZA', '#40434a', '#fff'], ['FOTOKOPİ', '#3d5a80', '#fff'], ['DURAK', '#0b4da2', '#fff']];
    [this.tSign, this.signUV] = signAtlas(words);
  }
  /* ---- data in ---- */
  loadCore(R, B, groundImg, POI = []) {
    this.names = R.names; const dec = (a, close) => { let x = a[0], z = a[1]; const o = [[x / 10, z / 10]]; for (let i = 2; i < a.length; i += 2) { x += a[i]; z += a[i + 1]; o.push([x / 10, z / 10]); } return o; };
    for (const [c, n, w, ow, fl, g] of R.roads) this.addRoad({ cls: CLS.indexOf(R.classes[c]), name: n < 0 ? '' : R.names[n], w: w / 10, one: !!ow, link: !!(fl & 1), rnd: !!(fl & 2), pts: dec(g), core: true });
    for (const [h, t, n, g] of B) this.addBuilding({ h: h / 10, t, name: n < 0 ? '' : R.names[n], ring: orient(dec(g)) });
    for (const t of R.trees) this.addTree(t[0] / 10, t[1] / 10, t[2] / 10);
    this.coreBox = R.bbox; this.finishGraph(this.roads); this.groundPlane(groundImg); this.places(POI);
  }
  groundPlane(img) {
    const g = new T.PlaneGeometry(1, 1, 1, 1); g.rotateX(-Math.PI / 2); const m = this.mGround; const tex = new T.Texture(img); tex.needsUpdate = true; tex.flipY = false; const prev = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => { prev(s, r); s.uniforms.nd = { value: tex }; s.uniforms.gr = { value: this.tGrass }; s.vertexShader = s.vertexShader.replace('vG=position.xz;', 'vG=(modelMatrix*vec4(position,1.)).xz;'); s.fragmentShader = s.fragmentShader.replace('uniform float wet,rOn,uTime;', 'uniform float wet,rOn,uTime;uniform sampler2D nd,gr;').replace('#include <map_fragment>', 'vec4 gt=texture2D(map,vG/3.4);vec3 gg=texture2D(gr,vG/2.6).rgb*.75+texture2D(gr,vG/17.).rgb*.45;vec2 q=vG/4400.+.5;float inn=step(0.,q.x)*step(q.x,1.)*step(0.,q.y)*step(q.y,1.);float veg=mix(.30,texture2D(nd,q).r,inn);veg=smoothstep(.18,.62,veg+.12*(vn(vG*.11)-.5));diffuseColor.rgb*=mix(gt.rgb*vec3(.80,.76,.69),gg,veg);'); };
    this.ground = new T.Mesh(g, m); this.ground.scale.set(9000, 1, 9000); this.ground.renderOrder = -20; this.ground.layers.set(1); this.ground.receiveShadow = true; this.ground.frustumCulled = false; this.scene.add(this.ground);
  }
  addTree(x, z, h) { const t = { x, z, h, r: hash(x, z) }; this.trees.push(t); this.post(x, z, .28); }
  post(x, z, r, kind) { const k = key(x, z, GRID); let a = this.pgrid.get(k); if (!a) this.pgrid.set(k, a = []); const p = { x, z, r, kind }; a.push(p); return p; }
  addBuilding(b) {
    const c = centroid(b.ring); b.c = c; b.area = Math.abs(area2(b.ring)); this.blds.push(b); const k = key(c[0], c[1], CELL); let a = this.cellB.get(k); if (!a) this.cellB.set(k, a = []); a.push(b); if (this.cellMesh.has(k)) this.dirty('b', k);
    if (/^Kayseri Kalesi$/.test(b.name)) { if (b.area < 1000) b.skip = true; else this.castleC = c; } if (b.name === 'Saat Kulesi') this.clockAt = c;
    for (let i = 0; i < b.ring.length; i++) this.addEdge(b.ring[i], b.ring[(i + 1) % b.ring.length], b);
    if (b.name && !/Apart|Apt|Blok/i.test(b.name)) this.landmarks.push({ name: b.name, x: c[0], z: c[1], r: Math.sqrt(b.area) * .7 + 26 });
  }
  addEdge(a, b, own) { // building walls go in a grid for collisions
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / 14) || 1; let last = ''; const e = [a[0], a[1], b[0], b[1], own];
    for (let i = 0; i <= n; i++) { const k = key(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, GRID); if (k !== last) { let g = this.egrid.get(k); if (!g) this.egrid.set(k, g = []); g.push(e); last = k; } }
  }
  node(x, z, tol = .4) { const kx = Math.round(x / 2), kz = Math.round(z / 2); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const a = this.nodeHash.get((kx + i) + ',' + (kz + j)); if (a) for (const n of a) if (Math.hypot(n.x - x, n.z - z) < tol) return n; } const n = { x, z, arms: [], id: this.nodes.length }; this.nodes.push(n); const k = kx + ',' + kz; const a = this.nodeHash.get(k); a ? a.push(n) : this.nodeHash.set(k, [n]); return n; }
  addRoad(r, tol) {
    const p = r.pts; r.cum = [0]; for (let i = 1; i < p.length; i++) r.cum.push(r.cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); r.len = r.cum[p.length - 1]; if (r.len < .5) return null;
    r.id = this.roads.length; this.roads.push(r); r.drive = r.cls <= DRIVE;
    if (r.cls < 9) { r.a = this.node(p[0][0], p[0][1], tol); r.b = this.node(p[p.length - 1][0], p[p.length - 1][1], tol); if (r.drive) { r.a.arms.push(r); r.b.arms.push(r); } }
    const m = this.at(r, r.len / 2), k = key(m.x, m.z, REG); let a = this.regRoads.get(k); if (!a) this.regRoads.set(k, a = []); a.push(r); if (this.regMesh.has(k)) this.dirty('r', k);
    let last = ''; for (let s = 0; s <= r.len + 8; s += 8) { const q = this.at(r, Math.min(s, r.len)); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const kk = key(q.x + i * 9, q.z + j * 9, GRID); let g = this.rgrid.get(kk); if (!g) this.rgrid.set(kk, g = new Set()); g.add(r); } }
    return r;
  }
  at(r, s) { const c = r.cum, p = r.pts; let i = 1; while (i < c.length - 1 && c[i] < s) i++; const L = c[i] - c[i - 1] || 1, t = (s - c[i - 1]) / L, a = p[i - 1], b = p[i]; return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx: (b[0] - a[0]) / L, dz: (b[1] - a[1]) / L }; }
  nearest(x, z, drive = true) { let best = null, bd = 1e9; for (const r of this.rgrid.get(key(x, z, GRID)) || []) { if (drive && !r.drive) continue; const p = r.pts; for (let i = 1; i < p.length; i++) { const ax = p[i - 1][0], az = p[i - 1][1], dx = p[i][0] - ax, dz = p[i][1] - az, l = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / l; t = t < 0 ? 0 : t > 1 ? 1 : t; const d = Math.hypot(ax + dx * t - x, az + dz * t - z); if (d - r.w / 2 < bd) { bd = d - r.w / 2; best = { r, d, s: r.cum[i - 1] + t * Math.sqrt(l) }; } } } return best; }
  clearance(n, me) { let m = 0; if (n.arms.length < 3) return 0; for (const r of n.arms) if (r !== me) m = Math.max(m, r.w / 2); return m; }
  finishGraph(roads) { // traffic lights at crossings of important streets, lamps, parked cars, signs
    const cand = []; const seen = new Set();
    for (const r of roads) for (const n of [r.a, r.b]) { if (!n || seen.has(n) || n.sig) continue; seen.add(n); const big = n.arms.filter(a => a.cls <= 3 && !a.rnd && !a.link); if (big.length >= 3 && !n.arms.some(a => a.rnd)) cand.push(n); }
    for (const n of cand) {
      let s = this.signals.find(q => Math.hypot(q.x - n.x, q.z - n.z) < 34); if (!s) { const m = n.arms.slice().sort((a, b) => a.cls - b.cls || b.w - a.w)[0], h = this.at(m, m.a === n ? 1 : m.len - 1); s = { x: n.x, z: n.z, ax: h.dx, az: h.dz, off: hash(n.x, n.z) * 40, nodes: [], heads: [] }; this.signals.push(s); }
      n.sig = s; s.nodes.push(n);
    }
    for (const s of this.signals) if (!s.done) { s.done = true; for (const n of s.nodes) for (const r of n.arms) { if (r.cls > 4) continue; const o = r.a === n ? r.b : r.a; if (o.sig === s && r.len < 40) continue; if (r.one && r.a === n) continue; if (r.len < 14) continue; const back = Math.min(r.len * .45, this.clearance(n, r) + 5.5), at = this.at(r, r.a === n ? back : r.len - back), d = r.a === n ? -1 : 1, dx = at.dx * d, dz = at.dz * d; const x = at.x - dz * (r.w / 2 + .7), z = at.z + dx * (r.w / 2 + .7); s.heads.push({ x, z, dx, dz, A: Math.abs(dx * s.ax + dz * s.az) > .7, r, n }); this.post(x, z, .16, 'sig'); } }
    for (const r of roads) {
      if (!r.drive) continue; const H = hash(r.pts[0][0], r.pts[0][1]);
      if (r.cls <= 5 && !r.rnd) { const st = r.cls < 4 ? 30 : 36; let side = H > .5 ? 1 : -1; for (let s = st * .5; s < r.len - 4; s += st) { const q = this.at(r, s); if (!r.one) side = -side; else side = 1; const o = r.w / 2 + .75, x = q.x - q.dz * o * side, z = q.z + q.dx * o * side; if (this.onRoad(x, z, r)) continue; this.lamps.push({ x, z, dx: q.dz * side, dz: -q.dx * side, tall: r.cls < 4 }); this.post(x, z, .14, 'lamp'); } }
      if (r.one && r.cls <= 3 && !r.link && !r.rnd) for (let s = 4; s < r.len - 4; s += 2.6) { const q = this.at(r, s), P = o => [q.x + q.dz * o, q.z - q.dx * o], a = P(r.w / 2 + 1.25), c = P(r.w / 2 + 2.3); if (this.onRoad(a[0], a[1], r, .75) || this.onRoad(c[0], c[1], r, .2) || this.wallNear(a[0], a[1], 1.4)) continue; this.hedges.push({ x: a[0], z: a[1], h: Math.atan2(q.dx, q.dz), r: hash(s, r.id) }); }
      if (r.cls <= 5 && r.len > 40) for (let s = 22; s < r.len - 10; s += 64) { const q = this.at(r, s), o = r.w / 2 + 1.2, x = q.x - q.dz * o, z = q.z + q.dx * o; if (!this.onRoad(x, z, r, .5) && !this.wallNear(x, z, .5)) this.bins.push({ x, z, h: Math.atan2(q.dz, -q.dx) }); }
      if ((r.cls === 5 || r.cls === 4 || r.cls === 6) && !r.one && r.w > 5.6) for (let s = 11; s < r.len - 11; s += 5.6) for (const side of [-1, 1]) { const h = hash(r.id * 3.1 + s, side); if (h > .36) continue; const q = this.at(r, s), o = r.w / 2 + .55, x = q.x - q.dz * o * side, z = q.z + q.dx * o * side; if (this.onRoad(x, z, r, 1.2) || this.wallNear(x, z, 1.25)) continue; const fwd = side > 0 ? 1 : -1; this.parked.push({ x, z, h: Math.atan2(q.dx * fwd, q.dz * fwd), t: Math.floor(h * 100) % 3, c: hash(s, r.id) }); for (const k of [-1.2, 0, 1.2]) this.post(x + q.dx * k, z + q.dz * k, .86, 'car'); }
      if (r.cls <= 5 && !r.one && r.len > 40) for (const n of [r.a, r.b]) { if (n.sig || n.arms.length < 3) continue; const mx = Math.min(...n.arms.map(a => a.cls)); if (mx >= r.cls && !n.arms.some(a => a.rnd)) continue; const back = this.clearance(n, r) + 3.2, q = this.at(r, r.a === n ? back : r.len - back), d = r.a === n ? -1 : 1, x = q.x - q.dz * d * (r.w / 2 + .6), z = q.z + q.dx * d * (r.w / 2 + .6); if (this.onRoad(x, z, r)) continue; this.signs.push({ x, z, dx: q.dx * d, dz: q.dz * d, k: n.arms.some(a => a.rnd) ? 1 : mx <= 1 ? 0 : 1 }); this.post(x, z, .1, 'sign'); }
    }
    this.version++;
  }
  heightAt(x, z) { const n = this.nearest(x, z); if (!n || n.r.link || n.r.rnd || n.r.cls > 6) return 0; const o = n.d - n.r.w / 2, sw = n.r.cls <= 3 ? 2.6 : 1.7; if (o <= -.02 || o > sw + .1) return 0; const ca = this.clearance(n.r.a, n.r), cb = this.clearance(n.r.b, n.r); if (ca && n.s < ca + 2.4 || cb && n.r.len - n.s < cb + 2.4) return 0; return KERB * Math.min(1, Math.max(0, (o + .02) / .14)) * Math.min(1, (sw + .1 - o) / .12); }
  onRoad(x, z, not, pad = .3) { for (const r of this.rgrid.get(key(x, z, GRID)) || []) { if (r === not || !r.drive) continue; const p = r.pts, w = r.w / 2 + pad; for (let i = 1; i < p.length; i++) { const ax = p[i - 1][0], az = p[i - 1][1], dx = p[i][0] - ax, dz = p[i][1] - az, l = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / l; t = t < 0 ? 0 : t > 1 ? 1 : t; if (Math.hypot(ax + dx * t - x, az + dz * t - z) < w) return true; } } return false; }
  wallNear(x, z, r) { for (const e of this.edges(x, z)) { const dx = e[2] - e[0], dz = e[3] - e[1], l = dx * dx + dz * dz || 1; let t = ((x - e[0]) * dx + (z - e[1]) * dz) / l; t = t < 0 ? 0 : t > 1 ? 1 : t; if (Math.hypot(e[0] + dx * t - x, e[1] + dz * t - z) < r) return true; } return false; }
  *edges(x, z) { const gx = Math.floor(x / GRID), gz = Math.floor(z / GRID), fx = x / GRID - gx, fz = z / GRID - gz; for (let i = fx < .3 ? -1 : 0; i <= (fx > .7 ? 1 : 0); i++) for (let j = fz < .3 ? -1 : 0; j <= (fz > .7 ? 1 : 0); j++) { const a = this.egrid.get((gx + i) + ',' + (gz + j)); if (a) yield* a; } }
  *posts(x, z) { const gx = Math.floor(x / GRID), gz = Math.floor(z / GRID), fx = x / GRID - gx, fz = z / GRID - gz; for (let i = fx < .2 ? -1 : 0; i <= (fx > .8 ? 1 : 0); i++) for (let j = fz < .2 ? -1 : 0; j <= (fz > .8 ? 1 : 0); j++) { const a = this.pgrid.get((gx + i) + ',' + (gz + j)); if (a) yield* a; } }
  signalState(s, A) { // 0 red, 1 amber, 2 green. 44 s cycle, two phases with all-red gaps
    let t = (this.time + s.off) % 44; if (!A) t = (t + 21) % 44; return t < 18 ? 2 : t < 21 - .6 ? 1 : 0;
  }
  /* ---- street mesh ---- */
  buildRegion(k) {
    const up = { quad: (o, a, b, c, d, n) => { const s = o.p.length / 3; for (const [q, y] of [a, b, c, d]) { o.p.push(q[0], y, q[1]); o.n.push(...n); o.u.push(q[0] / 2.4, q[1] / 2.4); } const f = (i, j, k) => { const P = o.p, A = i * 3, B = j * 3, C = k * 3, ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2]; (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] > 0 ? o.i.push(i, j, k) : o.i.push(i, k, j); }; f(s, s + 1, s + 2); f(s, s + 2, s + 3); } };
    const L = { up: { p: [], n: [], u: [], i: [] }, stone: { p: [], n: [], u: [], i: [] }, walk: { p: [], u: [], i: [] }, kerb: { p: [], u: [], i: [] }, road: { p: [], u: [], i: [] }, mark: { p: [], u: [], i: [], c: [] } };
    const rib = (o, pts, a, b, s) => { // ribbon between lateral offsets a and b (metres to the right)
      const base = o.p.length / 3, n = pts.length; for (let i = 0; i < n; i++) { const p = pts[i], q = pts[Math.max(0, i - 1)], t = pts[Math.min(n - 1, i + 1)]; let ux = p[0] - q[0], uz = p[1] - q[1], vx = t[0] - p[0], vz = t[1] - p[1]; const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz); if (lu) { ux /= lu; uz /= lu; } if (lv) { vx /= lv; vz /= lv; } if (!lu) { ux = vx; uz = vz; } if (!lv) { vx = ux; vz = uz; } let mx = -(uz + vz), mz = ux + vx; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml; const kk = Math.min(1.8, 1 / Math.max(.3, mx * -uz + mz * ux)); for (const f of [a, b]) { const x = p[0] + mx * f * kk, z = p[1] + mz * f * kk; o.p.push(x, 0, z); o.u.push(x / s, z / s); if (o.c) o.c.push(o.v, o.v, o.v); } if (i) { const c = base + i * 2; o.i.push(c - 2, c, c - 1, c - 1, c, c + 1); } } };
    const disc = (o, x, z, r, s) => { const b = o.p.length / 3; o.p.push(x, 0, z); o.u.push(x / s, z / s); for (let i = 0; i < 10; i++) { const t = i * .62832, X = x + Math.cos(t) * r, Z = z + Math.sin(t) * r; o.p.push(X, 0, Z); o.u.push(X / s, Z / s); o.i.push(b, b + 1 + (i + 1) % 10, b + 1 + i); } };
    const cut = (r, s0, s1) => { const o = [], a = this.at(r, s0), b = this.at(r, s1); o.push([a.x, a.z]); for (let i = 0; i < r.pts.length; i++) if (r.cum[i] > s0 + .3 && r.cum[i] < s1 - .3) o.push(r.pts[i]); o.push([b.x, b.z]); return o; };
    const dash = (r, s0, s1, off, on, gap, w) => { for (let s = s0; s < s1 - 1; s += on + gap) rib(L.mark, cut(r, s, Math.min(s1, s + on)), off - w / 2, off + w / 2, 1); };
    const solid = (r, s0, s1, off, w) => { if (s1 - s0 > 1) rib(L.mark, cut(r, s0, s1), off - w / 2, off + w / 2, 1); };
    L.mark.v = 1;
    for (const r of this.regRoads.get(k) || []) {
      const w = r.w / 2, p = r.pts, sw = r.cls <= 6 ? (r.cls <= 3 ? 2.6 : 1.7) : 0;
      if (r.cls >= 8) { r.cls === 11 ? rib(L.kerb, p, -w, w, 4) : rib(L.walk, p, -w, w, 2.4); continue; }
      if (sw && !r.link) rib(L.walk, p, r.one ? -w - .9 : -w - sw, w + sw, 2.4);
      rib(L.kerb, p, -w - .22, w + .22, 4); rib(L.road, p, -w, w, 4.2);
      for (const n of [r.a, r.b]) if (n.arms[0] === r || n.arms.length === 0) { const m = Math.max(...n.arms.map(a => a.w / 2)); disc(L.kerb, n.x, n.z, m + .22, 4); disc(L.road, n.x, n.z, m, 4.2); }
      if (r.cls > 4 && !(r.cls === 5 && r.w > 8)) continue;
      const ca = this.clearance(r.a, r), cb = this.clearance(r.b, r), s0 = ca ? ca + 2 : 0, s1 = r.len - (cb ? cb + 2 : 0); if (s1 - s0 < 3) continue; L.mark.v = .62 + .3 * hash(r.id);
      if (r.rnd) { solid(r, 0, r.len, w - .3, .12); continue; }
      const n = Math.max(1, Math.round((r.w - .6) / 3.3));
      if (r.one) { for (let i = 1; i < n; i++) dash(r, s0, s1, -w + r.w * i / n, 3, 5, .13); if (r.cls < 4 && !r.link) { solid(r, s0, s1, w - .28, .14); solid(r, s0, s1, -w + .28, .14); } }
      else if (n >= 4) { solid(r, s0, s1, -.12, .11); solid(r, s0, s1, .12, .11); for (const sd of [-1, 1]) { dash(r, s0, s1, sd * w / 2, 3, 5, .13); solid(r, s0, s1, sd * (w - .28), .14); } }
      else if (r.w > 5.8) dash(r, s0, s1, 0, 3, 4.5, .12);
      for (const e of [[r.a, ca, 1], [r.b, cb, -1]]) if ((e[0].sig || (r.cls <= 3 && !r.link && hash(e[0].id, r.id) < .5)) && e[1] && r.len > 26 && r.cls <= 4) { // zebra crossing and stop line
        const c = e[1] + 2.6, S = q => e[2] > 0 ? q : r.len - q; const A = Math.min(S(c), S(c + 2.8)), B = Math.max(S(c), S(c + 2.8)); L.mark.v = .92; for (let o = -w + .5; o < w - .3; o += 1) rib(L.mark, cut(r, A, B), o, o + .5, 1); const st = [S(c + 3.7), S(c + 4.1)].sort((a, b) => a - b); const inn = r.one ? (e[2] < 0) : true; if (inn) rib(L.mark, cut(r, st[0], st[1]), r.one ? -w + .3 : e[2] < 0 ? .1 : -w + .3, r.one ? w - .3 : e[2] < 0 ? w - .3 : -.1, 1); L.mark.v = .8;
      }
    }
    for (const r of this.regRoads.get(k) || []) { if (r.cls > 6 || r.link || r.rnd) continue; const sw = r.cls <= 3 ? 2.6 : 1.7, ca = this.clearance(r.a, r), cb = this.clearance(r.b, r), s0 = ca ? ca + 1.6 : 0, s1 = r.len - (cb ? cb + 1.6 : 0); if (s1 - s0 < 4) continue; const n = Math.max(1, Math.round((s1 - s0) / 7)); const side = (sd, wd) => { const pt = []; for (let i = 0; i <= n; i++) { const q = this.at(r, s0 + (s1 - s0) * i / n), P = o => [q.x - q.dz * o * sd, q.z + q.dx * o * sd], a = P(r.w / 2), c = P(r.w / 2 + wd), m = P(r.w / 2 + wd * .5); pt.push({ a, c, ok: !this.onRoad(m[0], m[1], r, .5) && !this.onRoad(c[0], c[1], r, .1), n: [q.dz * sd, -q.dx * sd] }); }
      for (let i = 0; i < n; i++) { const p = pt[i], q = pt[i + 1]; if (!p.ok || !q.ok) continue; const h0 = i === 0 && ca || (i && !pt[i - 1].ok) ? .01 : KERB, h1 = i === n - 1 && cb || (i < n - 1 && !pt[i + 2].ok) ? .01 : KERB, K = .16; const lerp = (u, v, t) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t], pk = lerp(p.a, p.c, K / wd), qk = lerp(q.a, q.c, K / wd); up.quad(L.up, [pk, h0], [qk, h1], [q.c, h1], [p.c, h0], [0, 1, 0]); up.quad(L.stone, [p.a, h0], [q.a, h1], [qk, h1], [pk, h0], [0, 1, 0]); up.quad(L.stone, [p.a, 0], [q.a, 0], [q.a, h1], [p.a, h0], [p.n[0], 0, p.n[1]]); up.quad(L.stone, [p.c, 0], [q.c, 0], [q.c, h1], [p.c, h0], [-p.n[0], 0, -p.n[1]]); } }; side(1, sw); if (r.one) side(-1, .9); else side(-1, sw); }
    const g = new T.Group(); for (const o of [L.up, L.stone]) { if (!o.i.length) continue; const b = new T.BufferGeometry(); b.setAttribute('position', new T.Float32BufferAttribute(o.p, 3)); b.setAttribute('normal', new T.Float32BufferAttribute(o.n, 3)); b.setAttribute('uv', new T.Float32BufferAttribute(o.u, 2)); b.setIndex(o.i); b.computeBoundingSphere(); const M = new T.Mesh(b, o === L.up ? this.mWalkUp : this.mStone); M.receiveShadow = true; M.layers.set(1); g.add(M); }
    for (const [n, m] of [['walk', this.mWalk], ['kerb', this.mKerb], ['road', this.mRoad], ['mark', this.mMark]]) { const o = L[n]; if (!o.i.length) continue; const b = new T.BufferGeometry(); b.setAttribute('position', new T.Float32BufferAttribute(o.p, 3)); const nn = new Float32Array(o.p.length); for (let i = 1; i < nn.length; i += 3) nn[i] = 1; b.setAttribute('normal', new T.BufferAttribute(nn, 3)); b.setAttribute('uv', new T.Float32BufferAttribute(o.u, 2)); if (o.c) b.setAttribute('color', new T.Float32BufferAttribute(o.c, 3)); for (let i = 0; i < o.i.length; i += 3) { const [a, c, d] = [o.i[i] * 3, o.i[i + 1] * 3, o.i[i + 2] * 3]; if ((o.p[c] - o.p[a]) * (o.p[d + 2] - o.p[a + 2]) - (o.p[c + 2] - o.p[a + 2]) * (o.p[d] - o.p[a]) > 0) { const t = o.i[i + 1]; o.i[i + 1] = o.i[i + 2]; o.i[i + 2] = t; } } b.setIndex(o.i); b.computeBoundingSphere(); const M = new T.Mesh(b, m); M.renderOrder = -19 + m.userData.lay; M.receiveShadow = true; M.layers.set(1); g.add(M); }
    return g;
  }
  /* ---- buildings ---- */
  buildCell(k) {
    const g = new Geo(), G = new T.Group(), det = { balc: [], ac: [], dish: [], solar: [], awn: [], tank: [] }, signs = []; for (const b of this.cellB.get(k) || []) if (!b.skip) this.building(g, b, det, signs); G.userData.det = det; this.detVer++; if (!g.i.length) return G;
    const m = new T.Mesh(g.build(), this.mBld); m.receiveShadow = true; G.add(m); for (const s of signs) G.add(this.bigSign(s)); return G;
  }
  bigSign(s) { // lettering for landmark names, plain type, real position
    const c = Object.assign(document.createElement('canvas'), { width: 1024, height: Math.max(64, Math.round(1024 * s.h / s.w)) }), x = c.getContext('2d'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff'; x.font = `700 ${c.height * .82}px "Helvetica Neue",Arial,sans-serif`; x.save(); x.translate(512, c.height / 2); x.scale(Math.min(1, 1000 / x.measureText(s.t).width), 1); x.fillText(s.t, 0, 0); x.restore();
    const t = new T.CanvasTexture(c); t.anisotropy = 8; const m = new T.Mesh(new T.PlaneGeometry(s.w, s.h), new T.MeshStandardMaterial({ alphaMap: t, alphaTest: .4, color: s.t[0] === 'K' ? 0x2a2c2e : 0x7a2a1c, emissive: 0xffe2b0, emissiveIntensity: 0, roughness: .5, side: T.DoubleSide })); m.onBeforeRender = () => { m.material.emissiveIntensity = this.uniforms.night.value * 1.2; };
    const F = s.F; m.position.set(F.o[0] + F.ax[0] * s.s + F.n[0] * s.d, s.y, F.o[1] + F.ax[1] * s.s + F.n[1] * s.d); m.rotation.y = Math.atan2(F.n[0], F.n[1]); m.updateMatrix(); return m;
  }
  toward(re) { // how far a wall is from the street it should face; walls turned away score badly
    return F => { const x = F.o[0] + F.ax[0] * F.len / 2, z = F.o[1] + F.ax[1] * F.len / 2; let b = 1e6; for (const r of this.roads) if (re.test(r.name) && Math.abs(r.pts[0][0] - x) < 400 && Math.abs(r.pts[0][1] - z) < 400) for (let s = 0; s <= r.len; s += 12) { const q = this.at(r, s), dx = q.x - x, dz = q.z - z, d = Math.hypot(dx, dz), f = (dx * F.n[0] + dz * F.n[1]) / (d || 1); b = Math.min(b, d + (f < .35 ? 900 : 0)); } return b; };
  }
  building(g, b, det, signs) {
    const n = b.name || '', H = hash(b.c[0], b.c[1]), H2 = hash(b.c[1], b.c[0]), H3 = hash(b.c[0] * 1.7, b.c[1] * .3);
    if (n === 'Kayseri Kalesi') return M.castle(g, b); if (n === 'Saat Kulesi') return M.clockTower(g, b); if (/^Bürüngüz Cam/.test(n)) return M.buruguz(g, b); if (/^Hunat Cam/.test(n)) return M.hunatMosque(g, b);
    if (/Medrese/.test(n) && b.area > 300) return M.medrese(g, b, /Hunat/.test(n) ? undefined : rgb(168, 156, 138)); if (/^Forum Kayseri/.test(n)) return M.forum(g, b, this.toward(/Sivas B/), signs); if (/Kayseri ?Park/i.test(n) && b.area > 1500) return M.kayseriPark(g, b, this.toward(/Bitlis/), signs);
    if (/Kümbet$|Türbesi/.test(n) && b.area < 260) return M.kumbet(g, b); if (b.t === 1) return M.mosque(g, b);
    let h = Math.min(b.h, 62), col = WALLS[Math.floor(H * WALLS.length)], lay = [L.aptA, L.aptB, L.aptC, L.aptD, L.aptE][Math.floor(H2 * (b.t === 7 ? 3 : 5))], shop = b.shop || b.area > 120 && h > 7 && H3 < .5, apt = true, roofed = null; const trim = TRIM[Math.floor(H3 * TRIM.length)];
    if (/Hamam|Kapalı Çarşı|Hanı$|Müze|Kilise|Kayseri evleri|Atatürk Evi/.test(n) || b.t === 5) { h = Math.min(h, b.t === 5 || /Kilise/.test(n) ? 12 : 7.5); col = /Hunat/.test(n) ? rgb(122, 114, 106) : TUFF; lay = /Hamam|Çarşı/.test(n) ? L.ashlar : L.historic; shop = false; apt = false; if (/Hamam/.test(n)) roofed = 'domes'; }
    else if (/Valili/.test(n)) { h = Math.min(h, 13); col = TUFF; lay = L.aptB; shop = false; apt = false; } else if (/Garı$/.test(n)) { h = 10.5; col = CREAM; lay = L.historic; shop = false; apt = false; }
    else if (/Radisson/.test(n)) { h = 45; lay = L.bands; col = GREYC; shop = true; apt = false; } else if (/Otopark/.test(n)) { h = 14; col = rgb(190, 188, 184); lay = L.panel; shop = false; apt = false; }
    else if (this.castleC && b.area < 330 && b.t !== 6 && Math.hypot(b.c[0] - this.castleC[0], b.c[1] - this.castleC[1]) < 165) { h = 4.2; col = TUFF; lay = L.ashlar; shop = false; apt = false; } // satellite heights beside the castle are spill-over from its walls
    else if (b.t === 2 || /Novotel|Ibis|Plaza|Center|Kasseria/.test(n)) { lay = H < .45 ? L.glass : H < .75 ? L.bands : L.aptB; col = lay === L.glass ? GREYC : col; shop = shop || H3 < .8; apt = false; } else if (b.t === 3) { lay = L.metal; h = Math.min(h, 12); shop = false; apt = false; } else if (b.t === 4) { lay = L.bands; col = CREAM; shop = false; apt = false; }
    else if (h < 5.5 || b.area < 45) { lay = b.area < 45 ? L.plaster : lay; h = Math.max(3, h); shop = false; apt = b.area >= 45; }
    const fl = Math.max(1, Math.round(h / 3.05)), r = b.ring, gh = shop ? 3.9 : apt && fl > 3 ? 3.3 : 0; h = gh ? gh + (fl - 1) * 3.05 : fl * 3.05; b.H = h; const N = r.length; let entry = -1, eb = 0;
    const W = r.map((a, i) => { const c = r[(i + 1) % N], F = wallFrame(a, c), mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2; let party = false, front = false; if (F.len > 2) { for (const e of this.edges(mx, mz)) { if (e[4] === b) continue; const dx = e[2] - e[0], dz = e[3] - e[1], l = dx * dx + dz * dz || 1, px = mx + F.n[0] * .5, pz = mz + F.n[1] * .5; const t = Math.max(0, Math.min(1, ((px - e[0]) * dx + (pz - e[1]) * dz) / l)); if (Math.hypot(e[0] + dx * t - px, e[1] + dz * t - pz) < 1.1) { party = true; if (e[4].h < h - 4) party = 'low'; break; } } const q = this.nearest(mx + F.n[0] * 6, mz + F.n[1] * 6); front = !party && !!q && q.d - q.r.w / 2 < 9; } if (front && F.len > eb) { eb = F.len; entry = i; } return { a, c, F, party, front }; });
    W.forEach(({ a, c, F, party, front }, i) => {
      const len = F.len, bays = Math.max(1, Math.round(len / 3.2)); let l = lay; if ((len < 2.6 || party === true) && lay <= L.aptE) l = L.plaster; if (apt && !front && !party && hash(i, H) < .22) l = L.plaster;
      const k = l === L.ashlar ? 5 : l === L.panel || l === L.glass ? 7 : l === L.metal ? 8 : l === L.historic ? 0 : 0, us = k ? len / k : l === L.historic ? Math.max(1, Math.round(len / 3.4)) / 2 : bays / 2, y0 = gh, vs = k ? h / k : (h - y0) / 3.05 / 2, half = l <= L.aptE && hash(i, b.c[0]) < .5 ? .5 : 0;
      if (gh) { if (shop && (front || !apt) && len > 3) { g.wall(a[0], a[1], c[0], c[1], 0, gh, WHITE, [L.shopA, L.shopB, L.shopC, L.shopD][(i + Math.floor(H * 40)) % 4], Math.max(.5, Math.round(len / 4.2) / 2), 1, 0, hash(i, H2) < .5 ? .5 : 0); g.slab(F, 0, len, gh - .22, gh + .05, -.1, .55, trim, L.plain); if (front && hash(H, i) < .6) for (let s = 2.1; s < len - 1.8; s += 4.2) if (hash(s, H) < .5) det.awn.push({ p: g.P(F, s, 2.95, .5), n: F.n, w: 3.4, c: hash(s, H2) }); } else if (i === entry && len > 5) { const e = Math.min(len, 6.4), s0 = (len - e) / 2; g.wall(a[0], a[1], c[0], c[1], 0, gh, col, L.plaster, bays / 2, .5); g.pane(F, s0, s0 + e, 0, gh, .05, WHITE, L.lobby, 1, 1); g.slab(F, s0 + .2, s0 + 3.2, 2.72, 2.88, 0, 1.5, trim, L.plain); g.slab(F, s0 + .3, s0 + 2.7, 0, .16, 0, 1.1, WHITE, L.ashlar, 2); } else g.wall(a[0], a[1], c[0], c[1], 0, gh, col, l <= L.aptE ? l : L.plaster, us, .5, 0, half); }
      g.wall(a[0], a[1], c[0], c[1], y0, h, col, l, us, vs, 0, half); if (party === 'low') g.wall(a[0], a[1], c[0], c[1], y0, Math.min(h, y0 + 6), col, L.plaster, us, 1);
      if (apt && len > 3) g.slab(F, -.05, len + .05, gh - .02, gh + .12, -.05, .12, WHITE, L.plain);
      if (l <= L.aptE && len > 5.8 && !party && fl > 1) { // real balcony slabs where the facade has balcony doors
        const col2 = hash(H, 3) < .45 ? trim : hash(H, 5) < .5 ? WHITE : col, odd = l === L.aptA ? 1 : l === L.aptC ? 0 : -1, w = len / bays, rail = hash(H2, 7) < .45 ? 1 : 0; for (let e = 0; e < bays; e++) { const cell = (e + (half ? 1 : 0)) % 2; if (odd >= 0 && cell === odd) for (let f = 0; f < fl - 1; f++) det.balc.push({ p: g.P(F, w * (e + .5), gh + f * 3.05 + .02, 0), n: F.n, w: w * .9, c: col2, r: rail }); if (hash(e * 3.3 + i, H) < .22) { const f = Math.floor(hash(e, H2 + i) * (fl - 1)); det.ac.push({ p: g.P(F, w * (e + .98), gh + f * 3.05 + .7, 0), n: F.n }); } if (hash(e * 1.9 + i, H3) < .10) { const f = Math.floor(hash(e, H3 + i) * (fl - 1)); det.dish.push({ p: g.P(F, w * (e + .06), gh + f * 3.05 + 2.2, .3), n: [.35, .94] }); } }
      }
    });
    const [cx, cz] = b.c, mid = inside(r, cx, cz), ang = Math.atan2(r[1][1] - r[0][1], r[1][0] - r[0][0]);
    if (roofed === 'domes' && mid) { g.top(r, h, col, L.ashlar); const q = Math.sqrt(b.area) * .16; for (const [i, j] of [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) { const X = cx + (Math.cos(ang) * i - Math.sin(ang) * j) * q * 1.7, Z = cz + (Math.sin(ang) * i + Math.cos(ang) * j) * q * 1.7; if (inside(r, X, Z)) g.dome(X, Z, i ? q * .7 : q, h, rgb(140, 134, 126), .7, 16, L.ashlar); } return; }
    if (apt && N === 4 && h < 34 && b.area < 620 && H2 < .72) { this.hip(g, r, h, col, trim); if (mid && h < 30) for (let i = 0; i < 2; i++) if (hash(i, H) < .7) g.box(cx + Math.cos(ang) * (i * 5 - 2.5), cz + Math.sin(ang) * (i * 5 - 2.5), .8, .6, h, h + 3.6, ang, trim, L.plain); return; }
    g.top(r, h, WHITE, L.membrane); if (b.area > 60 && lay !== L.ashlar) {
      const q = inset(r, .28); for (let i = 0; i < N; i++) { const a = r[i], c = r[(i + 1) % N], d = q[i], e = q[(i + 1) % N]; g.wall(a[0], a[1], c[0], c[1], h, h + .95, trim, L.plain, 1, .2); g.wall(e[0], e[1], d[0], d[1], h, h + .95, col, L.plaster, 1, .2); g.quad([a[0], h + .95, a[1]], [c[0], h + .95, c[1]], [e[0], h + .95, e[1]], [d[0], h + .95, d[1]], [0, 1, 0], [[0, 0], [1, 0], [1, .1], [0, .1]], WHITE, L.plain); }
      if (mid && b.area > 110) { g.box(cx, cz, 3.4, 4.4, h, h + 2.8, ang, col, L.plaster); g.box(cx, cz, 3.9, 4.9, h + 2.8, h + 3, ang, trim, L.plain); if (apt) for (let i = 0; i < Math.min(8, fl); i++) { const s = (i % 2 ? 1 : -1) * (3.6 + Math.floor(i / 2) * 2.1), X = cx + Math.cos(ang) * s, Z = cz + Math.sin(ang) * s; if (inside(r, X, Z) && !this.wallNear(X, Z, 1.6)) det.solar.push({ p: [X, h, Z] }); } else for (let i = 0; i < 3; i++) { const X = cx + Math.cos(ang) * (4 + i * 3.4), Z = cz + Math.sin(ang) * (4 + i * 3.4); if (inside(r, X, Z) && !this.wallNear(X, Z, 1.9)) g.box(X, Z, 2.2, 1.8, h, h + 1.5, ang, GREYC, L.metal, 2); } }
    }
  }
  hip(g, r, h, col, trim) {
    const E = [0, 1, 2, 3].map(i => Math.hypot(r[(i + 1) % 4][0] - r[i][0], r[(i + 1) % 4][1] - r[i][1])), lng = E[0] + E[2] > E[1] + E[3] ? 0 : 1, o = i => r[(i + lng) % 4], e = inset(r, -.65), X = i => e[(i + lng) % 4], W = Math.min(E[0] + E[2], E[1] + E[3]) / 2, rise = Math.min(3.4, W * .26), ln = Math.max(E[0] + E[2], E[1] + E[3]) / 2, f = Math.min(.49, W / 2 / ln);
    const m1 = [(o(1)[0] + o(2)[0]) / 2, (o(1)[1] + o(2)[1]) / 2], m0 = [(o(3)[0] + o(0)[0]) / 2, (o(3)[1] + o(0)[1]) / 2], A = [m0[0] + (m1[0] - m0[0]) * f, h + rise, m0[1] + (m1[1] - m0[1]) * f], B = [m1[0] + (m0[0] - m1[0]) * f, h + rise, m1[1] + (m0[1] - m1[1]) * f], P = i => [X(i)[0], h + .02, X(i)[1]], tint = rgb(255, 238, 228);
    const face = (...v) => { const u = [0, 1, 2].map(k => v[1][k] - v[0][k]), w = [0, 1, 2].map(k => v[2][k] - v[0][k]); let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const q = (Math.hypot(...n) || 1) * (n[1] < 0 ? -1 : 1); n = n.map(k => k / q); const el = Math.hypot(u[0], u[2]) || 1, d = [u[0] / el, u[2] / el], id = v.map(p => { const s = (p[0] - v[0][0]) * d[0] + (p[2] - v[0][2]) * d[1], t = Math.abs((p[0] - v[0][0]) * -d[1] + (p[2] - v[0][2]) * d[0]); return g.v(p[0], p[1], p[2], n[0], n[1], n[2], s / 5, t / 5, tint, L.tiles); }); for (let i = 1; i < id.length - 1; i++) g.tri(id[0], id[i], id[i + 1], n); };
    face(P(0), P(1), B, A); face(P(1), P(2), B); face(P(2), P(3), A, B); face(P(3), P(0), A); for (let i = 0; i < 4; i++) { const a = r[i], c = r[(i + 1) % 4], x = e[i], y = e[(i + 1) % 4]; g.quad([x[0], h - .12, x[1]], [y[0], h - .12, y[1]], [c[0], h - .12, c[1]], [a[0], h - .12, a[1]], [0, -1, 0], [[0, 0], [1, 0], [1, .1], [0, .1]], WHITE, L.plain); g.wall(x[0], x[1], y[0], y[1], h - .12, h + .06, trim, L.plain, 1, .1); }
  }
  places(P) { // real shops, bus and tram stops, car parks from OpenStreetMap
    for (const [k, X, Z] of P) {
      const x = X / 10, z = Z / 10; if (k === '#bus' || k === '#tram') { if (this.shelters.some(s => Math.hypot(s.x - x, s.z - z) < 28)) continue; const q = this.nearest(x, z); if (!q || q.d > 26 || q.r.cls > 5) continue; const a = this.at(q.r, q.s), sd = q.r.one ? 1 : (x - a.x) * -a.dz + (z - a.z) * a.dx >= 0 ? 1 : -1, o = q.r.w / 2 + 1.75, px = a.x - a.dz * o * sd, pz = a.z + a.dx * o * sd; if (this.onRoad(px, pz, q.r, .6) || this.wallNear(px, pz, 1.4)) continue; this.shelters.push({ x: px, z: pz, h: Math.atan2(a.dz * sd, -a.dx * sd), tram: k === '#tram' }); for (const e of [-1.5, 1.5]) this.post(px + a.dx * e, pz + a.dz * e, .3, 'shelter'); continue; }
      if (k === '#park') { for (let i = 0; i < 6; i++) { const t = i * 1.05 + X, px = x + Math.cos(t) * (7 + i * 2), pz = z + Math.sin(t) * (7 + i * 2); if (!this.onRoad(px, pz, null, 1.5) && !this.wallNear(px, pz, 1)) this.benches.push({ x: px, z: pz, h: t }); } this.landmarks.push({ name: 'Park', x, z, r: 18, minor: 1 }); continue; }
      if (k === '#parking') { let n = 0; const q = this.nearest(x, z), a = q ? Math.atan2(this.at(q.r, q.s).dx, this.at(q.r, q.s).dz) : 0; for (let i = -4; i <= 4; i++) for (let j = -1; j <= 1; j++) { const lx = i * 2.75, lz = j * 6.6, px = x + Math.cos(a) * lx + Math.sin(a) * lz, pz = z - Math.sin(a) * lx + Math.cos(a) * lz; if (n > 18 || hash(px, pz) > .72 || this.onRoad(px, pz, null, 2.6) || this.wallNear(px, pz, 2.8) || this.within(px, pz)) continue; n++; this.parked.push({ x: px, z: pz, h: a + (j % 2 ? Math.PI : 0), t: Math.floor(hash(px, j) * 2.4), c: hash(pz, i) }); for (const e of [-1.2, 0, 1.2]) this.post(px + Math.sin(a) * e, pz + Math.cos(a) * e, .86, 'car'); } continue; }
      let b = null, bd = 18; for (const e of this.edges(x, z)) { const dx = e[2] - e[0], dz = e[3] - e[1], len = Math.hypot(dx, dz); if (len < 3) continue; let t = ((x - e[0]) * dx + (z - e[1]) * dz) / len / len; t = Math.max(1.6 / len, Math.min(1 - 1.6 / len, t)); const px = e[0] + dx * t, pz = e[1] + dz * t, n = [dz / len, -dx / len], q = this.nearest(px + n[0] * 5, pz + n[1] * 5), d = Math.hypot(px - x, pz - z) + (q && q.d < q.r.w / 2 + 12 ? 0 : 9); if (d < bd) { bd = d; b = { x: px, z: pz, n, b: e[4] }; } }
      if (b && this.signUV[k] && !this.wsigns.some(s => Math.hypot(s.x - b.x, s.z - b.z) < 2.6)) { if (b.b.t !== 1 && b.b.h > 4) b.b.shop = true; this.wsigns.push({ x: b.x, z: b.z, n: b.n, k, y: 3.42 }); }
    }
  }
  within(x, z) { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const b of this.cellB.get(key(x + i * 60, z + j * 60, CELL)) || []) if (inside(b.ring, x, z)) return true; return false; }
  /* ---- streaming ---- */
  dirty(t, k) { if (!this.queue.some(q => q.t === t && q.k === k)) this.queue.push({ t, k, d: 0, re: true }); }
  stream(x, z, view) {
    const want = (t, S, map, src, R) => { const c = Math.ceil(R / S); const gx = Math.floor(x / S), gz = Math.floor(z / S); for (let i = -c; i <= c; i++) for (let j = -c; j <= c; j++) { const cx = (gx + i + .5) * S, cz = (gz + j + .5) * S, d = Math.max(0, Math.hypot(cx - x, cz - z) - S * .7); const k = (gx + i) + ',' + (gz + j); if (d < R && src.has(k) && !map.has(k) && !this.queue.some(q => q.t === t && q.k === k)) this.queue.push({ t, k, d }); }
      for (const [k, m] of map) { const [a, b] = k.split(',').map(Number), d = Math.hypot((a + .5) * S - x, (b + .5) * S - z) - S * .7; if (d > R * 1.35 + 100) { m.traverse(o => o.geometry && o.geometry.dispose()); this.scene.remove(m); map.delete(k); } else if (t === 'b') m.children.forEach(o => { o.castShadow = d < (this.castR || 90); }); } };
    want('r', REG, this.regMesh, this.regRoads, view); want('b', CELL, this.cellMesh, this.cellB, view); this.queue.sort((a, b) => a.d - b.d);
    this.ground.position.set(Math.round(x / 50) * 50, 0, Math.round(z / 50) * 50);
  }
  work(ms) { const t = performance.now(); while (this.queue.length && performance.now() - t < ms) { const q = this.queue.shift(), map = q.t === 'r' ? this.regMesh : this.cellMesh, old = map.get(q.k); const m = q.t === 'r' ? this.buildRegion(q.k) : this.buildCell(q.k); if (old) { old.traverse(o => o.geometry && o.geometry.dispose()); this.scene.remove(old); } m.traverse(o => { o.matrixAutoUpdate = false; }); map.set(q.k, m); this.scene.add(m); } return this.queue.length; }

  /* ---- the rest of the city: OpenStreetMap vector tiles from OpenFreeMap, fetched while you drive ---- */
  async liveStart(base = 'https://tiles.openfreemap.org/planet') {
    try { const j = await (await fetch(base)).json(); this.live.url = j.tiles[0]; this.live.on = true; this.live.status = 'on'; try { localStorage.kayseriTiles = this.live.url; } catch { } } catch (e) { let u = null; try { u = localStorage.kayseriTiles; } catch { } if (u) { this.live.url = u; this.live.on = true; this.live.status = 'cached'; } else this.live.status = 'offline'; } return this.live.on;
  }
  tileOf(x, z) { const [lon, lat] = toLL(x, z), n = 16384, a = lat * Math.PI / 180; return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(a) + 1 / Math.cos(a)) / Math.PI) / 2 * n)]; }
  liveUpdate(x, z, R = 1000) {
    if (!this.live.on || this.live.busy >= 3) return; const s = new Set(); for (const dx of [0, -R, R]) for (const dz of [0, -R, R]) { const [lon, lat] = toLL(x + dx, z + dz); if (lon < 35.28 || lon > 35.72 || lat < 38.58 || lat > 38.84) continue; s.add(this.tileOf(x + dx, z + dz).join('/')); }
    for (const k of s) { const o = this.live.tiles.get(k); if (o && (o.ok || o.wait || o.next > performance.now())) continue; if ((this.live.busy || 0) >= 3) break; this.loadTile(k, (o && o.n) || 0); }
  }
  liveReady(x, z) { const o = this.live.tiles.get(this.tileOf(x, z).join('/')); return !!(o && o.ok); }
  async loadTile(k, n) {
    const o = { wait: true, n }; this.live.tiles.set(k, o); this.live.busy = (this.live.busy || 0) + 1; const [X, Y] = k.split('/').map(Number);
    try { const r = await fetch(this.live.url.replace('{z}', 14).replace('{x}', X).replace('{y}', Y)); if (!r.ok && r.status !== 204) throw Error(r.status); const buf = await r.arrayBuffer(); if (buf.byteLength) this.loading = 1, this.addTile(new T.VectorTile(new T.Pbf(new Uint8Array(buf))), X, Y); o.ok = true; this.live.count = (this.live.count || 0) + 1; }
    catch (e) { o.n = n + 1; o.next = performance.now() + Math.min(60000, 3000 * 2 ** n); this.live.err = String(e); } finally { o.wait = false; this.live.busy--; }
  }
  addTile(vt, X, Y) {
    const N = 16384, conv = E => p => { const lon = (X + p.x / E) / N * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (Y + p.y / E) / N))) * 180 / Math.PI; return toXZ(lon, lat); };
    const cb = this.coreBox, inCore = (x, z, m) => cb && x > cb[0] + m && x < cb[2] - m && z > cb[1] + m && z < cb[3] - m; const fresh = [];
    const names = []; const NL = vt.layers.transportation_name; if (NL) { const cv = conv(NL.extent); for (let i = 0; i < NL.length; i++) { const f = NL.feature(i), nm = f.properties['name:tr'] || f.properties.name; if (nm && f.type === 2) for (const l of f.loadGeometry()) names.push([nm, l.map(cv)]); } }
    const ng = new Map(); for (const [nm, l] of names) for (let i = 1; i < l.length; i++) { const L = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]), c = Math.ceil(L / 12) || 1; for (let j = 0; j <= c; j++) { const x = l[i - 1][0] + (l[i][0] - l[i - 1][0]) * j / c, z = l[i - 1][1] + (l[i][1] - l[i - 1][1]) * j / c, k = key(x, z, 16); let a = ng.get(k); if (!a) ng.set(k, a = []); a.push([x, z, nm]); } }
    const nameAt = (x, z) => { let b = 10, n = ''; for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) for (const p of ng.get(key(x + i * 16, z + j * 16, 16)) || []) { const d = Math.hypot(p[0] - x, p[1] - z); if (d < b) { b = d; n = p[2]; } } return n; };
    const RL = vt.layers.transportation; if (RL) {
      const E = RL.extent, cv = conv(E), lines = []; const M = { motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3, minor: 5, service: 7, path: 9, track: 11 };
      for (let i = 0; i < RL.length; i++) {
        const f = RL.feature(i), p = f.properties; if (f.type !== 2 || !(p.class in M)) continue; let c = M[p.class]; if (p.subclass === 'pedestrian') c = 8; if (p.subclass === 'living_street') c = 6; if (p.subclass === 'unclassified') c = 4; if (c === 9 && p.subclass !== 'pedestrian' && p.subclass !== 'footway') continue; const lk = !!p.ramp || /_link$/.test(p.subclass || ''), ow = p.oneway === 1 || p.oneway === -1;
        const w = lk ? 4.6 : c < 9 ? ow ? [11, 7.6, 7.6, 7, 5.5, 5, 4.6, 4][c] : [14, 13.6, 10, 9, 7, 6.4, 5.2, 4.4, 5][c] || 5 : 2.2;
        for (let l of f.loadGeometry()) for (const piece of clipLine(l, 0, E)) { let q = piece.map(a => ({ x: a.x, y: a.y })); if (p.oneway === -1) q.reverse(); lines.push({ q, cls: c, lk, ow, w, rnd: p.subclass === 'roundabout' }); }
      }
      const cnt = new Map(), kk = a => Math.round(a.x) + ',' + Math.round(a.y); for (const l of lines) if (l.cls < 9) l.q.forEach((a, i) => { const k = kk(a); cnt.set(k, (cnt.get(k) || 0) + (i === 0 || i === l.q.length - 1 ? 2 : 1)); });
      for (const l of lines) { let cur = [cv(l.q[0])]; const flush = () => { if (cur.length > 1) this.emit(cur, l, inCore, nameAt, fresh); }; for (let i = 1; i < l.q.length; i++) { cur.push(cv(l.q[i])); if (l.cls < 9 && i < l.q.length - 1 && cnt.get(kk(l.q[i])) > 1) { flush(); cur = [cv(l.q[i])]; } } flush(); }
    }
    const BL = vt.layers.building; if (BL) { const E = BL.extent, cv = conv(E); for (let i = 0; i < BL.length; i++) { const f = BL.feature(i); if (f.type !== 3) continue; const g = f.loadGeometry(); for (const ring of g) { let a = 0; for (let j = 0, k = ring.length - 1; j < ring.length; k = j++) a += ring[k].x * ring[j].y - ring[j].x * ring[k].y; if (a <= 0 || ring.length < 4) continue; const cx = ring.reduce((s, p) => s + p.x, 0) / ring.length, cy = ring.reduce((s, p) => s + p.y, 0) / ring.length; if (cx < 0 || cy < 0 || cx >= E || cy >= E) continue; const r = ring.slice(0, -1).map(cv), c = centroid(r); if (inCore(c[0], c[1], -230)) continue; const ar = Math.abs(area2(r)); if (ar < 16) continue; let h = f.properties.render_height || 5; if (h <= 5) { const q = hash(Math.round(c[0]), Math.round(c[1])); h = ar < 130 ? 3.2 + q * 4 : ar < 900 ? 9 + q * 24 : 8 + q * 6; } // OSM has no height here: estimated
          let hit = false; for (const rr of this.rgrid.get(key(c[0], c[1], GRID)) || []) if (rr.drive) for (let s = 0; s < rr.len; s += 4) { const q = this.at(rr, s); if (inside(r, q.x, q.z)) { hit = true; break; } } if (!hit) this.addBuilding({ h, t: 0, name: '', ring: orient(r) }); } } }
    const PL = vt.layers.poi; if (PL) { const cv = conv(PL.extent); for (let i = 0; i < PL.length; i++) { const f = PL.feature(i), p = f.properties; if (p.name && /shop|mall|place_of_worship|town_hall|hospital|college|stadium|museum|castle|attraction|park|railway/.test(p.class + p.subclass)) { const [x, z] = cv(f.loadGeometry()[0][0]); if (!inCore(x, z, 0)) this.landmarks.push({ name: p.name, x, z, r: 45, poi: p.class }); if (p.class === 'place_of_worship' && p.subclass === 'muslim' && !inCore(x, z, 0)) for (const b of this.cellB.get(key(x, z, CELL)) || []) if (inside(b.ring, x, z)) { b.t = 1; b.name = p.name; this.dirtyIf('b', key(b.c[0], b.c[1], CELL)); } } } }
    const LC = [vt.layers.landcover, vt.layers.park]; for (const L of LC) if (L) { const E = L.extent, cv = conv(E); for (let i = 0; i < L.length; i++) { const f = L.feature(i); if (f.type !== 3 || !/wood|grass|park/.test(f.properties.class || '')) continue; for (const ring of f.loadGeometry()) { const r = ring.map(cv), a = Math.abs(area2(r)); const n = Math.min(60, a / 260); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } for (let k = 0; k < n; k++) { const x = x0 + hash(i, k) * (x1 - x0), z = z0 + hash(k, i + .5) * (z1 - z0); if (!inCore(x, z, 0) && inside(r, x, z) && !this.onRoad(x, z, null, 1.5) && !this.wallNear(x, z, 1.5)) this.addTree(x, z, 5 + hash(x, z) * 7); } } } }
    this.finishGraph(fresh); this.malls();
  }
  malls() { // give Kayseri Park its own model on its mapped footprint
    if (this.kp) return; let b = null; for (const q of this.blds) if (q.area > 2500 && Math.hypot(q.c[0] - KPARK[0], q.c[1] - KPARK[1]) < 150 && (!b || q.area > b.area)) b = q; if (!b || !this.liveReady(KPARK[0], KPARK[1]) && !this.loading) return; this.kp = b; b.name = 'Kayseri Park'; for (const o of this.blds) if (o !== b && inside(b.ring, o.c[0], o.c[1])) o.skip = true; this.landmarks.push({ name: 'Kayseri Park', x: b.c[0], z: b.c[1], r: 90 }); this.dirtyIf('b', key(b.c[0], b.c[1], CELL)); this.version++;
  }
  dirtyIf(t, k) { if ((t === 'b' ? this.cellMesh : this.regMesh).has(k)) this.dirty(t, k); }
  emit(pts, l, inCore, nameAt, fresh) { // add a tile street; where the bundled centre map already has it, skip that part
    const add = p => { const m = p[Math.floor(p.length / 2)], r = this.addRoad({ cls: l.cls, name: l.cls < 9 ? nameAt(m[0], m[1]) : '', w: l.w, one: l.ow, link: l.lk, rnd: l.rnd, pts: p }, 1.3); if (r) fresh.push(r); };
    if (!pts.some(p => inCore(p[0], p[1], -60))) return add(pts);
    const s = [pts[0]]; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 7) || 1; for (let j = 1; j <= n; j++) s.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]); }
    const cov = s.map((p, i) => { const q = s[Math.min(i + 1, s.length - 1)], o = s[Math.max(0, i - 1)], dx = q[0] - o[0], dz = q[1] - o[1], L = Math.hypot(dx, dz) || 1; for (const r of this.rgrid.get(key(p[0], p[1], GRID)) || []) { if (!r.core) continue; for (let k = 1; k < r.pts.length; k++) { const a = r.pts[k - 1], b = r.pts[k], ex = b[0] - a[0], ez = b[1] - a[1], l2 = ex * ex + ez * ez || 1; let t = ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / l2; if (t < -.05 || t > 1.05) continue; if (Math.hypot(a[0] + ex * t - p[0], a[1] + ez * t - p[1]) < 4.5 && Math.abs(ex * dx + ez * dz) / Math.sqrt(l2) / L > .8) return true; } } return false; });
    let run = []; for (let i = 0; i < s.length; i++) { if (!cov[i]) { if (!run.length && i) run.push(s[i - 1]); run.push(s[i]); } else if (run.length) { run.push(s[i]); if (run.length > 3) add(run); run = []; } } if (run.length > 3) add(run);
  }
}
function clipLine(l, a, b) { const out = []; let cur = null; for (let i = 1; i < l.length; i++) { const p = l[i - 1], q = l[i], dx = q.x - p.x, dy = q.y - p.y; let t0 = 0, t1 = 1, ok = true; for (const [d, lo, hi, s] of [[dx, a, b, p.x], [dy, a, b, p.y]]) { if (!d) { if (s < lo || s > hi) ok = false; continue; } let u = (lo - s) / d, v = (hi - s) / d; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, v); } if (!ok || t0 >= t1) { cur = null; continue; } const A = { x: p.x + dx * t0, y: p.y + dy * t0 }, B = { x: p.x + dx * t1, y: p.y + dy * t1 }; if (!cur || t0 > 0) { cur = [A]; out.push(cur); } cur.push(B); if (t1 < 1) cur = null; } return out; }
export { hash, key, CLS, orient, area2, inside, KERB };
