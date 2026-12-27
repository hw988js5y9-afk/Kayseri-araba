// Picture finishing. The scene is drawn in high dynamic range, then: ambient occlusion, volumetric haze with sun shafts,
// motion blur, bloom, and ACES filmic tone mapping. The ground is flat and drawn without depth, so it is added analytically.
import * as T from './vendor.js';

/* Soft directional shadows: the penumbra widens with the distance between blocker and ground (PCSS, 6 + 12 samples). */
export function softShadows() {
  const k = 'shadowmap_pars_fragment', s = T.ShaderChunk[k], a = s.indexOf('float getShadow('), b = s.indexOf('return mix( 1.0, shadow, shadowIntensity );', a), e = s.indexOf('}', b); if (a < 0 || b < 0) return;
  T.ShaderChunk[k] = s.slice(0, a) + `float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
  vec3 sc=shadowCoord.xyz/shadowCoord.w;vec3 gx=dFdx(sc),gy=dFdy(sc);float dt=gx.x*gy.y-gx.y*gy.x;vec2 gr=abs(dt)<1e-14?vec2(0.):vec2(gy.y*gx.z-gx.y*gy.z,gx.x*gy.z-gy.x*gx.z)/dt;sc.z+=shadowBias;
  if(sc.x<0.||sc.x>1.||sc.y<0.||sc.y>1.||sc.z>1.)return 1.;
  vec2 px=1./shadowMapSize;float an=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));float cs=cos(an),sn=sin(an);mat2 rm=mat2(cs,sn,-sn,cs);
  float R=max(shadowRadius*.09,px.x*3.),bs=0.,bn=0.;
  for(int i=0;i<6;i++){float f=float(i)+.5;float t=f*2.39996;vec2 o=rm*vec2(cos(t),sin(t))*sqrt(f/6.)*R;float d=unpackRGBAToDepth(texture2D(shadowMap,sc.xy+o));float z=sc.z+clamp(dot(o,gr),-.012,.012);if(d<z){bs+=z-d;bn+=1.;}}
  if(bn<.5)return 1.;
  float pen=clamp(bs/bn*shadowRadius,px.x*1.1,R),lit=0.;
  for(int i=0;i<12;i++){float f=float(i)+.5;float t=f*2.39996;vec2 o=rm*vec2(cos(t),sin(t))*sqrt(f/12.)*pen;lit+=step(sc.z+clamp(dot(o,gr),-.012,.012),unpackRGBAToDepth(texture2D(shadowMap,sc.xy+o)));}
  vec2 ed=min(sc.xy,1.-sc.xy);return mix(1.,lit/12.,shadowIntensity*smoothstep(0.,.05,min(ed.x,ed.y)));
}` + s.slice(e + 1);
}

const VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const COMMON = `precision highp float;varying vec2 vUv;uniform highp sampler2D tD;uniform vec3 eye;uniform mat3 rot;uniform vec2 tn;uniform vec2 nf;
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 ray(vec2 uv){vec2 n=uv*2.-1.;return rot*vec3(n*tn,-1.);}
vec2 hit(vec2 uv,vec3 d){float z=texture2D(tD,uv).x;float t=nf.x*nf.y/(nf.y-z*(nf.y-nf.x));float g=0.;if(d.y<-1e-5){float q=-eye.y/d.y;if(q<t+.02){t=q;g=1.;}}return vec2(t,g);}`;

export class Post {
  constructor(renderer) {
    this.r = renderer; this.ok = true; this.tier = 3; this.blur = true; const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.scn = new T.Scene(); this.q = new T.Mesh(g); this.q.frustumCulled = false; this.scn.add(this.q);
    const C = this.C = { tD: { value: null }, eye: { value: new T.Vector3() }, rot: { value: new T.Matrix3() }, tn: { value: new T.Vector2() }, nf: { value: new T.Vector2() } };
    const M = (u, f) => new T.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: f, depthTest: false, depthWrite: false, toneMapped: false });
    // velocity of every pixel (street against camera, car and its spinning wheels separately) + screen-space ambient occlusion
    this.gM = M({ ...C, pVP: { value: new T.Matrix4() }, carI: { value: new T.Matrix4() }, carP: { value: new T.Matrix4() }, spin: { value: new T.Vector4() }, sh: { value: 0 }, aoOn: { value: 1 }, asp: { value: 2 } }, COMMON + `uniform mat4 pVP,carI,carP;uniform vec4 spin;uniform float sh,aoOn,asp;
vec3 wp(vec2 uv){vec3 d=ray(uv);return d*hit(uv,d).x;}
void main(){vec3 d=ray(vUv);vec2 h=hit(vUv,d);vec3 P=eye+d*h.x;vec3 L=(carI*vec4(P,1.)).xyz;float m=step(abs(L.x),1.14)*step(abs(L.z),2.5)*step(.015,L.y)*step(L.y,1.5)*(1.-h.y);vec3 Q=P;
if(m>.5){for(int i=0;i<4;i++){vec3 c=vec3(i==0||i==2?.98:-.98,.38,i<2?1.49:-1.31);vec2 r=L.yz-c.yz;if(abs(L.x-c.x)<.22&&dot(r,r)<.15&&dot(r,r)>.0025){float a=-spin[i];r=mat2(cos(a),-sin(a),sin(a),cos(a))*r;L.yz=c.yz+r;}}Q=(carP*vec4(L,1.)).xyz;}
vec4 q=pVP*vec4(Q,1.);vec2 v=q.w>.05?(vUv-(q.xy/q.w*.5+.5))*sh:vec2(0.);float l=length(v);v*=min(1.,.055/max(l,1e-5));
float ao=1.;if(aoOn>.5&&h.x<90.){vec3 N=h.y>.5?vec3(0.,1.,0.):normalize(cross(dFdx(P),dFdy(P)));if(dot(N,d)>0.)N=-N;float R=.75;float pr=clamp(R/(h.x*tn.y*2.),.004,.16);float j=ign(gl_FragCoord.xy)*6.2832,s=0.;for(int i=0;i<9;i++){float f=(float(i)+.6)/9.;float t=j+float(i)*2.39996;vec3 V=eye+wp(clamp(vUv+vec2(cos(t)/asp,sin(t))*f*pr,.001,.999))-P;float vv=dot(V,V);s+=max(0.,dot(V,N)-.02-.0015*h.x)/(vv+.06)*step(vv,R*R*2.5);}ao=mix(max(.18,1.-s*.21),1.,smoothstep(55.,90.,h.x));}
gl_FragColor=vec4(v,m,ao);}`);
    // haze that the low sun shines through; buildings cut real shafts into it because every step looks up the shadow map
    this.vM = M({ ...C, tS: { value: null }, sM: { value: new T.Matrix4() }, sun: { value: new T.Vector3() }, sc: { value: new T.Vector3() }, am: { value: new T.Vector3() }, dn: { value: .004 }, shOn: { value: 0 }, time: { value: 0 } }, `#include <common>
#include <packing>
` + COMMON.replace('precision highp float;', '') + `uniform sampler2D tS;uniform mat4 sM;uniform vec3 sun,sc,am;uniform float dn,shOn,time;
float h3(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
void main(){vec3 d=ray(vUv);float dl=length(d);float t=min(hit(vUv,d).x*dl,150.);d/=dl;float c=dot(d,sun),g=.76,hg=(1.-g*g)/pow(1.+g*g-2.*g*c,1.5)*.08+.05;vec3 L=vec3(0.);float T=1.,ds=t/14.,j=ign(gl_FragCoord.xy);
for(int i=0;i<14;i++){float s=(float(i)+j)*ds;vec3 p=eye+d*s;float de=dn*exp(-max(p.y,0.)/16.)*(.35+1.3*n3(p*vec3(.07,.12,.07)+vec3(time*.12,0.,time*.05)));float li=1.;if(shOn>.5){vec4 q=sM*vec4(p,1.);q.xyz/=q.w;if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.&&q.z<1.){vec2 e=min(q.xy,1.-q.xy);li=mix(.55,step(q.z-.0004,unpackRGBAToDepth(texture2D(tS,q.xy))),smoothstep(0.,.06,min(e.x,e.y)));}else li=.55;}float a=de*ds;L+=T*a*(sc*li*hg*4.5+am);T*=exp(-a);}
gl_FragColor=vec4(L,T);}`);
    // bloom: bright parts only, five halvings down and back up
    const B = n => ({ t: { value: null }, px: { value: new T.Vector2() }, ...n });
    this.bP = M(B(), `varying vec2 vUv;uniform sampler2D t;uniform vec2 px;vec4 s(vec2 o){vec3 c=min(max(texture2D(t,vUv+o*px).rgb,0.),vec3(5.));float l=max(c.r,max(c.g,c.b));c*=max(0.,l-1.35)/max(l,1e-4);return vec4(c,1.)/(1.+l*.25);}void main(){vec4 c=s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1));gl_FragColor=vec4(c.rgb/c.a,1.);}`);
    this.bD = M(B(), `varying vec2 vUv;uniform sampler2D t;uniform vec2 px;void main(){vec4 c=texture2D(t,vUv)*4.+texture2D(t,vUv+vec2(-1,-1)*px)+texture2D(t,vUv+vec2(1,-1)*px)+texture2D(t,vUv+vec2(-1,1)*px)+texture2D(t,vUv+vec2(1,1)*px);gl_FragColor=c/8.;}`);
    this.bU = M(B(), `varying vec2 vUv;uniform sampler2D t;uniform vec2 px;void main(){vec4 c=(texture2D(t,vUv+vec2(-1,-1)*px)+texture2D(t,vUv+vec2(1,-1)*px)+texture2D(t,vUv+vec2(-1,1)*px)+texture2D(t,vUv+vec2(1,1)*px))*2.+texture2D(t,vUv+vec2(-2,0)*px)+texture2D(t,vUv+vec2(2,0)*px)+texture2D(t,vUv+vec2(0,-2)*px)+texture2D(t,vUv+vec2(0,2)*px);gl_FragColor=c/12.;}`); this.bU.blending = T.AdditiveBlending; this.bU.transparent = true;
    this.oM = M({ tC: { value: null }, tG: { value: null }, tV: { value: null }, tB: { value: null }, gp: { value: new T.Vector2() }, vp: { value: new T.Vector2() }, k: { value: new T.Vector4(1, 1, 1, 1) }, asp: { value: 2 } }, `varying vec2 vUv;uniform sampler2D tC,tG,tV,tB;uniform vec2 gp,vp;uniform vec4 k;uniform float asp;
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){vec3 c=texture2D(tC,vUv).rgb;float j=ign(gl_FragCoord.xy);
if(k.x+k.y>0.){vec4 g=texture2D(tG,vUv);if(k.x>.5&&dot(g.xy,g.xy)>1e-6){vec3 s=c;float w=1.;float m0=step(.5,g.z);for(int i=0;i<10;i++){vec2 u=clamp(vUv+g.xy*((float(i)+j)/10.-.5),.001,.999);float m=texture2D(tG,u).z;float q=m0>.5?step(.5,m):1.-step(.02,m);s+=min(texture2D(tC,u).rgb,vec3(24.))*q;w+=q;}c=s/w;}
if(k.y>.5){float a=texture2D(tG,vUv+gp*vec2(.75,.25)).w+texture2D(tG,vUv+gp*vec2(-.25,.75)).w+texture2D(tG,vUv+gp*vec2(-.75,-.25)).w+texture2D(tG,vUv+gp*vec2(.25,-.75)).w+g.w+texture2D(tG,vUv+gp*vec2(1.5,-1.5)).w+texture2D(tG,vUv+gp*vec2(-1.5,1.5)).w+texture2D(tG,vUv+gp*vec2(1.5,1.5)).w+texture2D(tG,vUv-gp*1.5).w;a/=9.;c*=mix(vec3(a),vec3(1.),.12*(1.-a));}}
if(k.z>.5){vec4 v=(texture2D(tV,vUv+vp*vec2(.5,1.5))+texture2D(tV,vUv+vp*vec2(-1.5,.5))+texture2D(tV,vUv+vp*vec2(-.5,-1.5))+texture2D(tV,vUv+vp*vec2(1.5,-.5)))*.25;c=c*v.a+v.rgb;}
c+=texture2D(tB,vUv).rgb*k.w;vec2 e=(vUv-.5)*vec2(1.,.8);c*=1.-dot(e,e)*.55;gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
gl_FragColor.rgb+=(j-.5)/255.;}`); this.oM.toneMapped = true;
    this.pv = new T.Matrix4(); this.vp = new T.Matrix4(); this.cp = new T.Matrix4(); this.sp = [0, 0, 0, 0]; this.fresh = true;
  }
  /* tier 1: bloom + ACES. 2: also ambient occlusion and motion blur. 3: also volumetric haze */
  size(w, h, samples) {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h)); if (this.w === w && this.h === h && this.ns === samples) return; this.drop(); this.w = w; this.h = h; this.ns = samples; const RT = (W, H, o = {}) => new T.WebGLRenderTarget(Math.max(4, Math.round(W)), Math.max(4, Math.round(H)), { type: T.HalfFloatType, depthBuffer: false, ...o });
    this.main = RT(w, h, { depthBuffer: true, samples, depthTexture: new T.DepthTexture(w, h, T.UnsignedIntType) }); this.g = RT(w / 2, h / 2); this.v = RT(w / 4, h / 4); this.b = []; let bw = w / 2, bh = h / 2; for (let i = 0; i < 6 && bh > 6; i++) { this.b.push(RT(bw, bh)); bw /= 2; bh /= 2; }
  }
  drop() { for (const t of [this.main, this.g, this.v, ...(this.b || [])]) if (t) { t.depthTexture && t.depthTexture.dispose(); t.dispose(); } this.fresh = true; }
  pass(m, to) { this.q.material = m; this.r.setRenderTarget(to); this.r.render(this.scn, this.cam); }
  cut() { this.fresh = true; }
  render(scene, cam, sky, car, phys, dt, time) {
    const r = this.r, C = this.C; r.setRenderTarget(this.main); r.render(scene, cam); this.info = [r.info.render.calls, r.info.render.triangles]; const ac = r.autoClear, sa = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; r.autoClear = false;
    C.tD.value = this.main.depthTexture; C.eye.value.setFromMatrixPosition(cam.matrixWorld); C.rot.value.setFromMatrix4(cam.matrixWorld); const ty = Math.tan(cam.fov * Math.PI / 360); C.tn.value.set(ty * cam.aspect, ty); C.nf.value.set(cam.near, cam.far); this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const cw = car.root.matrixWorld; this.le = this.le || new T.Vector3(); if (this.le.distanceToSquared(C.eye.value) > 60) this.fresh = true; this.le.copy(C.eye.value); if (this.fresh) { this.pv.copy(this.vp); this.cp.copy(cw); this.sp = [...phys.spin]; this.fresh = false; }
    const t2 = this.tier >= 2, t3 = this.tier >= 3; if (t2) { const u = this.gM.uniforms; u.pVP.value.copy(this.pv); u.carI.value.copy(cw).invert(); u.carP.value.copy(this.cp); const sh = Math.min(1.1, .0135 / Math.max(dt, .004)); u.sh.value = sh; const S = phys.spin.map((s, i) => { const d = s - this.sp[i]; return Math.max(-.55, Math.min(.55, d * sh)) / sh; }); u.spin.value.set(...S); u.asp.value = cam.aspect; this.pass(this.gM, this.g); }
    if (t3) { const u = this.vM.uniforms, s = sky.sun.shadow, L = sky.sun.color, d = 1 - sky.rain * .85; u.shOn.value = s.map && sky.sun.castShadow ? 1 : 0; u.tS.value = s.map ? s.map.texture : null; u.sM.value.copy(s.matrix); u.sun.value.copy(sky.sun.position).sub(sky.sun.target.position).normalize(); u.sc.value.set(L.r, L.g, L.b).multiplyScalar(4 * d); const h = sky.u.hor.value; u.am.value.set(h.x, h.y, h.z).multiplyScalar(.6); u.dn.value = .0005 + .0011 * sky.golden + .0022 * sky.rain + .0009 * sky.night; u.time.value = time; this.pass(this.vM, this.v); }
    const B = this.b; let P = this.bP.uniforms; P.t.value = this.main.texture; P.px.value.set(1 / this.w, 1 / this.h); this.pass(this.bP, B[0]); for (let i = 1; i < B.length; i++) { P = this.bD.uniforms; P.t.value = B[i - 1].texture; P.px.value.set(1 / B[i - 1].width, 1 / B[i - 1].height); this.pass(this.bD, B[i]); } for (let i = B.length - 1; i > 0; i--) { P = this.bU.uniforms; P.t.value = B[i].texture; P.px.value.set(.5 / B[i].width, .5 / B[i].height); this.pass(this.bU, B[i - 1]); }
    const o = this.oM.uniforms; o.tC.value = this.main.texture; o.tG.value = this.g.texture; o.tV.value = this.v.texture; o.tB.value = B[0].texture; o.gp.value.set(1 / this.g.width, 1 / this.g.height); o.vp.value.set(1 / this.v.width, 1 / this.v.height); o.k.value.set(t2 && this.blur ? 1 : 0, t2 ? 1 : 0, t3 ? 1 : 0, .013 + .012 * sky.night); this.pass(this.oM, null); r.autoClear = ac; r.shadowMap.autoUpdate = sa; this.pv.copy(this.vp); this.cp.copy(cw); this.sp = [...phys.spin];
  }
  /* Some browsers cannot resolve a multisampled depth texture. Look at the real result once and step down if it is empty. */
  check(draw) {
    const gl = this.r.getContext(), px = new Uint8Array(4), test = () => { while (gl.getError()) { } draw(); let s = 0; for (let i = 1; i < 6; i++) { gl.readPixels(gl.drawingBufferWidth * i / 6 | 0, gl.drawingBufferHeight * (.25 + .12 * i) | 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); s += px[0] + px[1] + px[2]; } return !gl.getError() && s > 12; };
    if (test()) return true; this.size(this.w, this.h - 0, 0); if (test()) { this.maxS = 0; return true; } this.ok = false; return false;
  }
}

/* Exhaust flames: crossed sheets with a burning noise pattern, bright enough to bloom, plus their glow on the road. */
export class Flames {
  constructor(car, pipes) {
    const mk = (g, f, o) => { const m = new T.Mesh(g, new T.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, toneMapped: false, vertexShader: 'attribute float id;uniform vec2 a;varying vec2 vU;varying float vA;void main(){vU=uv;vA=id<.5?a.x:a.y;vec3 p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}', fragmentShader: f })); m.renderOrder = o; m.frustumCulled = false; m.visible = false; car.root.add(m); return m; };
    this.u = { a: { value: new T.Vector2() }, t: { value: 0 } }; this.v = [0, 0]; this.q = []; this.pt = 0; const p = [], u = [], d = [], ix = [], quad = (P, U, i) => { const n = p.length / 3; for (let k = 0; k < 4; k++) { p.push(...P[k]); u.push(...U[k]); d.push(i); } ix.push(n, n + 1, n + 2, n, n + 2, n + 3); }, U = [[0, 0], [1, 0], [1, 1], [0, 1]], G = () => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.setAttribute('id', new T.Float32BufferAttribute(d, 1)); g.setIndex([...ix]); p.length = u.length = d.length = ix.length = 0; return g; };
    pipes.forEach(([x, y, z], i) => { for (let k = 0; k < 4; k++) { const a = k * .785, c = Math.cos(a) * .11, s = Math.sin(a) * .11; quad([[x - c, y - s, z], [x + c, y + s, z], [x + c, y + s + .07, z - .8], [x - c, y - s + .07, z - .8]], U, i); } const w = .13; quad([[x - w, y - w, z - .05], [x + w, y - w, z - .05], [x + w, y + w, z - .05], [x - w, y + w, z - .05]], [[-2, 0], [-1, 0], [-1, 1], [-2, 1]], i); }); const N = 'uniform float t;varying vec2 vU;varying float vA;float h(vec2 p){p=fract(p*vec2(.1031,.113));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}';
    this.m = mk(G(), N + 'void main(){if(vU.x<-.5){vec2 q=vec2(vU.x+1.5,vU.y-.5)*2.;float r=exp(-dot(q,q)*5.);gl_FragColor=vec4(vec3(2.4,1.0,.25)*r*vA,1.);return;}float x=abs(vU.x-.5)*2.,y=vU.y/max(.15,min(1.,vA));if(y>1.)discard;float f=n(vec2(vU.x*5.,vU.y*7.-t*26.))*.65+n(vec2(vU.x*11.,vU.y*15.-t*44.))*.35;float w=mix(.62,.12,y)*(.7+.6*f);float b=smoothstep(w,w*.25,x)*smoothstep(1.,.35,y+f*.45);vec3 c=mix(vec3(2.4,1.0,.22),vec3(1.5,.24,.015),smoothstep(.05,.6,y));c=mix(vec3(.25,.6,2.6),c,smoothstep(.0,.20,y));gl_FragColor=vec4(c*b*min(1.,vA*1.4),1.);}', 14);
    pipes.forEach(([x, , z], i) => quad([[x - 1.1, .03, z + .5], [x + 1.1, .03, z + .5], [x + 1.1, .03, z - 1.9], [x - 1.1, .03, z - 1.9]], U, i)); this.g = mk(G(), 'varying vec2 vU;varying float vA;void main(){vec2 q=(vU-.5)*2.;float r=max(0.,1.-length(q));gl_FragColor=vec4(vec3(1.,.36,.07)*r*r*vA*.55,1.);}', -11); this.g.layers.set(1);
  }
  pop(k) { this.v[0] = Math.max(this.v[0], k * (.75 + Math.random() * .4)); this.v[1] = Math.max(this.v[1], k * (.75 + Math.random() * .4)); }
  update(dt, p, up, snd) {
    this.u.t.value = (this.u.t.value + dt) % 50; const k = Math.exp(-dt * 13); this.v[0] *= k; this.v[1] *= k; if (up) { this.pop(1); snd.pop(.8); } if (p.thr > .6) this.pt = 1; if (this.pt && p.thr < .15) { this.pt = 0; if (p.rpm > 4200 && !p.rev) { const n = 3 + Math.random() * 3 | 0; let t = .05; for (let i = 0; i < n; i++) { this.q.push(t); t += .06 + Math.random() * .13; } } } if (p.thr > .3) this.q.length = 0;
    for (let i = this.q.length - 1; i >= 0; i--) if ((this.q[i] -= dt) <= 0) { this.q.splice(i, 1); const s = .55 + Math.random() * .5; this.v[Math.random() * 2 | 0] = s; snd.pop(s * .7); } if (p.thr > .85 && p.rpm > 6600) for (let i = 0; i < 2; i++) this.v[i] = Math.max(this.v[i], .22 + Math.random() * .16);
    this.u.a.value.set(this.v[0], this.v[1]); this.m.visible = this.g.visible = this.v[0] + this.v[1] > .04;
  }
}
