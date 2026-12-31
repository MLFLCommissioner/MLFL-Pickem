// MLFL pack openings. Built from its parts; loaded only when somebody is about to open a pack.
window.PackFX=(()=>{'use strict';
// ---------------------------------------------------------------------------------------------------------------------
// MLFL pack openings. One little engine, loaded only when somebody is about to open a pack.
//
// Everything lives in one world measured in CSS pixels, with 0,0,0 in the middle of the screen, y down and z toward you.
// The cards are ordinary HTML (the site's own cards) and the foil, light and particles are WebGL, on one canvas behind the
// cards and one in front. Both use the same camera and the same matrices, so a card and the light on it never drift apart.
// All motion comes from one clock (springs and tweens), so nothing waits on a CSS transition and anything can be sped up,
// interrupted or skipped from wherever it is.
// ---------------------------------------------------------------------------------------------------------------------
const TAU = Math.PI * 2, PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), sat = (v) => clamp(v, 0, 1), lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const E = {
  lin: (t) => t,
  in2: (t) => t * t, out2: (t) => 1 - (1 - t) * (1 - t),
  in3: (t) => t * t * t, out3: (t) => 1 - Math.pow(1 - t, 3), out4: (t) => 1 - Math.pow(1 - t, 4), out5: (t) => 1 - Math.pow(1 - t, 5),
  io2: (t) => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2), io3: (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  io: (t) => t * t * t * (t * (t * 6 - 15) + 10),
  back: (t) => { const c = 1.70158, d = t - 1; return 1 + (c + 1) * d * d * d + c * d * d; },
};
// Repeatable randomness, so a test can film the same opening twice.
let seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rr = (a, b) => a + (b - a) * rnd(), pickOf = (a) => a[(rnd() * a.length) | 0];
const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const hsv = (h, s, v) => { const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };

// ---- matrices (column major, the order both CSS matrix3d and WebGL want) ----
// Move, then lean (z), then tip (x), then turn (y), then scale.
function M(x, y, z, rx, ry, rz, sx, sy) {
  if (sx == null) sx = 1; if (sy == null) sy = sx;
  const cx = Math.cos(rx), sX = Math.sin(rx), cy = Math.cos(ry), sY = Math.sin(ry), cz = Math.cos(rz), sZ = Math.sin(rz);
  const a00 = cy, a01 = 0, a02 = sY, a10 = sX * sY, a11 = cx, a12 = -sX * cy, a20 = -cx * sY, a21 = sX, a22 = cx * cy;
  return [(cz * a00 - sZ * a10) * sx, (sZ * a00 + cz * a10) * sx, a20 * sx, 0,
    (cz * a01 - sZ * a11) * sy, (sZ * a01 + cz * a11) * sy, a21 * sy, 0,
    (cz * a02 - sZ * a12), (sZ * a02 + cz * a12), a22, 0, x, y, z, 1];
}
const mulPt = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
const f4 = (v) => (Math.abs(v) < 1e-5 ? 0 : +v.toFixed(5));
const cssM = (m) => 'matrix3d(' + m.map(f4).join(',') + ')';

// ---- springs: exact for any frame length, so a dropped frame never makes one jump or blow up ----
class Spring {
  constructor(x, hz, z) { this.x = x; this.v = 0; this.to = x; this.hz = hz || 3; this.z = z == null ? .8 : z; }
  go(to, hz, z) { this.to = to; if (hz) this.hz = hz; if (z != null) this.z = z; return this; }
  set(x) { this.x = this.to = x; this.v = 0; return this; }
  step(dt) {
    const w = this.hz * TAU, z = this.z, d = this.x - this.to;
    if (Math.abs(d) < 1e-6 && Math.abs(this.v) < 1e-6) { this.x = this.to; this.v = 0; return this.x; }
    if (z >= .999) { const e = Math.exp(-w * dt), c = this.v + w * d; this.x = this.to + (d + c * dt) * e; this.v = (this.v - w * c * dt) * e; return this.x; }
    const wd = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt), b = (this.v + z * w * d) / wd;
    this.x = this.to + e * (d * c + b * s); this.v = e * ((b * wd - z * w * d) * c - (d * wd + z * w * b) * s); return this.x;
  }
}
// ---- the printed art: every pack's wrapper, and the back of the cards, drawn once on a canvas ----
const AW = 768, AH = 1178; // wrapper art, 292 x 448 on screen
const PAL = {
  reg: { a: '#0b0502', b: '#412207', c: '#d18412', d: '#ffcb58', e: '#fff2c6', glow: '#ffc04a', t: ['MLFL', 'PACK'], tag: 'REGULAR SEASON', holo: .22 },
  po: { a: '#02050f', b: '#092352', c: '#2d78dc', d: '#a5d6ff', e: '#f3fbff', glow: '#62b1ff', t: ['PLAYOFF', 'PACK'], tag: 'POSTSEASON', holo: .5 },
  day: { a: '#020e08', b: '#083a21', c: '#1ba058', d: '#93f0b8', e: '#effff5', glow: '#46de88', t: ['DAILY', 'PACK'], tag: 'FREE EVERY DAY', holo: .2 },
  free: { a: '#020d0e', b: '#07393d', c: '#17a3a6', d: '#8cf0ec', e: '#eefffe', glow: '#40dcd6', t: ['FREE', 'PACK'], tag: 'FREE EVERY WEEK', holo: .2 },
  gd: { a: '#07080a', b: '#292d34', c: '#8b95a4', d: '#e3e9f1', e: '#ffffff', glow: '#cdd8e8', t: ['GAME', 'PACK'], tag: 'FOUND LIVE', holo: .4 },
  god: { a: '#05020f', b: '#2a0f5e', c: '#8a4bff', d: '#ffd98a', e: '#fffaf0', glow: '#b98bff', t: ['GOD', 'PACK'], tag: 'NO COMMONS', holo: 1, cosmic: 1 },
  wel: { a: '#12020d', b: '#480b39', c: '#cf2f92', d: '#ff9dd8', e: '#fff1fa', glow: '#ff5cb7', t: ['WELCOME', 'PACK'], tag: 'YOUR FIRST CARDS', holo: .3 },
  gift: { a: '#120202', b: '#5b0910', c: '#d42a36', d: '#ffc06b', e: '#fff6e6', glow: '#ff5648', t: ['GIFT', 'PACK'], tag: 'FROM THE COMMISH', holo: .25, ribbon: 1 },
};
PAL.gdx = PAL.gd;
const FONT = "'MLFX','Barlow Condensed',Impact,sans-serif";
const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Seamless noise the shaders share: red/green = how crumpled foil leans, blue = soft clouds, alpha = grain.
function noiseTex() {
  const N = 256, G = 64, gr = new Float32Array(G * G * 2), s0 = seed; seed = 4242; for (let i = 0; i < G * G; i++) { const a = rnd() * TAU; gr[i * 2] = Math.cos(a); gr[i * 2 + 1] = Math.sin(a); }
  const pn = (x, y, p) => { const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10); const d = (ix, iy) => { const k = (((iy % p + p) % p) % G * G + ((ix % p + p) % p) % G) * 2; return gr[k] * (x - ix) + gr[k + 1] * (y - iy); }; return lerp(lerp(d(x0, y0), d(x0 + 1, y0), u), lerp(d(x0, y0 + 1), d(x0 + 1, y0 + 1), u), v); };
  const ht = new Float32Array(N * N), cl = new Float32Array(N * N);
  // Long soft folds first, then finer ones riding on them. Ridges are rounded off so highlights roll over them instead of snapping.
  const rg = (v, e) => Math.sqrt(v * v + e * e);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = y * N + x, wx = pn(u * 3 + 1, v * 3, 3) * .32, wy = pn(u * 3, v * 3 + 2, 3) * .32;
    ht[i] = rg(pn(u * 4 + wx * 2, v * 4 + wy * 2, 4), .07) * 1.0 + rg(pn(u * 9 + wy * 3, v * 9 + wx * 3, 9), .06) * .34 + pn(u * 21, v * 21, 21) * .055;
    cl[i] = pn(u * 4, v * 4, 4) * .55 + pn(u * 8 + 5, v * 8, 8) * .28 + pn(u * 16, v * 16 + 9, 16) * .15 + pn(u * 32, v * 32, 32) * .07; }
  const o = new Uint8Array(N * N * 4); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, q = (a, b) => ht[((b + N) % N) * N + (a + N) % N]; o[i * 4] = clamp(128 + (q(x - 2, y) - q(x + 2, y)) * 1150, 0, 255); o[i * 4 + 1] = clamp(128 + (q(x, y - 2) - q(x, y + 2)) * 1150, 0, 255); o[i * 4 + 2] = clamp(128 + cl[i] * 190, 0, 255); o[i * 4 + 3] = rnd() * 256; }
  seed = s0; return { d: o, w: N, h: N };
}
// ---- WebGL: the foil pouch, the light on the cards, the room, and every particle ----
const HEAD = `#version 300 es
precision highp float;precision highp int;
`;
const PROJ = `uniform vec2 uH;uniform float uP;uniform vec4 uCam;
vec3 cam(vec3 p){float c=cos(uCam.z),s=sin(uCam.z);return vec3(vec2(c*p.x-s*p.y,s*p.x+c*p.y)*uCam.w+uCam.xy,p.z*uCam.w);}
vec4 proj(vec3 p){p=cam(p);float w=1.-p.z/uP;return vec4(p.x/uH.x,-p.y/uH.y,-p.z/3000.*w,w);}
`;
// The pouch: a pillow with crimped ends that can be torn along the top. One formula for the front, the back and the strip that comes off.
const PACK_VS = HEAD + PROJ + `
layout(location=0) in vec2 aUV;
uniform mat4 uM;uniform vec2 uS;uniform float uD,uTear,uDir,uOpen,uT,uPart,uSide,uCurl,uDent;
out vec2 vUv;out vec3 vPos,vN,vTa,vBi;out float vThick;
const float VT=.118;
float jag(float u){return .0052*sin(u*83.)+.004*sin(u*191.+1.3)+.0028*sin(u*389.+.7);}
float tl(float u){return VT+jag(u);}
vec3 pouch(vec2 uv){
  float u=uv.x,v=uv.y;const float S=.082;
  float vs=clamp((v-S)/(1.-2.*S),0.,1.),f=pow(max(sin(3.14159*vs),0.),.46),e=1.-pow(abs(2.*u-1.),2.7);
  float z=uD*f*e;
  // creases running out of the crimped ends, deeper near them
  float a=exp(-vs/.085)*smoothstep(0.,.03,vs),b=exp(-(1.-vs)/.085)*smoothstep(0.,.03,1.-vs);
  z+=(a*(3.4*sin(u*47.+sin(u*13.)*2.4)+2.*sin(u*83.+2.))+b*(3.4*sin(u*43.+sin(u*11.+2.)*2.4)+2.*sin(u*89.+1.)))*e;
  // cards inside press a soft rectangle into the foil
  float bx=smoothstep(.5,.40,abs(u-.5))*smoothstep(.5,.42,abs(vs-.5));z+=bx*2.4*f;
  z-=uDent*22.*exp(-pow((u-.5)*3.2,2.)-pow((vs-.45)*3.6,2.));
  float x=(u-.5)*uS.x*(1.-.03*f),y=(v-.5)*uS.y;
  z*=uSide;
  float p=uDir>0.?u:1.-u,torn=smoothstep(0.,.16,uTear*1.02-p);
  if(uPart<1.5){float o=uOpen*torn*exp(-max(v-tl(u),0.)/.085)*sin(3.14159*u);z+=uSide*o*34.;y+=o*(uSide>0.?13.:-3.);x+=(u-.5)*o*-10.;}
  else{ // the strip rolls back over itself along a slanted line that follows the tear
    float xf=(uDir>0.?uTear-.5:.5-uTear)*uS.x*1.02,yc=(VT-.5)*uS.y,ph=.42;
    vec2 n=vec2(-uDir*cos(ph),sin(ph)),q=vec2(x,y)-vec2(xf,yc);float s=dot(q,n);
    if(s>0.&&uTear>.001){float r=uCurl*(1.+s*.0016),th=s/r;float k=th<3.14159?sin(th)*r:-(s-3.14159*r);float zz=th<3.14159?r*(1.-cos(th)):2.*r;
      vec2 d=vec2(x,y)+n*(k-s);x=d.x;y=d.y;z=z*cos(min(th,3.14159))+zz+sin(s*.055-uT*10.)*min(s*.02,2.5);}
  }
  return vec3(x,y,z);
}
void main(){
  float v=uPart>1.5?aUV.y*(VT+.022):(VT-.022)+aUV.y*(1.-VT+.022);vec2 uv=vec2(aUV.x,v);vUv=uv;const float d=.004;
  vec3 p=pouch(uv),tu=pouch(uv+vec2(d,0.))-pouch(uv-vec2(d,0.)),tv=pouch(uv+vec2(0.,d))-pouch(uv-vec2(0.,d));
  mat3 R=mat3(uM);vTa=normalize(R*tu);vBi=normalize(R*tv);vN=normalize(cross(vTa,vBi))*(uPart>1.5?1.:uSide);
  vec4 w=uM*vec4(p,1.);vPos=cam(w.xyz);gl_Position=proj(w.xyz);
}`;
const PACK_FS = HEAD + `
uniform sampler2D uArt,uNrm,uNoi;uniform vec2 uS;uniform float uP,uT,uTear,uDir,uPart,uSide,uGlow,uSweep,uFade,uHolo,uLit;uniform vec3 uGC,uRim;
in vec2 vUv;in vec3 vPos,vN,vTa,vBi;out vec4 o;
const float VT=.118;
float jag(float u){return .0052*sin(u*83.)+.004*sin(u*191.+1.3)+.0028*sin(u*389.+.7);}
float bx(float a,float c,float w,float s){return smoothstep(c-w-s,c-w,a)*(1.-smoothstep(c+w,c+w+s,a));}
// The studio the foil reflects: two tall softboxes, a strip overhead, a warm floor, and a bar of light that can sweep past.
vec3 env(vec3 d,float k){ // k = how soft: the same room seen through polished or brushed metal
  float up=-d.y,a=atan(d.x,max(d.z,-.2)+.22);
  vec3 c=mix(vec3(.012,.010,.012),vec3(.085,.095,.12),smoothstep(-.5,.95,up));
  c+=vec3(.17,.10,.045)*smoothstep(-.15,-.85,up);
  c+=vec3(1.9,1.8,1.62)*bx(a,-.76,.09,.16+k)*smoothstep(-.85,-.15,up)*(1.-smoothstep(.4,.95,up));
  c+=vec3(.80,.94,1.25)*bx(a,.95,.05,.17+k)*smoothstep(-.75,0.,up)*(1.-smoothstep(.35,.95,up));
  c+=vec3(1.3,1.27,1.2)*bx(up,.72,.04,.15+k)*(1.-smoothstep(.35,1.2,abs(a)));
  c+=vec3(3.,2.8,2.4)*exp(-pow((a+up*.35-uSweep)/(.10+k*.4),2.));
  return c;
}
void main(){
  vec2 uv=vUv;float h=uv.y*uS.y,px=fwidth(h)+1e-4,pu=fwidth(uv.x*uS.x)+1e-4;
  vec4 nz=texture(uNoi,uv*vec2(1.15,1.75)),n2=texture(uNoi,uv*vec2(3.1,4.6)+.37);
  // cut edges: zigzag top and bottom, straight sides
  float ser=abs(fract(uv.x*23.)-.5)*13.;
  float al=clamp(min(h-ser,(1.-uv.y)*uS.y-ser)/px+.5,0.,1.)*clamp(min(uv.x,1.-uv.x)*uS.x/pu+.5,0.,1.);
  // the tear: rough on both sides, only where it has got to
  float p=uDir>0.?uv.x:1.-uv.x,gone=smoothstep(0.,.02,uTear*1.02-p),line=(VT+jag(uv.x))*uS.y+(n2.b-.5)*3.2,dl=h-line,rough=0.;
  if(uPart>1.5){al*=clamp(-dl/px+.5+(1.-gone)*1.5,0.,1.);rough=gone*smoothstep(2.6,.6,-dl);}
  else{al*=clamp(dl/px+.5+(1.-gone)*4.,0.,1.);rough=gone*smoothstep(2.6,.6,dl);}
  if(al<.004)discard;
  bool inside=uPart>1.5?!gl_FrontFacing:uSide<0.&&gl_FrontFacing==false;
  vec4 nm=texture(uNrm,uv);vec3 art=texture(uArt,uv).rgb;art*=art; // to light
  float seal=1.-smoothstep(.078,.084,min(uv.y,1.-uv.y)),ends=exp(-(min(uv.y,1.-uv.y)-.08)/.09)*(1.-seal);
  vec3 N=normalize(vN),T=normalize(vTa),B=normalize(vBi);
  vec2 c1=(nz.xy-.5)*mix(.30,.10,seal)*(1.+ends*1.1),c2=(n2.xy-.5)*(.07+.10*ends);vec2 em=(nm.xy-.5)*mix(.95,.55,seal);
  if(inside){em=vec2(0.);art=vec3(.13,.135,.145);}
  vec3 V=normalize(vec3(0.,0.,uP)-vPos);if(dot(N,V)<0.)N=-N;
  vec3 n=normalize(N+T*(c1.x+c2.x+em.x)+B*(c1.y+c2.y+em.y)),nf=normalize(N+T*(c1.x*.8)+B*(c1.y*.8));
  float nv=max(dot(n,V),0.),metal=inside?1.:nm.b,rb=inside?.10:nm.a;
  vec3 R=reflect(-V,n),Rf=reflect(-V,nf),e=env(R,.06),ew=env(Rf,.0);
  float fr=pow(1.-max(dot(nf,V),0.),4.);
  float dif=.30+.70*max(dot(n,normalize(vec3(-.45,-.62,.72))),0.);
  float lum=dot(art,vec3(.3,.6,.1));
  vec3 tint=mix(vec3(lum*1.4+.05),art*2.6+.02,.88);              // metal takes the ink's color
  if(inside)tint=vec3(.98,1.,1.06)*(.75+.5*nz.b);
  vec3 col=art*dif*mix(1.25,.72,metal)+e*tint*(.12+1.05*metal)+ew*(.035+.30*fr)*(1.-.35*metal);
  // rainbow foil: the color depends on how the crinkle leans and where you look from
  float ph=dot(n.xy,vec2(1.9,2.6))+uv.x*.9-uv.y*.65+R.x*.5+uT*.02;vec3 rbw=.5+.5*cos(6.2832*(ph+vec3(0.,.33,.67)));
  float gl2=smoothstep(.972,1.,texture(uNoi,uv*vec2(5.,7.6)+floor(R.xy*3.)*.13).a);
  col+=(rbw*rbw*(.035+.62*dot(e,vec3(.33)))+gl2*vec3(1.5)*dot(ew,vec3(.4)))*rb*uHolo*(.25+1.2*sqrt(lum));
  // light coming from inside: through the opening, and faintly through the foil
  float near=exp(-max(dl,0.)/16.)*gone,deep=exp(-max(dl,0.)/130.)*smoothstep(0.,.3,uTear*1.05-p);
  if(uPart<1.5&&uSide>0.)col+=uGC*uGlow*(near*1.35+(deep*.10+exp(-max(dl,0.)/46.)*gone*.26)*(.5+nz.b));
  if(uPart<1.5&&uSide<0.)col=art*.10+uGC*uGlow*(.55+1.4*exp(-max(dl,0.)/60.))*(.7+.6*nz.b);
  if(uPart>1.5)col+=uGC*uGlow*(inside?.16:.06)*gone;
  col=mix(col,vec3(.72,.70,.66)+uGC*uGlow*.7,rough*.8);
  col+=uRim*pow(1.-max(dot(N,V),0.),2.6);
  col*=uLit*1.28;col=mix(vec3(dot(col,vec3(.3,.59,.11))),col,1.12);col=max(col,0.);col=(col*(1.+col*.16))/(1.+col*.82);col=pow(col,vec3(.4545)); // film-like shoulder, colors kept
  al*=uFade;o=vec4(col*al,al);
}`;
// Everything that glows, flies or falls: one batch of quads, one shader, a shape number each.
const SPR_VS = HEAD + PROJ + `
layout(location=0) in vec3 aP;layout(location=1) in vec2 aUV;layout(location=2) in vec4 aC;layout(location=3) in vec4 aT;
out vec2 vU;out vec4 vC;flat out int vK;flat out vec3 vQ;
void main(){vU=aUV;vC=aC;vK=int(aT.x+.5);vQ=aT.yzw;gl_Position=proj(aP);}`;
const SPR_FS = HEAD + `
uniform sampler2D uNoi;uniform float uT;
in vec2 vU;in vec4 vC;flat in int vK;flat in vec3 vQ;out vec4 o;
vec3 hue(float h){return clamp(abs(fract(h+vec3(0.,.667,.333))*6.-3.)-1.,0.,1.);}
void main(){
  vec2 u=vU;float r=length(u),a=0.;vec3 c=vC.rgb;
  if(vK==0){float g=max(0.,1.-r);a=g*g*(1.2-.2*g);c=mix(c,vec3(1.),vQ.x*pow(max(0.,1.-r*2.6),2.));}                                 // soft glow, hot middle
  else if(vK==1){float t=u.x*.5+.5,w=mix(.18,1.,t),y=1.-min(abs(u.y)/w,1.);a=y*y*t*t*smoothstep(1.,.86,t);c=mix(c,vec3(1.),smoothstep(.45,1.,t)*y);} // spark
  else if(vK==2){vec2 q=fwidth(u);a=clamp((1.-abs(u.x))/q.x,0.,1.)*clamp((1.-abs(u.y))/q.y,0.,1.);a*=smoothstep(-1.15,-.55,u.x+u.y*.35)*smoothstep(-1.25,-.7,-u.x-u.y*.2);c=c*(.40+vQ.x*1.1)+vec3(pow(min(vQ.x,1.4),4.)*.45);}                 // foil flake
  else if(vK==3){float w=vQ.x,an=atan(u.y,u.x)/6.28318,n=texture(uNoi,vec2(an*2.,vQ.y*3.1)).b,d=r-(1.-w*1.2);a=(d<0.?exp(d/(w*1.35)):exp(-d*d/(w*w*.05)))*mix(1.,.35+1.3*n,min(vQ.y,1.));a*=smoothstep(1.,.97,r)*(.15+.85*smoothstep(.2,.9,r));c=mix(c,vec3(1.),smoothstep(w*.4,0.,abs(d))*.7);} // shock ring
  else if(vK==4){float x=abs(u.x),y=abs(u.y);a=max(0.,1.-x)*exp(-y*34.)*.9+max(0.,1.-y)*exp(-x*34.)*.9+pow(max(0.,1.-r*3.4),2.)*1.4;a*=max(0.,1.-r);c=mix(c,vec3(1.),sat_(a));}     // glint
  else if(vK==5){a=smoothstep(1.,.86,r)*(.5+.5*smoothstep(.45,.95,r));}                                                           // out of focus dust
  else if(vK==6){float e=1.-u.y*.5-.5,b=min(u.y+1.,e-abs(u.x));float q=fwidth(b);float in_=clamp(b/q,0.,1.),eg=exp(-b*11.);vec3 i=hue(vQ.y+u.x*.16+u.y*.22);float fl=min(vQ.x,1.3);c=mix(i,vec3(1.),.25)*(.30+fl*.9)+vec3(eg*(.35+fl*.5))+vec3(fl*fl*fl*.35);a=in_*clamp(.34+eg*.6+fl*.45,0.,1.);}       // shard
  else if(vK==7){float y=u.y*.5+.5,w=mix(.42,1.,y),x=abs(u.x)/w;float n=texture(uNoi,vec2(u.x*.31+vQ.x,y*.12-uT*.05)).b;a=pow(max(0.,1.-x),1.6)*pow(1.-y,1.15)*(.35+1.3*n);a+=pow(max(0.,1.-x*2.6),2.)*pow(1.-y,2.)*.5;} // beam
  else if(vK==8){float an=atan(u.y,u.x)/6.28318;float n=texture(uNoi,vec2(an*3.+vQ.x,vQ.x*.5+.13)).b*texture(uNoi,vec2(an*7.-vQ.x*1.7,.61)).b*2.;a=smoothstep(.34,.95,n)*pow(max(0.,1.-r),1.35)*smoothstep(0.,.2,r);c=mix(c,hue(an*2.+vQ.x*2.),vQ.y);} // rays
  else if(vK==9){float n=texture(uNoi,u*.22+vQ.xy).b;a=pow(max(0.,1.-r),1.4)*smoothstep(.28,.85,n);}                                    // smoke
  else if(vK==10){a=1.;}
  else if(vK==11){float y=1.-abs(u.y);a=pow(1.-u.x,1.6)*y*y;c=mix(c,vec3(1.),pow(1.-u.x,6.)*y);}                                       // trail behind an edge
  else if(vK==12){a=pow(max(0.,1.-r),2.2);c=mix(c,vec3(1.,.93,.7),pow(max(0.,1.-r*1.8),1.5));}                                      // ember
  else if(vK==13){float d=abs(u.y);a=(exp(-d*d*220.)+.35*exp(-d*9.)*(1.-d))*pow(max(0.,1.-abs(u.x)),.7);c=mix(c,vec3(1.),exp(-d*d*500.)*.8);}               // flat flare
  else if(vK==14){a=pow(max(0.,1.-r),1.1)*vQ.x;}                                                                               // plain shade
  a*=vC.a;o=vec4(c*a,a*vQ.z);if(vK==6||vK==2)o.a=a;if(vK==14)o=vec4(0.,0.,0.,a);
}`.replace('sat_(a)', 'clamp(a,0.,1.)');
// Light on a card. Drawn right over the HTML card with the same matrix: gloss, rainbow foil, a glowing edge, and shade as it turns.
const CARD_VS = HEAD + PROJ + `
layout(location=0) in vec2 aUV;uniform mat4 uM;uniform vec2 uS;uniform float uPad;out vec2 vQ;out vec3 vPos;flat out vec3 vN;
void main(){vQ=(aUV-.5)*(uS+uPad*2.);vec4 w=uM*vec4(vQ,0.,1.);vN=normalize(mat3(uM)*vec3(0.,0.,1.));vPos=cam(w.xyz);gl_Position=proj(w.xyz);}`;
const CARD_FS = HEAD + `
uniform sampler2D uNoi;uniform vec2 uS;uniform float uP,uT,uR,uGloss,uHolo,uKind,uEdge,uSweep,uShade,uAura,uHot,uPad,uNight,uNew,uHeadOn;uniform vec3 uC,uC2;uniform vec4 uHB;uniform sampler2D uHead;
in vec2 vQ;in vec3 vPos;flat in vec3 vN;out vec4 o;
vec3 hue(float h){return clamp(abs(fract(h+vec3(0.,.667,.333))*6.-3.)-1.,0.,1.);}
float rr(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float bx(float a,float c,float w,float s){return smoothstep(c-w-s,c-w,a)*(1.-smoothstep(c+w,c+w+s,a));}
void main(){
  float d=rr(vQ,uS*.5,uR),q=fwidth(d),in_=clamp(.5-d/q,0.,1.);vec3 V=normalize(vec3(0.,0.,uP)-vPos),N=vN;float nv=dot(N,V);if(nv<0.){N=-N;nv=-nv;}
  vec3 R=reflect(-V,N);vec2 uv=vQ/uS;vec4 nz=texture(uNoi,uv*vec2(1.,1.5)*1.3),n2=texture(uNoi,uv*vec2(5.,7.5));
  float al=0.;vec3 c=vec3(0.);
  // shade: darker as it turns edge on
  float sh=in_*uShade*(1.-smoothstep(.12,.92,nv))*.72;al=max(sh,in_*uNight);
  // gloss: soft windows sliding over the face as it tips
  float a=R.x*1.5+uv.x*.62-uv.y*.24,turn=smoothstep(.995,.90,nv),g=(bx(a,-.46,.10,.20)*.55+bx(a,.62,.05,.14)*.4)*mix(.22,1.,turn)+exp(-pow((a+R.y*.6-uSweep)/.075,2.))*1.35;
  // The newer cards: foil lives in the picture behind the player and along the metal rim, and leaves the words alone.
  float art=1.,rim=0.,man=0.;vec2 q1=uv+.5;
  if(uNew>.5){rim=smoothstep(-uS.x*.040,-uS.x*.024,d);bool cr=uNew>2.5;float ln=cr?.5760+.0520*(1.-abs(q1.x*2.-1.)):mix(.6247,.5781,q1.x);art=uNew<1.5||cr?smoothstep(.006,-.006,q1.y-ln)*(1.-rim):0.;if(cr?abs(q1.x-.5)<.165&&q1.y<.135-.11*max(0.,abs(q1.x-.5)-.02):q1.x<.278&&q1.y<.135)art=0.;
    if(uHeadOn>.5){vec2 hu=(q1-uHB.xy)/uHB.zw;if(hu.x>0.&&hu.x<1.&&hu.y>0.&&hu.y<1.)man=texture(uHead,hu).a;}else if(uNew<1.5||uNew>2.5)man=smoothstep(1.2,.7,length((q1-vec2(.5,.44))/vec2(.22,.21)));}
  g*=.6+.8*nz.b;c+=vec3(1.,.985,.95)*g*uGloss*in_*(uNew>.5?.24+.40*art*(1.-man)+rim*1.4:1.);
  // foil
  if(uHolo>.003){
    float t=uT*.05,pz=R.x*1.9+R.y*2.3;vec3 f=vec3(0.);
    if(uKind<1.5){float b=uv.x*1.6-uv.y*2.6+pz+t;f=mix(uC,hue(b*.5),.50)*(.10+.90*pow(.5+.5*sin(b*12.),3.))*(.45+1.1*nz.b);}               // rare: brushed bands
    else if(uKind<2.5){                                                                                                    // legendary: a sunburst pressed into gold
      vec2 q=uv*vec2(1.,1.49)-vec2(0.,-.24);float an=atan(q.y,q.x)/6.28318,rd=length(q);float ry=pow(.5+.5*sin(an*150.8+pz*5.+sin(rd*9.-t*6.)*.8),5.),bd=pow(.5+.5*sin((uv.x*1.5-uv.y*2.3+pz*1.5+t)*6.),2.);
      f=mix(uC,uC2,.35+.65*bd)*(ry*(.35+1.25*bd)+.22*bd)*smoothstep(.10,.42,rd);}
    else if(uKind<3.5){                                                                                                    // master: cracked ice, every splinter catching the light on its own
      vec2 w=uv*vec2(5.2,7.7)+vec2(3.3,1.7),ip=floor(w),fp=fract(w);float d1=9.,d2=9.;vec2 id=vec2(0.);
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(float(i),float(j)),h=vec2(textureLod(uNoi,(ip+g+.5)/256.,0.).a,textureLod(uNoi,(ip+g+vec2(37.5,91.5))/256.,0.).a),v=g+h*.92-fp;float dd=dot(v,v);if(dd<d1){d2=d1;d1=dd;id=h;}else if(dd<d2)d2=dd;}
      float ed=sqrt(d2)-sqrt(d1),an=id.x*6.283,ca=pow(.5+.5*cos(dot(vec2(cos(an),sin(an)),vec2(R.x,R.y))*15.+id.y*6.283+uT*.35),5.),b=uv.x*.8-uv.y*1.1+pz*.6+id.x*.35+t;
      f=hue(b)*(.10+1.15*ca)+hue(b+.12)*exp(-ed*26.)*.55*(.35+ca)+vec3(ca*ca*.35);}
    else{vec2 q=uv*vec2(1.,1.49)-vec2(0.,-.22);float rd=length(q),b=rd*3.2+pz*1.3-t*2.;f=mix(vec3(1.,.80,.42),vec3(1.,.97,.86),.5+.5*sin(b*9.))*(.08+1.*pow(.5+.5*sin(b*7.),6.));}               // unreal: ripples of white gold
    float sp=smoothstep(.986,1.,texture(uNoi,uv*vec2(2.4,3.6)+floor(vec2(pz*3.,pz*2.)+uv*3.)*.071).a);
    f+=sp*mix(vec3(1.),uC2,.25)*(1.4+uKind*.5);
    float edge=(.45+.75*smoothstep(-46.,-4.,d))*(uNew>.5?0.:1.-.72*smoothstep(1.25,.55,length((uv-vec2(0.,-.20))/vec2(.24,.155)))); // brightest at the rim, and off the player's face
    if(uNew>.5)edge=art*(1.-man*.97)*.62+rim*.9;
   c+=f*uHolo*in_*edge*(.35+.65*smoothstep(1.,.86,nv)+.35*g);
  }
  // the edge catches fire while it charges, and breathes after
  if(uEdge>.003||uAura>.003){
    float an=atan(vQ.y,vQ.x)/6.28318,fl=texture(uNoi,vec2(an*4.,uT*.33+d*.004)).b*texture(uNoi,vec2(an*9.+.4,uT*.71)).b*2.4;
    float edgeOff=smoothstep(uPad*.97,uPad*.30,d),ln=exp(-abs(d)/(1.6+uHot*1.6))*edgeOff,out_=exp(-max(d,0.)/(7.+uAura*30.*fl))*step(0.,d)*edgeOff,inn=exp(min(d,0.)/(8.+uAura*26.*fl))*(1.-step(0.,d));
    vec3 k=uKind>2.5&&uKind<3.5?hue(an*2.-uT*.45):mix(uC,uC2,clamp(fl-.4,0.,1.));
    float e=ln*uEdge*1.5+(out_*.95+inn*.55)*uAura*(.35+fl);c+=mix(k,vec3(1.),clamp(ln*uEdge*.75+uHot*.55*exp(-abs(d)/7.),0.,1.))*e;
  }
  c=1.-exp(-c*1.1);c*=1.-in_*uNight*.7;float m=max(max(c.r,c.g),c.b);o=vec4(c,max(al,m*.62));if(m<.002&&al<.002)discard;
}`;
// The room.
const BG_VS = HEAD + `layout(location=0) in vec2 aUV;void main(){gl_Position=vec4(aUV*2.-1.,0.,1.);}`;
const BG_FS = HEAD + `
uniform sampler2D uNoi;uniform vec2 uRes,uC;uniform vec3 uTint,uTint2;uniform float uT,uAmt,uRay,uPrism,uStar,uDark,uWarp,uWP,uSpin,uFloor;out vec4 o;
vec3 hue(float h){return clamp(abs(fract(h+vec3(0.,.667,.333))*6.-3.)-1.,0.,1.);}
float st(vec2 p,float s){vec2 i=floor(p*s),f=fract(p*s)-.5;vec4 n=texture(uNoi,(i+.5)/256.);float k=smoothstep(.93,1.,n.a);vec2 w=(n.xy-.5)*.7;float d=length(f-w);return k*(exp(-d*d*260.)+.35*exp(-d*16.))*(.55+.45*sin(uT*(1.+n.b*4.)+n.b*40.));}
void main(){
  vec2 p=(gl_FragCoord.xy-.5*uRes)/uRes.y,q=p-uC;float r=length(q),an=atan(q.y,q.x);
  float f=texture(uNoi,p*.55+vec2(uT*.008,-uT*.005)).b*.6+texture(uNoi,p*1.25-vec2(uT*.013,uT*.004)).b*.4;
  vec3 c=mix(vec3(.030,.025,.022),vec3(.0035,.0032,.0045),smoothstep(.0,.68,r))*(.5+f)*(1.-uDark);
  float g=exp(-r*r*7.);vec3 tc=uTint*uTint,tc2=uTint2*uTint2;c+=mix(tc,tc2,smoothstep(.05,.55,r))*uAmt*(g*.60+.050)*(.35+1.3*f);
  // shafts turning slowly behind the card
  if(uRay>.002){float a=an/6.28318+uSpin;float n=texture(uNoi,vec2(a*3.,uSpin*.6+.2)).b*texture(uNoi,vec2(a*8.,.7-uSpin)).b*2.1,s=smoothstep(.36,.98,n)*exp(-r*2.5)*smoothstep(.0,.16,r);c+=mix(mix(tc,vec3(1.),.10),hue(a*2.+uT*.05),uPrism)*s*uRay*1.25;}
  if(uPrism>.002){float b=texture(uNoi,vec2(p.x*.35+uT*.012,p.y*.16)).b+p.y*.7;c+=hue(b*1.6+uT*.03)*uPrism*.17*smoothstep(.25,.75,f)*(1.-g*.5);}
  if(uStar>.002){ // stars that hang there, or rush past when a card is about to be something special
    float k=(st(p+vec2(uT*.003,0.),17.)+st(p*1.3-vec2(uT*.002,.4),29.)*.7)*(1.-uWarp);
    if(uWarp>.004){vec2 s=vec2(an/6.28318*3.,log(r+.02)*.55-uWP*.55);k+=(st(s*vec2(1.,.5),22.)+st(s*vec2(1.,.35)+3.7,31.))*smoothstep(.02,.35,r)*uWarp*.8;}
    c+=vec3(1.,.96,.86)*k*uStar;}
  // a hint of a floor
  float fy=smoothstep(-.18,-.5,p.y);c+=mix(vec3(.03,.024,.02),tc*uAmt,.7)*fy*exp(-p.x*p.x*9.)*.30*uFloor;
  c*=1.-smoothstep(.36,.98,length(p*vec2(.92,.82)))*.75;
  c=1.-exp(-c*1.5);c=pow(c,vec3(.62)); // to screen, a little deeper than true so black stays black
  c+=(texture(uNoi,gl_FragCoord.xy/256.).a-.5)/170.; // grain, so dark gradients don't band
  o=vec4(max(c,0.),1.);
}`;

const ATTR = { 0: 'aUV' };
class Layer {
  constructor(front, only) {
    this.cv = document.createElement('canvas'); this.cv.className = front ? 'pfx-gf' : 'pfx-gb'; this.cv.setAttribute('aria-hidden', 'true');
    const gl = this.gl = this.cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: front, depth: front, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('no webgl2');
    this.front = front; this.lost = false; this.cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    this.pr = {}; const src = only || (front ? { pack: [PACK_VS, PACK_FS], spr: [SPR_VS, SPR_FS], card: [CARD_VS, CARD_FS] } : { bg: [BG_VS, BG_FS], pack: [PACK_VS, PACK_FS], spr: [SPR_VS, SPR_FS] });
    // Compile everything first and check afterwards, so the driver can do it side by side.
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    for (const k in src) { const p = gl.createProgram(), v = sh(gl.VERTEX_SHADER, src[k][0]), f = sh(gl.FRAGMENT_SHADER, src[k][1]); gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p); this.pr[k] = { p, v, f, u: null }; }
    // meshes
    this.grid = {}; const mesh = (nx, ny) => { const a = new Float32Array((nx + 1) * (ny + 1) * 2), ix = new Uint16Array(nx * ny * 6); let i = 0; for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) { a[i++] = x / nx; a[i++] = y / ny; } i = 0; for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const q = y * (nx + 1) + x; ix.set([q, q + nx + 1, q + 1, q + 1, q + nx + 1, q + nx + 2], i); i += 6; }
      const va = gl.createVertexArray(); gl.bindVertexArray(va); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); const e = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); gl.bindVertexArray(null); return { va, n: ix.length }; };
    this.grid.body = mesh(44, 64); this.grid.strip = mesh(110, 7); this.grid.quad = mesh(1, 1);
    // sprite batch
    this.max = 1500; this.sd = new Float32Array(this.max * 4 * 13); this.sn = 0; const ix = new Uint16Array(this.max * 6); for (let i = 0; i < this.max; i++) ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    this.sva = gl.createVertexArray(); gl.bindVertexArray(this.sva); this.sb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.sb); gl.bufferData(gl.ARRAY_BUFFER, this.sd.byteLength, gl.DYNAMIC_DRAW);
    [[0, 3, 0], [1, 2, 3], [2, 4, 5], [3, 4, 9]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 52, o * 4); }); const e = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); gl.bindVertexArray(null);
    this.tx = {}; this.dpr = 1;
  }
  prog(k) {
    const q = this.pr[k], gl = this.gl; if (!q.u) { if (!gl.getProgramParameter(q.p, gl.LINK_STATUS)) throw new Error('GL ' + k + ' ' + gl.getShaderInfoLog(q.v) + gl.getShaderInfoLog(q.f) + gl.getProgramInfoLog(q.p));
      q.u = {}; const n = gl.getProgramParameter(q.p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(q.p, i); q.u[a.name] = [gl.getUniformLocation(q.p, a.name), a.type]; } }
    gl.useProgram(q.p); this.cur = q.u; return this;
  }
  set(o) { const gl = this.gl; for (const k in o) { const u = this.cur[k]; if (!u) continue; const v = o[k], t = u[1]; if (t === gl.FLOAT) gl.uniform1f(u[0], v); else if (t === gl.FLOAT_VEC2) gl.uniform2fv(u[0], v); else if (t === gl.FLOAT_VEC3) gl.uniform3fv(u[0], v); else if (t === gl.FLOAT_VEC4) gl.uniform4fv(u[0], v); else if (t === gl.FLOAT_MAT4) gl.uniformMatrix4fv(u[0], false, v); else if (t === gl.FLOAT_MAT3) gl.uniformMatrix3fv(u[0], false, v); else gl.uniform1i(u[0], v); } return this; }
  tex(name, src, o) {
    const gl = this.gl; o = o || {}; const t = this.tx[name] = this.tx[name] || gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (src.d) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, src.w, src.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src.d); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    const w = o.wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (o.flat) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); else { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 4); }
  }
  bind(u, name, slot) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, this.tx[name]); const q = this.cur[u]; if (q) gl.uniform1i(q[0], slot); return this; }
  size(w, h, dpr) { const W = Math.max(1, Math.round(w * dpr)), Hh = Math.max(1, Math.round(h * dpr)); if (this.cv.width !== W || this.cv.height !== Hh) { this.cv.width = W; this.cv.height = Hh; } this.gl.viewport(0, 0, W, Hh); }
  draw(g) { const gl = this.gl, m = this.grid[g]; gl.bindVertexArray(m.va); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); }
  // --- sprites ---
  // A flat quad facing the camera: center, half width and height, lean, color, strength, shape, two extras, and how much it hides what's behind.
  sp(k, x, y, z, w, h, rot, c, a, q1, q2, q3) {
    if (this.sn >= this.max || a <= .002) return; const cs = Math.cos(rot || 0), sn = Math.sin(rot || 0), d = this.sd; let i = this.sn++ * 52; q3 = q3 == null ? 1 : q3;
    for (let j = 0; j < 4; j++) { const u = j & 1 ? 1 : -1, v = j & 2 ? 1 : -1, px = u * w, py = v * h; d[i++] = x + cs * px - sn * py; d[i++] = y + sn * px + cs * py; d[i++] = z; d[i++] = u; d[i++] = v; d[i++] = c[0]; d[i++] = c[1]; d[i++] = c[2]; d[i++] = a; d[i++] = k; d[i++] = q1 || 0; d[i++] = q2 || 0; d[i++] = q3; }
  }
  // Any four corners (for trails and tumbling flakes): order is (-1,-1) (1,-1) (-1,1) (1,1).
  quad(k, p, c, a, q1, q2, q3, uv) {
    if (this.sn >= this.max || a <= .002) return; const d = this.sd; let i = this.sn++ * 52;
    for (let j = 0; j < 4; j++) { const P = p[j]; d[i++] = P[0]; d[i++] = P[1]; d[i++] = P[2]; d[i++] = uv ? uv[j][0] : j & 1 ? 1 : -1; d[i++] = uv ? uv[j][1] : j & 2 ? 1 : -1; d[i++] = c[0]; d[i++] = c[1]; d[i++] = c[2]; d[i++] = a; d[i++] = k; d[i++] = q1 || 0; d[i++] = q2 || 0; d[i++] = q3 == null ? 1 : q3; }
  }
  flush(U) { if (!this.sn) return; const gl = this.gl; this.prog('spr').set(U); this.bind('uNoi', 'noise', 0); gl.bindVertexArray(this.sva); gl.bindBuffer(gl.ARRAY_BUFFER, this.sb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.sd, 0, this.sn * 52); gl.disable(gl.DEPTH_TEST); gl.drawElements(gl.TRIANGLES, this.sn * 6, gl.UNSIGNED_SHORT, 0); this.sn = 0; }
}
// ---- medals: real little objects. A shape per rarity, cut once into a map of slopes, then lit and turned live. ----
const MED_LIB = `
float hexa(vec2 p,float r){const vec3 k=vec3(-.8660254,.5,.5773503);p=abs(p.yx);p-=2.*min(dot(k.xy,p),0.)*k.xy;p-=vec2(clamp(p.x,-k.z*r,k.z*r),r);return length(p)*sign(p.y);}
float star(vec2 p,float r,float n,float m){float an=3.141593/n,en=3.141593/m;vec2 acs=vec2(cos(an),sin(an)),ecs=vec2(cos(en),sin(en));float bn=mod(atan(p.x,p.y),2.*an)-an;p=length(p)*vec2(cos(bn),abs(sin(bn)));p-=r*acs;p+=ecs*clamp(-dot(p,ecs),0.,r*acs.y/ecs.y);return length(p)*sign(p.x);}
`;
// The map: slope across and down, how shaded a spot is, and how far it is from the edge.
const MMAP_VS = `#version 300 es
precision highp float;layout(location=0) in vec2 aUV;out vec2 vP;void main(){vP=(aUV-.5)*2.3;gl_Position=vec4(aUV*2.-1.,0.,1.);}`;
const MMAP_FS = `#version 300 es
precision highp float;precision highp int;uniform float uK;in vec2 vP;out vec4 o;` + MED_LIB + `
float dome(float x){return sqrt(max(0.,1.-x*x));}
float body(vec2 p){if(uK<.5)return length(p)-1.;if(uK<1.5)return hexa(p,.845)-.075;if(uK<2.5)return star(p,1.055,16.,3.1)-.012;return star(p,1.09,8.,3.05)-.012;}
float leaf(vec2 p,vec2 c,float a){p-=c;float s=sin(a),q=cos(a);p=vec2(q*p.x+s*p.y,-s*p.x+q*p.y);float t=p.x/.092,w=.033*(1.-t*t)*(1.-.35*t);if(abs(t)>1.||w<=0.)return 0.;float v=abs(p.y)/w;return v>1.?0.:(.052*sqrt(1.-v*v)-.016*exp(-v*v*30.))*(1.-t*t*.5);}
float H(vec2 p){
  float r=length(p),d=body(p),h=0.,a=atan(p.y,p.x);
  if(uK<.5){ // round, a thick lip and a fine cord
    h=max(h,.115*dome((r-.915)/.085));h=max(h,.030*dome((r-.792)/.020)*(.72+.28*sin(a*72.)));h=max(h,.040*dome((r-.735)/.022));
  }else if(uK<1.5){ // six sides, stepped, with a stud at every corner
    h=max(h,.120*dome((-d-.075)/.075));h=max(h,.058*smoothstep(.150,.172,-d)*smoothstep(.262,.240,-d));h=max(h,.045*dome((r-.665)/.024));
    for(int i=0;i<6;i++){float t=radians(30.+60.*float(i));vec2 c=vec2(cos(t),sin(t))*.782;h=max(h,.058+.075*dome(length(p-c)/.052)-(length(p-c)<.052?0.:1.));}
  }else if(uK<2.5){ // a sun: sixteen cut rays, a ring, and a laurel
    float an=3.141593/16.,b=abs(mod(atan(p.x,p.y),2.*an)-an)/an;float ry=.185*b*smoothstep(1.14,.74,r)+.012;h=max(h,min(ry,-d*1.5)*step(.76,r));
    h=max(h,.120*dome((r-.806)/.042));h=max(h,.042*dome((r-.614)/.019));
    float L=0.;for(int s=0;s<2;s++)for(int i=0;i<9;i++){float sg=s==0?1.:-1.,t=radians(90.+sg*(11.+float(i)*17.2)),k=float(i-2*(i/2));vec2 c=vec2(cos(t),sin(t))*(.698+(k<.5?.024:-.024));L=max(L,leaf(p,c,t+sg*(1.571-(k<.5?.42:-.42))));}h=max(h,L*step(r,.775));
    vec2 kn=p-vec2(0.,.698);h=max(h,.050*dome(length(kn)/.040));
  }else{ // a cut crystal star with stones in it
    float an=3.141593/8.,bn=mod(atan(p.x,p.y),2.*an)-an,b=abs(bn)/an;float ry=.26*b*smoothstep(1.25,.60,r)+.02;h=max(h,min(ry,-d*1.25)*step(.68,r));
    h=max(h,.130*dome((r-.716)/.056));h=max(h,.045*dome((r-.628)/.018));
    for(int i=0;i<8;i++){float t=radians(22.5+45.*float(i));vec2 c=vec2(cos(t),sin(t))*.716;float q=length(p-c);h=q<.047?.105+.075*dome(q/.047):q<.062?max(h,.118):h;}
  }
  return h;}
void main(){
  vec2 p=vP;float e=2.3/512.*1.1,d=body(p),h=H(p);vec2 g=vec2(H(p+vec2(e,0.))-H(p-vec2(e,0.)),H(p+vec2(0.,e))-H(p-vec2(0.,e)))/(2.*e);
  float m=0.;for(int i=0;i<14;i++){float a=float(i)*2.39996,q=.012+.0052*float(i);m+=max(0.,H(p+vec2(cos(a),sin(a))*q)-h);}
  vec3 n=normalize(vec3(-g,1.));o=vec4(n.xy*.5+.5,clamp(1.-m/14.*17.,.18,1.),clamp(.5-d*2.,0.,1.));
}`;
// Softens the pictures' outlines so they can be raised: red a little, green a lot.
const BLUR_FS = `#version 300 es
precision highp float;uniform sampler2D uSrc;uniform vec2 uStep;uniform float uFirst;in vec2 vP;out vec4 o;
void main(){vec2 u=vP/2.3+.5,c=vec2(0.);float w=0.,w2=0.;for(int i=-8;i<=8;i++){float x=float(i),a=exp(-x*x/13.),b=exp(-x*x/40.);vec4 t=texture(uSrc,u+uStep*x),t2=texture(uSrc,u+uStep*x*3.1);c+=vec2((uFirst>.5?t.a:t.r)*a,(uFirst>.5?t2.a:t2.g)*b);w+=a;w2+=b;}o=vec4(c.x/w,c.y/w2,0.,1.);}`;
const MED_VS = `#version 300 es
precision highp float;layout(location=0) in vec2 aUV;uniform vec2 uH;uniform float uP;uniform vec3 uC;uniform float uRad;out vec3 vW;
void main(){vec2 q=(aUV-.5)*2.*1.34*uRad;vec3 w=vec3(uC.xy+q*(1.+max(uC.z,0.)/uP),uC.z);vW=w;float k=1.-w.z/uP;gl_Position=vec4(w.x/uH.x,-w.y/uH.y,0.,k);}`;
const MED_FS = `#version 300 es
precision highp float;precision highp int;uniform sampler2D uMap,uEmo,uEmB,uBk;uniform mat3 uR;uniform vec3 uC;uniform vec4 uEB;uniform float uRad,uTh,uP,uK,uLock,uT,uSw,uFlash,uGain,uHasBk;in vec3 vW;out vec4 o;` + MED_LIB + `
float SD(vec2 p){return (.5-textureLod(uMap,p/2.3+.5,0.).a)*.5;}
float Lm(vec2 q){vec4 e=texture(uEmo,q,1.1);return dot(e.rgb,vec3(.34,.52,.14))*smoothstep(.2,.8,e.a);}
vec3 hue(float h){return clamp(abs(fract(h+vec3(0.,.667,.333))*6.-3.)-1.,0.,1.);}
float bx(vec3 r,vec3 d,float c,float w,float s){return smoothstep(c-w*(1.+s*2.),c+w*.5,dot(r,d))/(1.+s*1.6);}
// the room it stands in, seen only as reflections: dark and warm, with soft boxes up high and a strip of light that can sweep past
vec3 env(vec3 r,float s){
  float t=dot(r,vec3(-.5045,-.6791,.5336));float g=.05+.58*smoothstep(-.55,.95,t);g*=1.-.42*(1.-s*.6)*exp(-pow((r.y-.20)/.13,2.))*clamp(1.25-r.z,0.,1.);vec3 c=g*vec3(1.,.95,.90);
  c+=bx(r,vec3(-.3129,-.8970,.3129),.84,.12,s)*1.75*vec3(1.,.97,.90);c+=bx(r,vec3(-.8757,-.4277,.2240),.955,.035,s)*1.5*vec3(1.,.95,.84);
  c+=bx(r,vec3(.8940,.1040,.4366),.90,.08,s)*.95*vec3(1.,.86,.66);c+=bx(r,vec3(-.9093,.3637,.2021),.92,.07,s)*.55*vec3(1.,.78,.55);c+=bx(r,vec3(.0501,-.9918,.1202),.86,.12,s)*.9*vec3(.96,.98,1.);c+=bx(r,vec3(.3109,.9326,.1833),.88,.10,s)*.40*vec3(1.,.62,.30);
  vec3 k=normalize(vec3(sin(uSw),-.16,cos(uSw)));c+=smoothstep(.055,.0,abs(dot(r,normalize(cross(k,vec3(.22,.97,0.)))))) *step(0.,dot(r,k))*1.5*vec3(1.,.98,.94)*(1.-s*.5);
  return c;}
void main(){
  vec3 cam=vec3(0.,0.,uP),ro=(cam-uC)/uRad,rd=normalize(vW-cam);ro=ro*uR;rd=rd*uR; // the same as turning by the inverse
  float px=1.25/uRad*(1.-uC.z/uP)/max(uGain,.2),s=rd.z<0.?1.:-1.,ta=(s*uTh-ro.z)/rd.z,tb=(-s*uTh-ro.z)/rd.z;
  float A=dot(rd.xy,rd.xy),Bq=dot(ro.xy,rd.xy),Cq=dot(ro.xy,ro.xy)-1.25,D=Bq*Bq-A*Cq;if(D<0.)discard;float q=sqrt(D);if(A>1e-6){ta=max(ta,(-Bq-q)/A);tb=min(tb,(-Bq+q)/A);}if(tb<ta)discard;
  vec3 p=ro+rd*ta;float d=SD(p.xy),cov;bool face=d<0.&&abs(p.z)>uTh*.999;vec3 n;float side=0.;
  if(face)cov=1.;
  else{float t=ta,pt=ta,mn=d,tm=ta;bool hit=d<0.;const int N=26;float dt=(tb-ta)/float(N);if(!hit)for(int i=1;i<=N;i++){t=ta+dt*float(i);float e=SD((ro+rd*t).xy);if(e<mn){mn=e;tm=t;}if(e<0.){hit=true;break;}pt=t;}
    if(hit){float a=pt,b=t;for(int i=0;i<6;i++){float m=(a+b)*.5;if(SD((ro+rd*m).xy)<0.)b=m;else a=m;}t=b;cov=1.;}else{t=tm;cov=1.-smoothstep(0.,px,mn);}
    if(cov<.01)discard;p=ro+rd*t;side=1.;}
  if(side>.5){const float e=.010;vec2 g=vec2(SD(p.xy+vec2(e,0.))-SD(p.xy-vec2(e,0.)),SD(p.xy+vec2(0.,e))-SD(p.xy-vec2(0.,e)));g=normalize(g+1e-5);float z=p.z/uTh,an=atan(p.y,p.x);
    if(uK<.5){float w=cos(an*96.)*.42*smoothstep(1.,.8,abs(z));g=vec2(g.x-g.y*w,g.y+g.x*w);}n=normalize(vec3(g,sign(z)*smoothstep(.45,1.,abs(z))*.55+(uK>.5?.30*sin(z*3.1416):0.)));}
  else{vec2 u=vec2(p.x*s,p.y);vec4 m=texture(uMap,u/2.3+.5);n=vec3((m.xy*2.-1.),0.);n.xy*=mix(.35,1.,smoothstep(0.,px*3.,-d));n.z=sqrt(max(0.,1.-dot(n.xy,n.xy)));}
  // ---- what it's made of ----
  vec2 u=vec2(p.x*s,p.y);float r=length(u),an=atan(u.y,u.x),ao=1.,rd_=uK<.5?.708:uK<1.5?.638:uK<2.5?.592:.608;vec3 F,alb=vec3(0.);float en=0.,rough=.38,wire=0.,emo=0.,cry=0.;vec3 cc=vec3(0.);
  vec3 Mt=uK<.5?vec3(.095,.62,.315):uK<1.5?vec3(.45,.20,1.):uK<2.5?vec3(1.,.60,.125):vec3(.93,.90,.86),Dk=uK<.5?vec3(.004,.070,.036):uK<1.5?vec3(.036,.008,.140):uK<2.5?vec3(.170,.010,.008):vec3(.010,.012,.040);F=Mt;
  if(side<.5){ao=texture(uMap,u/2.3+.5).b;
    if(uK>2.5&&r>.778){float fc=floor((atan(u.x,u.y)+3.141593)/3.141593*8.);vec3 hc=hue(fc*.137+dot(n.xy,vec2(.55,.8))*.6+uT*.02+rd.x*1.1);F=mix(vec3(1.),hc,.42);cry=smoothstep(.778,.786,r);cc=hc;}
    float dish=smoothstep(rd_,rd_-.012,r);
    if(s>0.){
      if(dish>0.){ // engine-turned pattern under clear enamel, a shallow bowl
        vec2 dr=u/max(r,.001),dt=vec2(-dr.y,dr.x);n.xy=mix(n.xy,-u*.22,dish);
        // a sunray dial under clear enamel: two bright blades that swing round as it turns
        float la=an+2.21+uR[0].z*2.4-uR[1].z*1.6,bl_=pow(abs(cos(la)),7.),ry_=.5+.5*sin(an*120.+sin(an*7.)*3.),rg_=smoothstep(.0,.10,r);vec3 dial=Dk*(.62+3.6*bl_*(.62+.38*ry_)*rg_+.35*ry_*rg_);
        vec2 euv=u/(rd_*1.0)*.5+.5;float inn=step(max(abs(euv.x-.5),abs(euv.y-.5)),.499);vec2 q0=uEB.xy+euv*uEB.zw,ts=uEB.zw;
        vec4 E=texture(uEmo,q0)*inn;vec2 B=texture(uEmB,q0).rg*inn;const float k=.006;vec2 g1=vec2(texture(uEmB,q0+vec2(k,0.)*ts).r-texture(uEmB,q0-vec2(k,0.)*ts).r,texture(uEmB,q0+vec2(0.,k)*ts).r-texture(uEmB,q0-vec2(0.,k)*ts).r)*inn;
        emo=smoothstep(.42,.58,B.r);wire=smoothstep(.030,.085,B.r)*(1.-emo);float lift=max(emo,wire);
        n.xy=mix(n.xy,-g1*mix(3.6,3.0,emo),lift);ao*=mix(1.-.62*smoothstep(.02,.42,B.g),1.,lift)*mix(1.,.72+.28*smoothstep(.5,.75,B.r),emo);
        alb=mix(dial,pow(E.rgb/max(E.a,.05),vec3(2.2)),emo);en=dish*(1.-wire);rough=mix(.45,.10,en);if(uLock>.5&&emo>.01){const float k2=.011;float l0=Lm(q0);n.xy-=vec2(Lm(q0+vec2(k2,0.)*ts)-Lm(q0-vec2(k2,0.)*ts),Lm(q0+vec2(0.,k2)*ts)-Lm(q0-vec2(0.,k2)*ts))*1.5*emo;ao*=mix(1.,.50+.62*l0,emo);}if(wire>0.)F=mix(F,uK<2.5?mix(Mt,vec3(1.,.86,.55),.45):vec3(1.,.88,.62),wire);
        }
      if(uK>2.5){float g=mod(atan(u.y,u.x),.785398)-.392699;float gm=length(vec2(r*cos(g)-.716,r*sin(g)));float st=smoothstep(.048,.043,gm);if(st>0.){float id=floor(mod(an+6.2832,6.2832)/.785398);alb=mix(alb,mix(vec3(.02,.20,.9),vec3(.75,.02,.25),mod(id,2.))*(.6+.9*max(0.,n.y*.7+.3)),st);en=max(en,st);rough=mix(rough,.02,st);}
        F=mix(F,vec3(1.,.80,.42),smoothstep(.780,.768,r)*step(rd_,r));}
    }else{ // the back: plain metal with words cut into it
      float bk=smoothstep(rd_+.10,rd_+.09,r);vec2 tv=u/(rd_+.12)*.5+.5;n.xy=mix(n.xy,-u*.10,bk);
      if(uHasBk>.5&&r<rd_+.11){const float k=.0035;float c0=texture(uBk,tv).r,cx=texture(uBk,tv+vec2(k,0.)).r-texture(uBk,tv-vec2(k,0.)).r,cy=texture(uBk,tv+vec2(0.,k)).r-texture(uBk,tv-vec2(0.,k)).r;n.xy+=vec2(cx,cy)*1.25;ao*=1.-.80*c0;}
      rough=.55;F*=.92;}
    n.z=sqrt(max(.02,1.-min(.98,dot(n.xy,n.xy))));n=normalize(n);n=vec3(n.x*s,n.y,n.z*s);}
  if(uLock>0.){float g=dot(F,vec3(.3,.5,.2));F=mix(F,vec3(.30,.32,.36)*(.6+.4*g),uLock);alb=mix(alb,mix(vec3(.010,.011,.014),vec3(.085,.090,.100),emo),uLock);en=mix(en,en*(1.-emo),uLock);rough=mix(rough,.75,uLock);if(emo>.5)F=mix(F,vec3(.34,.36,.41),uLock);}
  // ---- light ----
  vec3 V=-(uR*rd),N=normalize(uR*n),R=reflect(-V,N);float nv=clamp(dot(N,V),0.,1.),fr=pow(1.-nv,5.)*(side>.5?.25:.75)*cov;vec3 e1=env(R,rough),dl=vec3(.20+.80*max(0.,dot(N,vec3(-.5045,-.6791,.5336))));dl=mix(dl,dl*.72+.30,en);dl*=vec3(1.,.96,.90);
  float luster=1.;if(side<.5&&en<.5){float cw=pow(abs(cos(an-2.21-uR[0].z*1.6)),5.);luster=1.+(cw*.5-.12)*smoothstep(.3,.0,length(n.xy));}
  vec3 mt=e1*(F+(1.-F)*fr)*1.12*luster+dl*pow(F,vec3(1.15))*.17;mt*=mix(pow(F,vec3(.34)),vec3(1.),smoothstep(.22,1.5,e1.y));mt*=mix(vec3(1.),vec3(1.,.93,.82),(1.-ao)*.8)*ao;
  vec3 ec=alb*dl*1.18*mix(.55,1.,ao)+env(R,.05)*(.045+.5*fr)*mix(1.,.35,uLock);
  if(cry>0.){vec3 R2=reflect(-V,normalize(N+.42*vec3(sin(u.x*31.+u.y*17.),cos(u.y*29.-u.x*13.),0.)));vec3 in2=env(R2,.12);float fa=.5+.5*sin(u.x*43.+sin(u.y*37.)*2.+R.x*9.);mt=mix(mt,(mix(vec3(1.),cc,.80)*(.20+.62*dl.x)+in2*mix(vec3(1.),cc,.45)*.55+e1*.60+pow(fa,14.)*.5*mix(vec3(1.),cc,.4))*mix(.62,1.,ao),cry*(1.-uLock));}
  vec3 c=mix(mt,ec,en);if(uLock>0.)c*=mix(1.,.80,uLock);
  if(side<.5)c*=mix(.50,1.,smoothstep(0.,px*2.6,-d));else c*=mix(1.,.62,smoothstep(.90,1.,abs(p.z)/uTh));
  c+=uFlash*(vec3(.9,.86,.74)*(.35+.9*fr)+F*.6);float ov=max(0.,dot(max(c-1.,0.),vec3(1.)));c=c+ov*.35;c=c*(1.+c*.10)/(1.+c*.22);c=pow(clamp(c,0.,1.),vec3(1./2.2));o=vec4(c*cov,cov);
}`;

// One frame from a strip of pictures (the turning coin), anywhere on the screen.
const COIN_VS = `#version 300 es
layout(location=0) in vec2 a;uniform vec2 uH;uniform vec4 uB;uniform vec3 uF;uniform vec2 uRo;out vec2 u;
void main(){vec2 q=(a*2.-1.)*uB.zw;q=vec2(uRo.x*q.x-uRo.y*q.y,uRo.y*q.x+uRo.x*q.y)+uB.xy;u=vec2((uF.x+a.x)*uF.y,a.y);gl_Position=vec4(q.x/uH.x,-q.y/uH.y,0.,1.);}`;
const COIN_FS = `#version 300 es
precision highp float;in vec2 u;uniform sampler2D uT;uniform vec3 uF;uniform float uLi;out vec4 o;void main(){vec4 c=texture(uT,u);c.rgb+=c.a*uLi*vec3(1.,.86,.5);o=c*uF.z;}`;
const MK = { c: 0, r: 1, l: 2, m: 3 }, MTH = [.085, .10, .095, .11], MCELL = 192;
// A layer that can draw medals: the four shapes are cut once, and each picture is kept as it's needed.
class MedalLayer extends Layer {
  constructor(scene) { super(false, scene ? { med: [MED_VS, MED_FS], mmap: [MMAP_VS, MMAP_FS], mblur: [MMAP_VS, BLUR_FS], spr: [SPR_VS, SPR_FS], coin: [COIN_VS, COIN_FS] } : { med: [MED_VS, MED_FS], mmap: [MMAP_VS, MMAP_FS], mblur: [MMAP_VS, BLUR_FS] }); this.em = {}; this.ready = false; this.cv.className = 'pfx-gf'; }
  target(z) { const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, z, z, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f }; }
  cut() { if (this.ready) return this; const gl = this.gl; gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); this.prog('mmap'); for (let k = 0; k < 4; k++) { const q = this.target(512); gl.viewport(0, 0, 512, 512); this.set({ uK: k }); this.draw('quad'); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, q.t); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.deleteFramebuffer(q.f); this.tx['map' + k] = q.t; } this.prog('med'); this.ready = true; return this; }
  // One picture, sized to sit well in the dial whatever its shape, and its softened outline.
  pic(ch) {
    if (this.em[ch]) return this.em[ch]; const gl = this.gl, z = MCELL; this.tex('e:' + ch, emojiPlate(ch, z)); const A = this.target(z), B = this.target(z); gl.disable(gl.BLEND); gl.viewport(0, 0, z, z); this.prog('mblur'); gl.bindFramebuffer(gl.FRAMEBUFFER, A.f); this.set({ uFirst: 1, uStep: [1 / z, 0] }).bind('uSrc', 'e:' + ch, 0); this.draw('quad'); this.tx._a = A.t; gl.bindFramebuffer(gl.FRAMEBUFFER, B.f); this.set({ uFirst: 0, uStep: [0, 1 / z] }).bind('uSrc', '_a', 0); this.draw('quad'); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(A.f); gl.deleteFramebuffer(B.f); gl.deleteTexture(A.t); this.tx['b:' + ch] = B.t; return this.em[ch] = 1;
  }
  strip(im) { const gl = this.gl, t = this.tx.coin = this.tx.coin || gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); this.nf = Math.max(1, Math.round((im.naturalWidth || im.width) / (im.naturalHeight || im.height))); }
  coins(L, H) { if (!this.tx.coin || !L.length) return; this.prog('coin').set({ uH: H }).bind('uT', 'coin', 0); for (const c of L) { this.set({ uB: [c.x, c.y, c.s, c.s], uF: [((c.f | 0) % this.nf + this.nf) % this.nf, 1 / this.nf, c.a == null ? 1 : c.a], uRo: [Math.cos(c.r || 0), Math.sin(c.r || 0)], uLi: c.li || 0 }); this.draw('quad'); } }
  // m: {t, e, x, y, z, R, rx, ry, rz, lock, sw, fl, bk}; H: half the view, in pixels
  medal(m, H, P, dpr, time) { const q = M(0, 0, 0, m.rx || 0, m.ry || 0, m.rz || 0), k = MK[m.t]; this.prog('med').set({ uH: H, uP: P, uC: [m.x || 0, m.y || 0, m.z || 0], uRad: m.R, uTh: MTH[k], uK: k, uR: [q[0], q[1], q[2], q[4], q[5], q[6], q[8], q[9], q[10]], uLock: m.lock || 0, uT: time || 0, uSw: m.sw == null ? 2.6 : m.sw, uFlash: m.fl || 0, uGain: dpr, uEB: [0, 0, 1, 1], uHasBk: m.bk ? 1 : 0 }).bind('uMap', 'map' + k, 0).bind('uEmo', 'e:' + m.e, 1).bind('uEmB', 'b:' + m.e, 2).bind('uBk', m.bk || 'b:' + m.e, 3); this.draw('quad'); }
}
let scratch = null;
function emojiPlate(ch, z) {
  const s = scratch = scratch || document.createElement('canvas'), F = (px) => px + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; s.width = s.height = 240; let g = s.getContext('2d', { willReadFrequently: true }); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = F(130); g.fillText(ch, 120, 120);
  const D = g.getImageData(0, 0, 240, 240).data; let x0 = 240, x1 = 0, y0 = 240, y1 = 0; for (let y = 0; y < 240; y++) for (let x = 0; x < 240; x++) if (D[(y * 240 + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } if (x1 <= x0) { x0 = y0 = 60; x1 = y1 = 180; }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, k = Math.min(z * .86 / Math.max(w, h), z * 1.02 / Math.hypot(w, h)), c = document.createElement('canvas'); c.width = c.height = z; g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = F(130 * k); g.fillText(ch, z / 2 + (120 - (x0 + x1 + 1) / 2) * k, z / 2 + (120 - (y0 + y1 + 1) / 2) * k); return c;
}
// Words for the back, cut into the metal: [[text, how big], ...], each line shrunk to fit the round.
function backPlate(lines) {
  const z = 512, c = document.createElement('canvas'); c.width = c.height = z; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, z, z); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const H = lines.reduce((a, l) => a + l[1] * 1.12, 0); let y = z / 2 - H / 2;
  lines.forEach(([t, s]) => { y += s * .86; const half = Math.max(Math.abs(y - s * .75 - z / 2), Math.abs(y - z / 2)), room = 2 * Math.sqrt(Math.max(2500, 236 * 236 - half * half)) - 26; g.font = 'italic 900 ' + s + 'px MLFX,"Barlow Condensed",sans-serif'; const w = g.measureText(t).width; if (w > room) g.font = 'italic 900 ' + s * room / w + 'px MLFX,"Barlow Condensed",sans-serif'; g.fillText(t, z / 2 - s * .03, y); y += s * .26; }); return c;
}
// ---- the stage: camera, particles, cards, and the whole opening from the shelf to the last card ----
const TIER = {
  g: { k: 0, n: 'General', a: hex('#8fa9c2'), b: hex('#eef6ff'), v: .5 },
  c: { k: 0, n: 'Common', a: hex('#2fe08a'), b: hex('#d6ffe9'), v: .5 },
  r: { k: 1, n: 'Rare', a: hex('#9a4dff'), b: hex('#e6ccff'), v: .7 },
  l: { k: 2, n: 'Legendary', a: hex('#ff6206'), b: hex('#ffc258'), v: 1 },
  m: { k: 3, n: 'Master', a: hex('#ff3fd0'), b: hex('#58e6ff'), v: 1 },
  u: { k: 4, n: 'Unreal', a: hex('#ffcf70'), b: hex('#fffdf2'), v: 1 },
};
const RANK = 'crlmu', TC = { a: mix3(TIER.c.a, [1, .85, .65], .45) }; // commons light the room only a little
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const mm = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const PER = 1200, PW = 292, PH = 448, TV = .118; // eye distance, the pack's size, and how far down it tears

// Things worth keeping between packs: decoded pictures and sounds, and the two canvases with everything compiled.
const KIT = { base: '', img: {}, snd: {}, lay: null, noise: null };
const loadImg = (name) => KIT.img[name] = KIT.img[name] || new Promise((ok, no) => { const i = new Image(); i.onload = () => (i.decode ? i.decode().catch(() => {}) : Promise.resolve()).then(() => ok(i)); i.onerror = () => { delete KIT.img[name]; no(new Error('art ' + name)); }; i.src = KIT.base + name + '?v=' + VER; });
const KINDS = { reg: 'reg', po: 'po', day: 'day', free: 'free', gd: 'gd', gdx: 'gd', god: 'god', wel: 'wel', gift: 'gift' };

function layers() {
  if (KIT.lay && !KIT.lay.b.lost && !KIT.lay.f.lost) return KIT.lay;
  const b = new Layer(false), f = new Layer(true); KIT.noise = KIT.noise || noiseTex(); b.tex('noise', KIT.noise, { wrap: 1 }); f.tex('noise', KIT.noise, { wrap: 1 });
  return KIT.lay = { b, f, kind: '' };
}
// One picture holds three grey maps side by side: height, metal, rainbow. Turn them into what the foil shader reads.
function mapsToTex(im) {
  const w = im.naturalWidth / 3 | 0, h = im.naturalHeight, c = mkCanvas(im.naturalWidth, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const D = g.getImageData(0, 0, w * 3, h).data, W3 = w * 3, o = new Uint8Array(w * h * 4);
  for (let y = 0, i = 0; y < h; y++) { const r = y * W3, up = (y ? y - 1 : 0) * W3, dn = (y < h - 1 ? y + 1 : y) * W3; for (let x = 0; x < w; x++, i += 4) { const nx = (D[(r + (x ? x - 1 : 0)) * 4] - D[(r + (x < w - 1 ? x + 1 : x)) * 4]) * .75, ny = (D[(up + x) * 4] - D[(dn + x) * 4]) * .75; o[i] = clamp(nx + 128, 0, 255); o[i + 1] = clamp(ny + 128, 0, 255); o[i + 2] = D[(r + w + x) * 4]; o[i + 3] = D[(r + 2 * w + x) * 4]; } }
  return { d: o, w, h };
}
async function dress(kind, season) { // put a wrapper on the pouch
  const k = KINDS[kind] || 'reg', [art, map] = await Promise.all([loadImg(k + '.webp'), loadImg(k + '-map.webp')]), L = layers(), key = k + '|' + (season || ''); if (L.kind === key) return L;
  const c = mkCanvas(art.naturalWidth, art.naturalHeight), g = c.getContext('2d'); g.drawImage(art, 0, 0);
  if (season) { const s = c.width / AW; g.font = '700 ' + 27 * s + "px 'Barlow Condensed',sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(255,255,255,.86)'; g.fillText(String(season).split('').join('\u200a'), (AW - 150) * s, 1040 * s); }
  const N = mapsToTex(map); for (const l of [L.b, L.f]) { l.tex('art', c); l.tex('nrm', N); } L.kind = key; return L;
}

function openPack(o) {
  const root = el('div', 'mlopen pfx'); root.id = 'mlopen'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Opening a pack');
  const box = el('div', 'pfx-cards'), ui = el('div', 'pfx-ui'); let L = layers(), B = L.b, F = L.f, tries = 0, fixing = false;
  const revive = async () => { if (fixing || tries > 2) return; fixing = true; tries++; try { const n = await dress(o.kind, o.season); if (!dead) { B.cv.replaceWith(n.b.cv); F.cv.replaceWith(n.f.cv); L = n; B = n.b; F = n.f; } } catch (e) {} fixing = false; };
  root.append(B.cv, box, F.cv, ui);
  const hint = el('div', 'pfx-hint', '<i></i><span>Swipe to open</span>'), next = el('div', 'pfx-next', 'Tap for the next card'), ban = el('div', 'pfx-ban'), skipB = el('button', 'pfx-skip', 'Skip'), sum = el('div', 'pfx-sum'), live = el('div', 'pfx-live'); live.setAttribute('aria-live', 'polite'); box.setAttribute('aria-hidden', 'true');
  ui.append(hint, next, ban, skipB, sum, live); skipB.type = 'button';

  // ---------------------------------------------------------------- clock, tweens
  let T = 0, real = 0, rate = 1, rateTo = 1, rateK = 14, frz = 0, dead = false, raf = 0, last = 0, tws = [], run = 0;
  const tw = (dur, fn, ez, delay) => new Promise((res) => tws.push({ t: T + (delay || 0), d: Math.max(dur, 1e-4), fn, ez: ez || E.lin, res }));
  const wait = (s) => tw(s, null);
  const slow = (r, k) => { rateTo = r; rateK = k || 14; }, freeze = (s) => { frz = Math.max(frz, s); };

  // ---------------------------------------------------------------- the frame everything is measured in
  let W = 390, H = 844, sT = 0, sB = 0, cw = 288, U = 1, cy = -30, ps = 1, py = -20;
  const measure = () => {
    const r = root.getBoundingClientRect(); W = r.width || innerWidth; H = r.height || innerHeight; const cs = getComputedStyle(ui); sT = parseFloat(cs.paddingTop) || 0; sB = parseFloat(cs.paddingBottom) || 0;
    cw = Math.round(Math.min(W * .745, (H - sT - sB) * .585 / 1.49, 330)); U = cw / 288; cy = Math.round(-H * .035 + (sT - sB) / 2); ps = Math.min(W * .74 / PW, H * .56 / PH, 1.25); py = -H * .025; const mw = Math.min(58 * U, (W - 40) / 5 - 8); ui.style.setProperty('--hy', Math.round(py + PH * ps / 2 + 42) + 'px'); ui.style.setProperty('--ny', Math.round((cy + cw * 1.49 * .525 + H / 2 - sB - 18 - mw * 1.49) / 2 - 10) + 'px');
  };

  // ---------------------------------------------------------------- sound and touch
  const A = o.audio || {}, buzz = (ms) => { try { o.buzz && o.buzz(ms); } catch (e) {} };
  const snd = (n, q) => { q = q || {}; try { if (A.off && A.off()) return null; const c = A.ctx && A.ctx(), b = KIT.snd[n]; if (!c || !b || !b.buf) return null; const s = c.createBufferSource(), g = c.createGain(); s.buffer = b.buf; s.playbackRate.value = q.r || 1; g.gain.value = (q.v == null ? 1 : q.v) * .9; s.connect(g); let out = g; if (q.p && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(q.p, -1, 1); g.connect(p); out = p; } out.connect(busOf(c)); const at = c.currentTime + (q.d || 0), V = (q.v == null ? 1 : q.v) * .9; if (q.g) { g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(V, at + .012); g.gain.setValueAtTime(V, at + q.g - .035); g.gain.linearRampToValueAtTime(0, at + q.g); s.start(at, q.o || 0, q.g + .02); } else s.start(at, b.lead + (q.o || 0)); A.used && A.used(b.buf.duration + (q.d || 0)); return { stop(t) { try { const k = c.currentTime; g.gain.cancelScheduledValues(k); g.gain.setValueAtTime(g.gain.value, k); g.gain.linearRampToValueAtTime(0, k + (t || .12)); s.stop(k + (t || .12) + .02); } catch (e) {} } }; } catch (e) { return null; } };
  const busOf = (c) => { if (KIT.bus && KIT.bus.context === c) return KIT.bus; const g = c.createGain(); try { const k = c.createDynamicsCompressor(); k.threshold.value = -5; k.knee.value = 5; k.ratio.value = 14; k.attack.value = .002; k.release.value = .14; g.connect(k); k.connect(c.destination); } catch (e) { g.connect(c.destination); } return KIT.bus = g; };
  let riser = null, tearV = null;
  // The rip is one long sound faded up and down by how fast it's going, never cut into pieces.
  const voice = (n) => { try { if (A.off && A.off()) return null; const c = A.ctx && A.ctx(), b = KIT.snd[n]; if (!c || !b || !b.buf || !c.createBiquadFilter) return null; const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b.buf; s.loop = true; s.loopStart = .12; s.loopEnd = b.buf.duration - .15; f.type = 'lowpass'; f.frequency.value = 1500; g.gain.value = 0; s.connect(f); f.connect(g); g.connect(busOf(c)); s.start(0, .15 + rnd()); let v0 = 0; return { set(v, fq, r) { const t = c.currentTime; A.used && A.used(.6); g.gain.setTargetAtTime(v, t, v > v0 ? .018 : .055); f.frequency.setTargetAtTime(fq, t, .035); s.playbackRate.setTargetAtTime(r, t, .06); v0 = v; }, stop(k) { try { const t = c.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, k || .03); s.stop(t + (k || .03) * 6); } catch (e) {} } }; } catch (e) { return null; } };

  // ---------------------------------------------------------------- camera and room
  const cam = { x: 0, y: 0, r: 0, z: new Spring(1, 1.8, .8), tr: 0, M: null, v: [0, 0, 0, 1] };
  const shake = (a) => { cam.tr = Math.min(1, cam.tr + a); };
  const amb = { t: [1, .7, .3], t2: [.6, .25, .08], to: [1, .7, .3], to2: [.6, .25, .08], amt: new Spring(.2, 1.4, 1), ray: new Spring(0, 1.6, 1), prism: new Spring(0, 1.6, 1), star: new Spring(0, 1.2, 1), dark: new Spring(0, 1.8, 1), spin: 0, sv: .012, warp: 0, warpTo: 0 };
  const room = (t, amt, ray, prism, star, dark) => { if (t) { amb.to = t.a; amb.to2 = mix3(t.a, [0, 0, 0], .45); } if (amt != null) amb.amt.go(amt); if (ray != null) amb.ray.go(ray); amb.prism.go(prism || 0); amb.star.go(star || 0); amb.dark.go(dark || 0); };

  // ---------------------------------------------------------------- particles and one-off lights
  const ps_ = [], lights = [];
  const emit = (q) => { if (ps_.length < 900) ps_.push(Object.assign({ f: 1, k: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, dr: 1, life: 1, t: 0, s: 4, r: 0, vr: 0, c: [1, 1, 1], a: 1, fi: .08, fo: .5, q1: 0, q2: 0, q3: .25, tu: 0, tv: 0, w: 0 }, q)); };
  const light = (f, dur, fn) => lights.push({ f, t: 0, d: dur, fn });
  const sparks = (x, y, z, n, col, sp, q) => { q = q || {}; for (let i = 0; i < n; i++) { const a = q.dir == null ? rnd() * TAU : q.dir + (rnd() - .5) * (q.fan || 1), v = sp * U * Math.pow(rnd(), .55) * rr(.55, 1.15); emit({ f: q.f == null ? 1 : q.f, k: 1, x, y, z: z + rr(-20, 60), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rr(-.2, .5) * v * .5, dr: q.dr || 3.2, ay: q.g == null ? 420 : q.g, life: rr(.35, .95) * (q.l || 1), s: rr(.8, 2.1) * U * (q.s || 1), c: rnd() < .3 ? mix3(col, [1, 1, 1], .7) : col, a: rr(.7, 1), fi: .02, fo: .6 }); } };
  const flakes = (x, y, z, n, cols, sp, q) => { q = q || {}; for (let i = 0; i < n; i++) { const a = q.dir == null ? rnd() * TAU : q.dir + (rnd() - .5) * (q.fan || 1), v = sp * U * rr(.25, 1.1); emit({ f: q.f == null ? 1 : q.f, k: 2, x: x + rr(-1, 1) * (q.w || 0), y, z: z + rr(0, 40), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rr(-.3, 1) * v * .6, dr: 1.7, ay: q.g == null ? 640 : q.g, life: rr(.9, 2.1), s: rr(1.1, 3.5) * U, w: pickOf([.35, .6, 1, 1.7, 2.6]), c: pickOf(cols), r: rnd() * TAU, vr: rr(-9, 9), tu: rnd() * TAU, tv: rr(5, 17), fi: .02, fo: .25, q3: 1 }); } };
  const embers = (n, x, y, w, h, col, col2, q) => { q = q || {}; for (let i = 0; i < n; i++) emit({ f: q.f == null ? (rnd() < .5 ? 1 : 0) : q.f, k: 12, x: x + rr(-w, w), y: y + rr(-h, h), z: rr(-80, 160), vx: rr(-24, 24), vy: rr(-120, -30), dr: .5, ay: -22, w: rr(10, 46), tu: rnd() * TAU, tv: rr(1.4, 3.6), life: rr(1.1, 2.6), s: rr(1.6, 4.6) * U, c: rnd() < .4 ? col2 : col, a: rr(.55, 1), fi: .15, fo: .6 }); };
  const ring = (x, y, z, r0, r1, col, dur, a, q) => light(q && q.f != null ? q.f : 1, dur, (l, u) => { const e = E.out4(u), r = lerp(r0, r1, e) * U; l.sp(3, x, y, z, r, r * (q && q.sq || 1), (q && q.rot) || 0, col, a * Math.pow(1 - u, 1.6), lerp(.075, .02, e), (q && q.nz) == null ? .8 : q.nz, .3); });
  const flash = (x, y, z, r, col, dur, a, f) => light(f == null ? 1 : f, dur, (l, u) => { const k = Math.pow(1 - u, 2.2); l.sp(0, x, y, z, r * U * (1 + u * .5), r * U * (1 + u * .5), 0, col, a * k, 1, 0, .35); });
  const glint = (x, y, z, s, col, dur, f) => light(f == null ? 1 : f, dur || .5, (l, u) => { const k = Math.sin(PI * Math.pow(u, .6)); l.sp(4, x, y, z, s * U * k * 2.2, s * U * k * 2.2, u * .6, col, k, 0, 0, .2); });
  const flare = (x, y, z, w, col, dur, a) => light(1, dur, (l, u) => { const k = u < .12 ? u / .12 : Math.pow(1 - (u - .12) / .88, 2); l.sp(13, x, y, z, w * U * (.6 + .6 * E.out3(u)), 46 * U, 0, col, a * k, 0, 0, .2); });

  // ---------------------------------------------------------------- the pack
  const pk = { on: false, x: new Spring(0, 1.7, .78), y: new Spring(0, 1.7, .74), z: new Spring(0, 1.6, .7), rx: new Spring(0, 1.8, .62), ry: new Spring(0, 1.7, .6), rz: new Spring(0, 1.7, .6), s: new Spring(1, 1.8, .74), tear: 0, to: 0, tv: 0, dir: 1, curl: 22, open: new Spring(0, 2.4, .5), glow: new Spring(0, 2.2, 1), dent: new Spring(0, 5, .42), sweep: -9, fade: 1, lit: 1, gc: [1, .82, .5], split: false, strip: null, M: null, sway: 1, trem: 0, D: 33 };
  const packU = (side, part, m, fade) => ({ uM: m, uS: [PW, PH], uD: pk.D, uTear: pk.tear, uDir: pk.dir, uOpen: pk.open.x, uPart: part, uSide: side, uCurl: pk.curl, uDent: pk.dent.x, uGlow: pk.glow.x, uSweep: pk.sweep, uFade: fade, uHolo: 1, uLit: pk.lit, uGC: pk.gc, uRim: mix3([0, 0, 0], pk.gc, .10 + pk.glow.x * .12) });
  const drawPack = (l, side, part, m, fade) => { l.prog('pack').set(SH).set(packU(side, part, m, fade)).bind('uArt', 'art', 0).bind('uNrm', 'nrm', 1).bind('uNoi', 'noise', 2); l.draw(part > 1.5 ? 'strip' : 'body'); };
  const onPack = (u, v, z) => mulPt(pk.M, (u - .5) * PW, (v - .5) * PH, z == null ? 10 : z);

  // ---------------------------------------------------------------- the cards
  let cards = [], cur = -1, best = 'c', slots = [], phase = 'in', seq = 0;
  const face = (cls) => { const e = el('div', 'pfx-face ' + cls); box.append(e); return e; };
  function build(list) {
    box.innerHTML = ''; slots = []; const n = list.length, mw = Math.min(58 * U, (W - 40) / n - 8), pitch = mw + 9;
    list.forEach((q, i) => { const s = el('div', 'pfx-slot'); s.style.cssText = 'width:' + mw + 'px;height:' + mw * 1.49 + 'px;margin:' + -mw * .745 + 'px 0 0 ' + -mw / 2 + 'px'; box.append(s); const x = (i - (n - 1) / 2) * pitch, y = H / 2 - sB - 18 - mw * .745; s.style.transform = 'translate(' + x + 'px,' + y + 'px)'; slots.push({ x, y, w: mw, e: s }); });
    const MW = 166;
    return list.map((q, i) => {
      const t = TIER[q.t] ? q.t : 'c', c = { q, i, t, k: TIER[t], w: cw, h: Math.round(cw * 1.49), gw: MW };
      c.f = face('f'); c.f.innerHTML = o.front(q, cw); c.b = face('b'); c.b.append(Object.assign(new Image(), { src: KIT.base + 'back.webp?v=' + VER, alt: '', decoding: 'sync' })); c.m = face('m'); c.m.innerHTML = o.mini(q, MW);
      const kid = c.f.firstElementChild; if (kid) { kid.style.setProperty('--w', cw + 'px'); c.h = kid.offsetHeight || c.h; c.nu = kid.classList.contains('cx'); if (c.nu) { c.hs = 0; headTex(F, 'hd' + i, c.f, () => { c.hs = 1; }); c.par = [[...c.f.querySelectorAll('.cx-art>*')], c.f.querySelector('.cx-big'), c.f.querySelector('.cx-hd')]; } } const mk = c.m.firstElementChild; if (mk) mk.style.setProperty('--w', MW + 'px');
      c.ser = c.f.querySelector('.mlc-ser,.cx-ser'); if (c.ser) c.ser.style.opacity = t === 'c' ? '' : 0;
      [[c.f, cw, c.h], [c.b, cw, c.h], [c.m, MW, MW * 1.49]].forEach(([e, w, h]) => { e.style.cssText += ';width:' + w + 'px;height:' + h + 'px;margin:' + -h / 2 + 'px 0 0 ' + -w / 2 + 'px'; });
      Object.assign(c, { x: new Spring(0, 2, .8), y: new Spring(0, 2, .8), z: new Spring(0, 2, .8), rx: new Spring(0, 2, .7), ry: new Spring(PI, 2, .7), rz: new Spring(0, 2, .7), s: new Spring(1, 2, .8), gloss: new Spring(0, 2, 1), holo: new Spring(0, 1.4, 1), edge: new Spring(0, 2.4, 1), aura: new Spring(0, 1.8, 1), hot: new Spring(0, 3, 1), sweep: -9, trem: 0, fl: 0, flTo: 0, on: false, shown: false, tz: 100 - i, ph: rnd() * 9, tr: 0, out: false, mz: 0, dim: 0 });
      c.f.style.opacity = c.b.style.opacity = c.m.style.opacity = 0; return c;
    });
  }
  function grid(n) {
    const wide = W > 640, rows = n <= 3 || wide ? [n] : n === 4 ? [2, 2] : [3, n - 3], cols = Math.max(...rows), top = sT + 66, bot = sB + 92, sell = 42, gap = wide ? 16 : 9;
    const big = n > 2 && !wide ? 1.18 : wide && n > 2 ? 1.1 : 1, w = Math.floor(Math.min((Math.min(W, 1100) - 18 - gap * (cols - 1)) / (cols - 1 + big), ((H - top - bot) / (rows.length - 1 + big) - sell - 8) / 1.49, 210)), h = w * 1.49, tot = h * (rows.length - 1 + big) + sell * rows.length, y0 = -H / 2 + top + Math.max(0, (H - top - bot - tot) * .5);
    const cells = []; rows.forEach((r, ri) => { const md = ri === 0 && r % 2 && n > 2 ? (r - 1) / 2 : -1, y = ri === 0 ? y0 + h * big / 2 : y0 + h * big + sell + (ri - 1) * (h + sell) + h / 2; for (let i = 0; i < r; i++) { const o = i - (r - 1) / 2; cells.push({ x: o * (w + gap) + Math.sign(o) * (md >= 0 ? w * (big - 1) / 2 : 0), y: i === md ? y : y + (ri === 0 && md >= 0 ? h * (big - 1) / 2 : 0), k: i === md ? big : 1 }); } });
    // the best card takes the middle of the top row, the next two stand beside it
    const mid = (rows[0] - 1) >> 1, order = [mid]; for (let d = 1; order.length < rows[0]; d++) { if (mid - d >= 0) order.push(mid - d); if (mid + d < rows[0]) order.push(mid + d); } for (let i = rows[0]; i < n; i++) order.push(i);
    return { w, h, cells, order };
  }
  const SPR = ['x', 'y', 'z', 'rx', 'ry', 'rz', 's', 'gloss', 'holo', 'edge', 'aura', 'hot'];
  const go = (c, to, hz, z) => { for (const k in to) c[k].go(to[k], hz, z); };

  // ---------------------------------------------------------------- pointer: tilt, tear, tap
  const ptr = { on: false, x: 0, y: 0, sx: 0, sy: 0, t: 0, vx: 0, mv: 0, tx: new Spring(0, 2.2, .55), ty: new Spring(0, 2.2, .55), id: null, grab: 0 };
  const loc = (e) => { const r = root.getBoundingClientRect(); return [e.clientX - r.left - W / 2, e.clientY - r.top - H / 2]; };
  const onDown = (e) => { if (e.target.closest && e.target.closest('button,a')) return; if (ptr.on) return; const [x, y] = loc(e); Object.assign(ptr, { on: true, x, y, sx: x, sy: y, t: real, vx: 0, mv: 0, id: e.pointerId, grab: pk.tear }); try { root.setPointerCapture(e.pointerId); } catch (_) {} if (phase === 'ready') { pk.dent.v += 9; pk.s.v -= .35; snd('crk' + (1 + (rnd() * 3 | 0)), { v: .5, r: rr(.92, 1.1), p: x / W }); buzz(5); } };
  const onMove = (e) => { if (!ptr.on || e.pointerId !== ptr.id) return; const [x, y] = loc(e), d = Math.max(1 / 240, real - (ptr.lt || ptr.t)); ptr.vx = lerp(ptr.vx, (x - ptr.x) / d, .4); ptr.lt = real; ptr.x = x; ptr.y = y; ptr.mv = Math.max(ptr.mv, Math.hypot(x - ptr.sx, y - ptr.sy));
    if ((phase === 'ready' || phase === 'tear') && !pk.auto) { const dx = x - ptr.sx, w = PW * pk.s.x * .86; if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(y - ptr.sy) * .8 || phase === 'tear') { if (pk.tear < .05) pk.dir = dx >= 0 ? 1 : -1; if (phase === 'ready') startTear(); pk.to = clamp(Math.max(pk.to, ptr.grab + (dx * pk.dir - 10) / w), 0, 1); } } };
  const onUp = (e) => { if (!ptr.on || e.pointerId !== ptr.id) return; ptr.on = false; const tap = ptr.mv < 11 && real - ptr.t < .5, dx = ptr.x - ptr.sx;
    if (phase === 'ready' && tap) { pk.dir = 1; startTear(); autoTear(.58); } else if (phase === 'tear' && !pk.auto) { if (pk.to > .16 || tap) autoTear(Math.max(.16, .42 * (1 - pk.to))); }
    else if (phase === 'show' || phase === 'rev') { if (tap || Math.abs(ptr.vx) > 520 || Math.abs(dx) > W * .34) advance(tap ? 0 : ptr.vx); } };
  root.addEventListener('pointerdown', onDown); root.addEventListener('pointermove', onMove); root.addEventListener('pointerup', onUp); root.addEventListener('pointercancel', (e) => { if (e.pointerId === ptr.id) { ptr.on = false; if (phase === 'tear' && !pk.auto && pk.to > .16) autoTear(.3); } });
  const onKey = (e) => { if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') { if (e.target.closest && e.target.closest('button')) return; e.preventDefault(); if (phase === 'ready') { pk.dir = 1; startTear(); autoTear(.58); } else if (phase === 'show' || phase === 'rev') advance(0); } };
  document.addEventListener('keydown', onKey); root.addEventListener('touchmove', (e) => { if (phase !== 'big') e.preventDefault(); }, { passive: false });
  skipB.onclick = (e) => { e.stopPropagation(); if (phase === 'rev' || phase === 'show' || phase === 'burst') { snd('whoosh', { v: .7 }); summary(true); } };

  // ---------------------------------------------------------------- scene 1: off the shelf
  let ready = null, dealt = false;
  async function intro(first) {
    const my = ++seq; phase = 'in'; pk.on = true; pk.tear = pk.to = pk.tv = pk.sp = pk.tp = 0; pk.auto = false; pk.strip = null; pk.split = false; pk.fade = 1; pk.curl = 22; pk.open.set(0); pk.glow.set(0); pk.trem = 0; pk.sway = 0; pk.sweep = -9; pk.gc = [1, .82, .5]; pk.lit = 1;
    const G = PAL[KINDS[o.kind] || 'reg']; room({ a: mix3(hex(G.c), hex(G.glow), .5) }, .42, .1); hint.classList.remove('on'); skipB.classList.remove('on'); next.classList.remove('on'); sum.classList.remove('on'); ban.style.opacity = 0;
    const r = first && o.from; if (r && r.width) { pk.x.set(r.left + r.width / 2 - W / 2); pk.y.set(r.top + r.height / 2 - H / 2); pk.s.set(r.width / PW); pk.ry.set(0); pk.rx.set(0); pk.rz.set(0); pk.z.set(0); }
    else { pk.x.set(0); pk.y.set(-H * .5 - PH * .7); pk.s.set(ps * .92); pk.ry.set(-.9); pk.rx.set(.5); pk.rz.set(.22); pk.z.set(0); }
    snd('lift', { v: .8 }); pk.x.go(0, 1.25, .82); pk.y.go(py, 1.2, .76); pk.s.go(ps, 1.3, .72); pk.z.v = 900; pk.z.go(0, 1.3, .8); pk.ry.v = r ? 5.2 : 3; pk.ry.go(0, 1.15, .55); pk.rx.v = r ? -2.4 : 0; pk.rx.go(0, 1.2, .55); pk.rz.v = r ? -.9 : 0; pk.rz.go(0, 1.2, .55);
    tw(.9, (u) => { pk.sweep = lerp(-1.8, 1.9, u); }, E.io2, .18); tw(1, (u) => { pk.sway = u; }, E.io2, .3);
    await wait(.62); if (my !== seq) return; phase = 'ready'; hint.classList.add('on');
  }
  function startTear() { phase = 'tear'; notch = 0; tearV = voice('rip'); hint.classList.remove('on'); pk.open.go(1, 1.6, .7); pk.glow.go(.75, 1.8, 1); }
  function autoTear(d) { if (pk.auto) return; pk.auto = true; const a = Math.max(pk.to, pk.tear); tw(d, (u) => { pk.to = lerp(a, 1.03, u); }, d > .4 ? E.io2 : E.out2); }

  // ---------------------------------------------------------------- scene 2: it gives way
  async function burst() {
    const my = ++seq; phase = 'burst'; if (tearV) { tearV.stop(.025); tearV = null; } pk.tear = pk.to = 1.03;
    if (!dealt) { pk.glow.go(1.3, 1.4, .3); pk.trem = 1; hint.querySelector('span').textContent = 'Getting your cards'; hint.classList.add('on'); await ready; hint.classList.remove('on'); pk.trem = 0; if (my !== seq || dead) return; }
    if (!cards.length) return finish(true);
    // the light that comes out is the color of the best card in there: nothing but commons is green, and a good deal quieter (gold is for an Unreal)
    const bt = TIER[best], plain = best === 'c', q = plain ? .5 : 1, hot = best === 'm' ? [1, .75, 1] : bt.a;
    pk.gc = mix3(hot, [1, 1, 1], plain ? .16 : .1); pk.glow.set(plain ? 1.5 : 2.6).go(plain ? .7 : 1.1, 1.2, 1); pk.split = true;
    // the strip lets go
    pk.y.go(py + H * .085, 1.3, .6); pk.strip = { m: pk.M.slice(), x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, vx: pk.dir * 210 * U, vy: -560 * U, vz: 380, a: 1, t: 0 };
    snd('burst', plain ? { v: .8 } : undefined); buzz(18); shake(plain ? .24 : .34); cam.z.v += .55; pk.y.v += 620; pk.dent.v += 26; slow(.42, 40); tw(.09, null).then(() => slow(1, 5));
    const mt = onPack(.5, TV, 4), cols = foilCols(); flash(mt[0], mt[1], 60, plain ? 270 : 330, pk.gc, .5, 1.15 * q); flare(mt[0], mt[1], 80, plain ? 300 : 420, mix3(pk.gc, [1, 1, 1], plain ? .2 : .4), .55, q); ring(mt[0], mt[1], 0, 60, plain ? 400 : 520, pk.gc, .7, .7 * q, { sq: .34, f: 0, nz: .12 });
    flakes(mt[0], mt[1], 20, 74, cols, 760, { dir: -PI / 2, fan: 2.3, w: PW * ps * .42, g: 760 }); sparks(mt[0], mt[1], 20, plain ? 22 : 46, mix3(pk.gc, plain ? [1, 1, 1] : [1, .95, .8], .4), 1000, { dir: -PI / 2, fan: 2.0, g: 300 });
    light(0, 1.25, (l, u) => { const p = onPack(.5, TV, -6), k = Math.min(1, u * 9) * Math.pow(1 - u, 1.2); for (let i = 0; i < 5; i++) l.sp(7, p[0] + (i - 2) * 78 * U, p[1] - 320 * U, -40, (84 + i % 2 * 46) * U, -340 * U, (i - 2) * .20, best === 'm' ? hsv((i * .2 + T * .15) % 1, .6, 1) : pk.gc, k * .62 * q, i * .23, 0, .2); l.sp(0, p[0], p[1], -30, 330 * U, 190 * U, 0, pk.gc, k * .8 * q, 1, 0, .2); });
    room(bt, plain ? .34 : .7, plain ? .12 : .35);
    // the cards ride up out of it, face down
    const n = cards.length; cards.forEach((c, i) => { const p0 = mulPt(pk.M, 0, 26, 0); c.on = true; c.tz = 100 - i; const s0 = pk.s.x * PW * .9 / c.w; c.x.set(p0[0]); c.y.set(p0[1]); c.z.set(-2 - i); c.s.set(s0); c.ry.set(PI); c.rx.set(0); c.rz.set(pk.rz.x); c.gloss.set(.6);
      const yT = py + H * .085 - c.h * s0 * .62 - (n - 1 - i) * 7 * U, xo = (i - (n - 1) / 2) * 15 * U; tw(.46, (u) => { c.y.x = lerp(p0[1], yT, u); c.y.to = c.y.x; c.y.v = 0; }, E.out4, .07 + (n - 1 - i) * .032); tw(.46, (u) => { c.x.x = c.x.to = lerp(p0[0], xo, u); c.rz.x = c.rz.to = (i - (n - 1) / 2) * .055 * u; }, E.out3, .09 + (n - 1 - i) * .032); });
    snd('rise', { v: .9, d: .11 }); skipB.classList.add('on');
    await wait(.52); if (my !== seq) return;
    // the empty wrapper falls away, the cards gather
    const y0 = pk.y.x; tw(.62, (u) => { pk.y.set(y0 + u * u * H * 1.05); pk.rz.set(-.34 * pk.dir * u); pk.rx.set(-.7 * u); pk.x.set(-pk.dir * 60 * u * u); }, E.lin).then(() => { if (my === seq || phase !== 'in') pk.on = false; }); pk.glow.go(0, 2, 1);
    slots.forEach((s, i) => { s.e.style.transitionDelay = i * 40 + 'ms'; s.e.classList.add('on'); });
    cards.forEach((c, i) => { const d = (n - 1 - i) * .045; tw(1e-3, null, null, d).then(() => { if (my !== seq) return; stackPose(c, i, 0); snd('tick', { v: .34, r: 1 + (n - 1 - i) * .07, d: .16 }); }); });
    room(null, .3, .06); await wait(.50); if (my !== seq) return; snd('land', { v: .75 }); buzz(8); await wait(.1); if (my !== seq) return; cur = 0; reveal(0);
  }
  const foilCols = () => { const G = PAL[KINDS[o.kind] || 'reg']; return [hex(G.c), hex(G.d), hex(G.d), hex(G.e), [.93, .94, .98]]; };
  const stackPose = (c, i, off) => { const d = i - off; go(c, { x: d * 1.6 * U, y: cy + d * 2.6 * U, z: -d * 6, s: 1, rx: 0, rz: d ? ((i * 37 % 7) - 3) * .0065 : 0 }, 2.1, .72); };

  // ---------------------------------------------------------------- scene 3: turning them over
  // Every reveal is the same sentence said louder: gather, turn, land. The rarer the card, the longer the breath before it.
  async function reveal(i) {
    const my = ++seq, c = cards[i], t = c.k; phase = 'rev'; cur = i; next.classList.remove('on'); next.textContent = i < cards.length - 1 ? 'Tap for the next card' : 'Tap to see them all'; c.tz = 200; cards.forEach((q, j) => { if (j > i) stackPose(q, j, i); });
    c.ry.set(PI); c.gloss.go(1, 3, 1); c.fl = 0; c.flTo = 0; c.dimTo = 0; c.dark = 0; rateTo = 1; rateK = 14;
    const land = (dz) => { go(c, { x: 0, y: cy, z: dz == null ? 54 : dz, s: 1, rz: 0, rx: 0 }, 2.4, .66); };
    if (c.t === 'c') {
      room(TC, .07, 0); c.rz.go(.02, 5, .8); c.ry.go(PI - .26, 7, .9); c.z.go(20, 6, .9); await wait(.075); if (my !== seq) return;
      snd('flip' + (1 + i % 3), { v: .85, r: rr(.97, 1.04) }); c.z.v = 1500; land(); c.ry.go(TAU, 2.5, .56);
      c.onShow = () => { snd('tink', { v: .62, r: STEP[Math.min(i, STEP.length - 1)] }); buzz(6); sweep(c, .62, .04); c.edge.set(.9).go(0, 1.6, 1); c.hot.set(.6).go(0, 2, 1); sparks(0, cy, 20, 12, t.a, 560, { l: .6, s: .8 }); flash(0, cy, -30, 380, t.a, .5, .7, 0); amb.amt.set(.26).go(.07); };
      await wait(.36);
    } else if (c.t === 'r') {
      room(t, .34, .12); riser = snd('r_up', { v: .8 }); c.edge.go(.9, 2.6, 1); c.aura.go(.75, 2.2, 1); c.z.go(70, 2, .8); c.y.go(cy - 6 * U, 2, .8); tw(.46, (u) => { c.trem = u * u * .55; }); tw(.4, (u) => {}, null, 0); draw(.42, t, 26, my);
      await wait(.46); if (my !== seq) return; c.trem = 0; c.ry.go(PI - .34, 8, .9); await wait(.07); if (my !== seq) return;
      snd('flip2', { v: .9, r: .94 }); c.z.v = 2200; c.tr = 1; land(58); c.ry.go(TAU, 2.25, .52);
      c.onShow = () => { hit(c, .24); riser = null; snd('r_hit', { v: .95 }); buzz(14); ring(0, cy, -10, 150, 430, t.a, .75, 1, { f: 0 }); ring(0, cy, 40, 120, 330, t.b, .5, .55); flash(0, cy, -20, 420, t.a, .55, 1, 0); flare(0, cy, 90, 330, t.b, .5, .8); sparks(0, cy, 20, 54, t.a, 980); amb.amt.set(1.0).go(.24); amb.ray.set(.9).go(.26); c.hot.set(1).go(0, 1.4, 1); banner(c, .06); };
      await wait(.5); if (my !== seq) return; c.holo.go(.62); c.aura.go(.24); c.edge.go(.35); sweep(c, .8, 0); stamp(c, .16, my);
    } else if (c.t === 'l') await legend(c, my, land); else if (c.t === 'm') await master(c, my, land); else await unreal(c, my, land);
    if (my !== seq) return; phase = 'show'; slow(1); rateK = 14; c.flTo = 1; showAt = real; if (o.say) live.textContent = o.say(c.q); if (queued) { queued = false; advance(0, true); }
  }
  let showAt = 0, queued = false; const STEP = [1, 1.1225, 1.2599, 1.4983, 1.6818, 2, 2.2449]; // up a pentatonic scale, card by card
  const sweep = (c, d, dl) => tw(d, (u) => { c.sweep = lerp(-1.7, 1.8, u); }, E.io2, dl);
  const hit = (c, a) => { shake(a); cam.z.v += a * 1.1; };
  // light drawn in toward a card while it charges
  const draw = (d, t, n, my, wide) => tw(d, (u) => { if (my !== seq) return; const want = n * u; while ((draw.n = draw.n || 0) < want && draw.my === my) { draw.n++; const a = rnd() * TAU, R = (wide || 1) * rr(230, 340) * U, col = t.k === 3 ? hsv(rnd(), .7, 1) : rnd() < .4 ? t.b : t.a, dur = rr(.34, .55); emit({ f: rnd() < .5 ? 1 : 0, k: 1, x: Math.cos(a) * R, y: cy + Math.sin(a) * R * 1.25, z: rr(-60, 140), vx: -Math.cos(a) * R / dur * .5, vy: -Math.sin(a) * R * 1.25 / dur * .5, ax: -Math.cos(a) * R / dur / dur, ay: -Math.sin(a) * R * 1.25 / dur / dur, dr: 0, life: dur, s: rr(1, 2.4) * U, c: col, fi: .3, fo: .15, a: .9 }); } if (u >= 1) draw.n = 0; }, E.in2, (draw.n = 0, draw.my = my, 0));
  function stamp(c, dl, my) {
    if (!c.ser) return; const s = c.ser; tw(.17, (u, r) => { s.style.opacity = Math.min(1, r * 3); s.style.transform = 'scale(' + f4(lerp(2.7, 1, u)) + ') rotate(' + f4(lerp(-14, 0, u)) + 'deg)'; s.style.transformOrigin = '70% 60%'; s.style.display = 'inline-block'; }, E.in3, dl).then(() => {
      if (my !== seq || !c.mx) return; let x = s.offsetWidth / 2, y = s.offsetHeight / 2, e = s; while (e && e !== c.f) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; } const p = mulPt(c.mx, x - c.w / 2, y - c.h / 2, 4); snd('stamp', { v: .8 }); buzz(10); shake(.12); sparks(p[0], p[1], p[2] + 8, 14, c.k.b, 420, { l: .6 }); glint(p[0], p[1], p[2] + 10, 30, c.k.b, .4); });
  }
  function banner(c, dl) {
    ban.className = 'pfx-ban t' + c.t; ban.innerHTML = '<i>' + c.k.n + '</i><b>' + c.k.n + '</b>'; const y = cy - c.h * .524 - (c.t === 'r' ? 31 : 42) * U; const at = (s, a, dy) => { ban.style.opacity = f4(a); ban.style.transform = 'translate(-50%,-50%) translate(0,' + f4(y + (dy || 0)) + 'px) scale(' + f4(s * Math.min(1, U * 1.02)) + ')'; };
    at(2.6, 0); tw(.26, (u) => at(lerp(2.6, 1, u), Math.min(1, u * 1.6)), E.out4, dl); ban._at = at;
  }
  const banOff = () => { if (+ban.style.opacity > 0 && ban._at) { const at = ban._at; tw(.2, (u) => at(1 + u * .12, 1 - u, -16 * u), E.in2); } };

  async function legend(c, my, land) {
    const t = c.k; room(t, .5, .12, 0, 0, .55); riser = snd('l_up', { v: .95 }); cam.z.go(1.07, .7, 1); c.edge.go(1.25, .9, 1); c.aura.go(1.15, .7, 1); go(c, { z: 130, y: cy - 10 * U }, .9, .9);
    tw(1.02, (u) => { c.trem = u * u * 1.5; c.hot.set(u * u * .8); }); draw(.98, t, 88, my, 1.15); tw(1.02, () => { if (rnd() < .6) embers(1, 0, cy + c.h * .3, c.w * .6, c.h * .3, t.a, t.b); });
    tw(.9, (u) => { amb.ray.set(.1 + u * .5); amb.sv = .012 + u * .10; });
    await wait(1.02); if (my !== seq) return; c.trem = 0; c.s.go(.93, 6, 1); c.ry.go(PI - .5, 6, 1); slow(.55, 30); await wait(.05); if (my !== seq) return; slow(1, 20);
    snd('spin', { v: .9 }); c.tr = 1.3; c.z.v = 2600; c.z.go(230, 1.9, .9); c.s.go(1.02, 2, .8); let hitn = false;
    c.onShow = () => { flash(0, cy, 60, 420, [1, .9, .76], .4, .7); };
    await tw(.60, (u) => { c.ry.x = lerp(PI - .5, PI * 4, u); c.ry.to = c.ry.x; c.ry.v = 0; }, (x) => E.io2(Math.pow(x, .86))); if (my !== seq) return;
    c.ry.set(PI * 2); land(50); c.z.go(50, 5.2, .52); c.s.go(1, 4.4, .5); await wait(.055); if (my !== seq) return;
    riser = null; snd('l_hit'); buzz(40); freeze(.055); shake(.78); cam.z.set(1.1).go(1, 1.7, .5); room(t, .8, .85, 0, 0, 0); amb.amt.x = 1.5; amb.sv = .03;
    flash(0, cy, 40, 560, [1, .9, .76], .55, .95); flash(0, cy, -40, 760, t.a, 1, 1.1, 0); flare(0, cy, 120, 620, t.b, .8, 1.1); ring(0, cy, -20, 170, 760, t.a, 1, 1.2, { f: 0 }); ring(0, cy, 60, 150, 560, t.b, .62, .8); ring(0, cy + c.h * .52, 0, 120, 520, t.a, .9, .7, { sq: .22, f: 0 });
    sparks(0, cy, 40, 130, t.a, 1500, { l: 1.35, s: 1.25 }); embers(70, 0, cy + 60, W * .5, H * .3, t.a, t.b); flakes(0, cy, 60, 30, [t.a, t.b, [1, .95, .8]], 900); c.hot.set(1.2).go(0, 1, 1); c.edge.go(.55, 1.2, 1); c.aura.go(.5, 1, 1); banner(c, .03);
    await wait(.36); if (my !== seq) return; c.holo.go(.95); sweep(c, .85, 0); stamp(c, .26, my); after(c, my, () => { if (rnd() < .16) embers(1, 0, cy + H * .3, W * .48, 40, t.a, t.b); }); room(t, .30, .42); await wait(.3);
  }
  async function master(c, my, land) {
    const t = c.k, col = () => hsv(rnd(), .62, 1); room(t, .3, .1, .2, .35, .85); riser = snd('m_up', { v: .95 }); cam.z.go(1.09, .55, 1); c.edge.go(1.4, .8, 1); c.aura.go(1.1, .6, 1); go(c, { z: 150, y: cy - 8 * U }, .8, .9);
    // splinters of glass drift in and gather around it
    const sh = []; for (let i = 0; i < 46; i++) { const a = i / 46 * TAU * 3 + rr(-.2, .2), R0 = rr(300, 520) * U; sh.push({ a, R0, R1: rr(150, 250) * U, y: rr(-1, 1), z: rr(-160, 260), s: rr(5, 17) * U, w: rr(.35, .8), h: rnd(), r: rnd() * TAU, vr: rr(-3, 3), tu: rnd() * TAU }); }
    let k = 0, bl = 0; light(1, 9, (l, u, tm) => { for (const s of sh) { const R = lerp(s.R0, s.R1, E.out3(Math.min(1, k * 1.15))) * (1 + bl * 2.6), a = s.a + tm * (.35 + k * 2.4) + bl * .7, x = Math.cos(a) * R, y = cy + Math.sin(a) * R * .55 + s.y * c.h * .5 * (1 + bl * 1.5) + bl * bl * 260, z = Math.sin(a + 1) * 180 + s.z * .3 + bl * 500 * s.w; const fl = Math.pow(Math.abs(Math.sin(s.tu + tm * (2 + 5 * k) * s.w)), 6); l.sp(6, x, y, z, s.s * s.w, s.s, s.r + tm * s.vr, hsv((s.h + tm * .1) % 1, .45, 1), Math.min(1, k * 4) * (1 - sat(bl * 1.05 - .1)), .25 + fl, s.h + tm * .15, .85); } });
    tw(1.5, (u) => { k = u; c.trem = u * u * 1.2; c.hot.set(u * .7); amb.sv = .012 + u * .16; }); tw(1.4, (u) => { amb.prism.set(.2 + u * .8); amb.ray.set(.1 + u * .7); }); draw(1.4, t, 110, my, 1.2); go(c, { ry: PI - .5 }, .7, 1); tw(.75, null).then(() => { if (my === seq) c.ry.go(PI + .4, .9, 1); });
    await wait(1.5); if (my !== seq) return; c.trem = 0; c.s.go(.9, 6, 1); c.ry.go(PI - .5, 6, 1); slow(.4, 30); await wait(.06); if (my !== seq) return; slow(1, 16);
    snd('spin', { v: 1 }); c.tr = 1.6; c.z.v = 3000; c.z.go(260, 1.8, .9); c.s.go(1.03, 2, .8); c.onShow = () => { flash(0, cy, 60, 560, [1, 1, 1], .5, 1); };
    await tw(.74, (u) => { c.ry.x = lerp(PI - .5, PI * 6, u); c.ry.to = c.ry.x; c.ry.v = 0; }, (x) => E.io2(Math.pow(x, .86))); if (my !== seq) return;
    c.ry.set(TAU); land(50); c.z.go(50, 5.2, .5); c.s.go(1, 4.4, .48); await wait(.05); if (my !== seq) return;
    riser = null; snd('m_hit'); buzz(55); freeze(.07); shake(.9); cam.z.set(1.13).go(1, 1.6, .5); room(t, .4, 1, .85, .4, 0); amb.amt.x = 1.0; amb.ray.set(1.6).go(.75); amb.sv = .045; tw(1.9, (u) => { bl = u; }, E.out3);
    flash(0, cy, 60, 600, [1, .97, 1], .5, .95); flash(0, cy, -40, 900, hsv(.86, .8, 1), 1.1, .8, 0); flare(0, cy, 120, 760, [1, .9, 1], 1, 1.2); for (let i = 0; i < 4; i++) ring(0, cy, i % 2 ? 40 : -20, 150, 560 + i * 130, hsv(i * .27, .75, 1), .8 + i * .14, 1, { f: i % 2 }); for (let i = 0; i < 6; i++) sparks(0, cy, 40, 28, hsv(i / 6, .7, 1), 1600, { l: 1.5, s: 1.2 }); flakes(0, cy, 60, 60, [0, 1, 2, 3, 4, 5].map((i) => hsv(i / 6, .5, 1)), 1100); c.hot.set(1.4).go(0, .9, 1); c.edge.go(.75, 1.2, 1); c.aura.go(.6, 1, 1); banner(c, .03);
    await wait(.42); if (my !== seq) return; c.holo.go(1.05); sweep(c, .9, 0); stamp(c, .3, my); after(c, my, () => { if (rnd() < .22) { const x = rr(-1, 1) * W * .46, y = rr(-1, .7) * H * .4; emit({ f: rnd() < .4 ? 1 : 0, k: 4, x, y, z: rr(-60, 60), life: rr(.5, 1.1), s: rr(7, 20) * U, c: col(), a: .9, fi: .4, fo: .6 }); } }); room(t, .26, .55, .55, .3); await wait(.35);
  }
  async function unreal(c, my, land) {
    const t = c.k; // everything goes quiet
    room(t, 0, 0, 0, 0, 1); cards.forEach((q) => { if (q !== c) q.dimTo = 1; }); box.classList.add('dark'); riser = snd('u_up', { v: 1 }); cam.z.go(1.12, .32, 1); go(c, { z: 60, y: cy }, .7, 1); c.gloss.go(.15, 2, 1); c.edge.go(.55, .5, 1); tw(.8, (u) => { c.dark = u * .86; });
    await wait(.55); if (my !== seq) return; [0, .62, 1.12, 1.5].forEach((d) => tw(1e-3, null, null, d).then(() => { if (my !== seq) return; c.s.v += .55; buzz(12); ring(0, cy, -20, 150, 330, t.a, .6, .55, { f: 0, nz: .4 }); c.hot.set(.5).go(0, 2, 1); })); // heartbeat
    amb.star.go(1.1, .5, 1); amb.warpTo = 1; tw(2, (u) => { amb.ray.set(u * u * .9); amb.sv = .01 + u * .07; c.aura.set(u * 1.3); c.edge.set(.4 + u * 1.3); c.trem = u * u * u * 1.3; });
    light(0, 2.7, (l, u) => { const k = smooth(.1, .75, u); l.sp(7, 0, cy - 150 * U, -60, lerp(20, 210, k) * U, 560 * U, 0, t.b, k * 1.1, .4, 0, .1); l.sp(7, 0, cy + 420 * U, -60, lerp(10, 150, k) * U, 420 * U, PI, t.a, k * .5, .9, 0, .1); }); draw(1.95, t, 150, my, 1.35); go(c, { ry: PI - .3 }, .45, 1); tw(1.95, () => { if (rnd() < .5) embers(1, 0, cy + H * .3, W * .5, 60, t.a, t.b); });
    await wait(2.02); if (my !== seq) return; c.trem = 0; c.s.go(.86, 6, 1); slow(.35, 30); await wait(.07); if (my !== seq) return; slow(1, 12); box.classList.remove('dark');
    snd('spin', { v: 1, r: .9 }); c.tr = 2; tw(.5, (u) => { c.dark = .86 * (1 - u); }); c.z.v = 3000; c.z.go(290, 1.6, .9); c.s.go(1.05, 2, .8); c.onShow = () => { flash(0, cy, 80, 900, [1, 1, 1], .7, 1.4); };
    await tw(.86, (u) => { c.ry.x = lerp(PI - .3, PI * 6, u); c.ry.to = c.ry.x; c.ry.v = 0; }, (x) => E.io2(Math.pow(x, .84))); if (my !== seq) return;
    c.ry.set(TAU); land(50); c.z.go(50, 5, .48); c.s.go(1, 4.2, .46); await wait(.05); if (my !== seq) return;
    riser = null; snd('u_hit'); buzz(80); freeze(.09); shake(1); cam.z.set(1.16).go(1, 1.5, .5); amb.warpTo = 0; cards.forEach((q) => { q.dimTo = 0; }); room(t, .05, .8, 0, .9, 0); amb.amt.x = 1.5; amb.ray.set(1.8).go(.40); amb.sv = .04;
    flash(0, cy, 100, 760, [1, .98, .92], .48, 1.05); flash(0, cy, -40, 900, t.a, 1.3, .9, 0); flare(0, cy, 120, 900, t.b, 1.3, 1.3); for (let i = 0; i < 3; i++) ring(0, cy, i % 2 ? 50 : -20, 160, 620 + i * 190, i % 2 ? t.b : t.a, .9 + i * .2, 1.2, { f: i % 2 }); sparks(0, cy, 40, 170, t.a, 1800, { l: 1.7, s: 1.3 }); flakes(0, cy, 60, 110, [t.a, t.b, hex('#e0a321'), hex('#fff6cf')], 1300, { g: 420 }); embers(90, 0, cy, W * .55, H * .45, t.a, t.b);
    c.hot.set(1.6).go(0, .8, 1); c.edge.go(.8, 1.1, 1); c.aura.go(.7, .9, 1); banner(c, .04); await wait(.5); if (my !== seq) return; c.holo.go(1.1); c.gloss.go(1, 2, 1); sweep(c, 1, 0); stamp(c, .34, my);
    after(c, my, () => { if (rnd() < .5) emit({ f: rnd() < .5 ? 1 : 0, k: 2, x: rr(-1, 1) * W * .6, y: -H * .56, z: rr(-100, 200), vx: rr(-20, 20), vy: rr(50, 130), dr: .3, ay: 20, life: rr(3, 5), s: rr(1.6, 3.6) * U, w: rr(.5, 1.4), c: pickOf([t.a, t.b, hex('#e0a321')]), r: rnd() * TAU, vr: rr(-3, 3), tu: rnd() * TAU, tv: rr(2, 7), fi: .05, fo: .2, q3: 1 }); }); await wait(.45);
  }
  // keeps a rare card's weather going for as long as it is on the table
  let wx = null; const after = (c, my, fn) => { wx = { c, fn, a: 0 }; };

  function advance(v, sure) {
    if (phase === 'rev') { const c = cards[cur]; if (c.k.k < 2) { queued = true; rateTo = 2.2; } else if (rateTo < 2) { slow(3.4, 10); if (riser) { riser.stop(.5); } } return; }
    if (phase !== 'show' || (!sure && real - showAt < .05)) return; const c = cards[cur], i = cur; banOff(); wx = null; room(null, .14, .04); amb.sv = .012; next.classList.remove('on');
    if (i >= cards.length - 1) return summary(false);
    toTray(c, i, v); phase = 'rev'; const my = ++seq; tw(.10, null).then(() => { if (my === seq) reveal(i + 1); });
  }
  function toTray(c, i, v) {
    const s = slots[i]; c.flTo = 0; c.tz = 300; c.tr = 0; c.trem = 0; c.holo.go(c.k.k ? .5 : 0, 2, 1); c.aura.go(0, 3, 1); c.edge.go(0, 3, 1); c.hot.go(0, 3, 1); snd('whoosh', { v: .42, r: rr(1.05, 1.2) }); if (c.ser) { c.ser.style.opacity = 1; c.ser.style.transform = ''; }
    c.x.v = v ? clamp(v, -1800, 1800) * .7 : (s.x > 0 ? -1 : 1) * 160; c.y.v = -420 * U; c.rz.v = (s.x > 0 ? 1 : -1) * 2.4; c.x.go(s.x, 2.15, .80); c.y.go(s.y, 2.05, .80); c.s.go(s.w / c.w, 2.5, .86); c.z.go(0, 3, 1); c.rz.go(0, 1.9, .55); c.rx.go(0, 2, .8); c.ry.to = c.ry.x = TAU + (c.ry.x - Math.round(c.ry.x / TAU) * TAU); c.ry.go(TAU, 2.4, .8); c.out = true;
    tw(.27, null).then(() => { if (phase === 'sum') return; c.tz = 40 + i; snd('tray', { v: .55, r: .94 + i * .06 }); buzz(5); s.e.style.setProperty('--sc', 'rgb(' + c.k.a.map((q) => Math.round(q * 255)).join(',') + ')'); s.e.classList.add('got'); flash(s.x, s.y, 0, 92, c.k.a, .38, .75, 0); if (c.k.k) { ring(s.x, s.y, 4, 26, 74, c.k.a, .4, .7); sparks(s.x, s.y, 6, 8, c.k.a, 300, { l: .5, s: .7 }); } });
  }

  // ---------------------------------------------------------------- scene 4: all of them at once
  let gridNow = null, paused = false;
  function summary(skipped) {
    const my = ++seq; tws.forEach((q) => { q.dead = true; }); tws = []; phase = 'sum'; queued = false; wx = null; slow(1); rate = Math.max(rate, 1); if (riser) { riser.stop(.15); riser = null; } box.classList.remove('dark'); if (pk.on) { pk.y.v = 900; const y0 = pk.y.x; tw(.5, (u) => { pk.y.set(y0 + u * H * 1.1); }, E.in2).then(() => { pk.on = false; }); } banOff(); skipB.classList.remove('on'); next.classList.remove('on'); amb.warpTo = 0; amb.sv = .012; cam.z.go(1, 1.6, .8);
    const n = cards.length, G = gridNow = grid(n), by = cards.slice().sort((a, b) => RANK.indexOf(b.t) - RANK.indexOf(a.t) || b.i - a.i), bt = TIER[by[0].t]; room(bt, by[0].t === 'c' ? .10 : .17, by[0].k.k > 1 ? .26 : .06, by[0].t === 'm' ? .35 : 0, by[0].t === 'u' ? .6 : 0);
    slots.forEach((s) => s.e.classList.remove('on', 'got')); snd('sum', { v: .9 });
    by.forEach((c, r) => {
      const cell = G.cells[G.order[r]], d = (n - 1 - r) * .055; c.trem = 0; c.tr = 0; c.flTo = 0; c.dark = 0; c.dimTo = 0; c.hot.go(0, 3, 1); c.cell = cell; if (c.ser) { c.ser.style.opacity = 1; c.ser.style.transform = ''; } c.on = true;
      tw(1e-3, null, null, d).then(() => {
        if (my !== seq) return; const face = Math.cos(c.ry.x) > 0; c.tz = 60 + (n - r); c.y.v -= 260 * U; c.rz.v += (cell.x > 0 ? 1 : -1) * 1.6; const hz = 1.75, z = .70; c.x.go(cell.x, hz, z); c.y.go(cell.y, hz, z); c.s.go(G.w * cell.k / c.w, hz, z); c.z.go(0, hz, .8); c.rz.go(0, 1.8, .55); c.rx.go(0, 1.8, .6); if (!face || c.ry.to !== TAU) { c.ry.x = ((c.ry.x % TAU) + TAU) % TAU; c.ry.go(c.ry.x > PI * 1.5 || !face ? TAU : c.ry.x < PI / 2 ? 0 : TAU, 1.9, .62); }
        c.gloss.go(.55, 2, 1); c.holo.go(c.k.k ? .34 + c.k.k * .10 : 0, 1.2, 1); c.edge.go(c.k.k > 1 ? .28 : 0, 1.4, 1); c.aura.go(c.k.k > 1 ? .16 : 0, 1.2, 1); snd('tick', { v: .5, r: STEP[Math.min(n - 1 - r, 6)] * .9, d: .2 }); if (!c.shown) c.onShow = () => { flash(c.x.x, c.y.x, -10, 150, c.k.a, .4, .6, 0); };
      });
    });
    sum.classList.remove('live'); tw(1e-3, null, null, .62).then(() => { if (my === seq) sum.classList.add('live'); }); // a quick double tap shouldn't open a card
    tw(1e-3, null, null, .05 * n + .42).then(() => { if (my !== seq) return; const c = by[0], p = c.cell; if (c.k.k) { sweep(c, .8, 0); ring(p.x, p.y, -4, 70, 190, c.k.a, .6, .7, { f: 0 }); sparks(p.x, p.y, 10, 22, c.k.a, 520, { l: .8 }); buzz(12); } by.slice(1).forEach((q, i) => sweep(q, .7, .08 + i * .06)); });
    sum.innerHTML = ''; const head = el('div', 'pfx-h', '<b>' + (o.title || 'Your pack') + '</b>'); sum.append(head); if (o.extras) o.extras({ sum, cards: by.map((c) => ({ q: c.q, cell: c.cell, w: G.w, h: G.h, c })), W, H, sold: (c) => sold(c.c || c), pause: (on) => { paused = on; last = 0; }, again, done: () => finish(false) });
    requestAnimationFrame(() => requestAnimationFrame(() => sum.classList.add('on'))); if (o.prefetch) o.prefetch();
  }
  function sold(c) { const p = c.cell; snd('coin', { v: .9 }); buzz(12); c.s.v -= 1.1; c.dimTo = .62; c.gone = true; c.holo.go(0, 3, 1); c.edge.go(0, 3, 1); c.aura.go(0, 3, 1); flash(p.x, p.y, 10, 130, [1, .82, .35], .45, .9); for (let i = 0; i < 26; i++) emit({ k: 2, x: p.x + rr(-30, 30), y: p.y + rr(-30, 30), z: 20, vx: rr(-150, 150), vy: rr(-420, -120), ay: 820, dr: .8, life: rr(.7, 1.3), s: rr(2.4, 4.6), w: 1, c: pickOf([hex('#ffd667'), hex('#fff1b8'), hex('#c98d17')]), r: rnd() * TAU, vr: rr(-9, 9), tu: rnd() * TAU, tv: rr(9, 18), fo: .25, q3: 1 }); }
  async function again(nx) { // straight into the next pack without leaving the room
    if (phase !== 'sum') return; phase = 'out'; const my = ++seq; sum.classList.remove('on', 'live'); snd('whoosh', { v: .7 }); cards.forEach((c, i) => { c.x.go(c.x.x + rr(-60, 60), 1.2, 1); c.y.go(H * .85, 1.9, 1); c.rz.go(rr(-.5, .5), 1.2, 1); c.y.v = -300; c.holo.go(0, 3, 1); c.aura.go(0, 3, 1); c.edge.go(0, 3, 1); });
    Object.assign(o, nx); const dr = dress(o.kind, o.season).catch(() => null); start(false); await Promise.all([wait(.34), dr]); if (my !== seq || dead) return; sum.innerHTML = ''; intro(false);
  }
  function finish(fail) {
    if (phase === 'end') return; phase = 'end'; ++seq; sum.classList.remove('on'); hint.classList.remove('on'); skipB.classList.remove('on'); if (!fail) snd('whoosh', { v: .5, r: .9 }); else if (pk.on && o.from && o.from.width) { const r = o.from; pk.x.go(r.left + r.width / 2 - W / 2, 2.4, 1); pk.y.go(r.top + r.height / 2 - H / 2, 2.4, 1); pk.s.go(r.width / PW, 2.4, 1); pk.open.go(0, 4, 1); pk.glow.go(0, 4, 1); }
    if (o.onLeave) o.onLeave(fail); cards.forEach((c, i) => { c.y.go(c.y.x + 90, 2, 1); c.s.go(c.s.x * .86, 2, 1); }); root.classList.add('bye'); tw(.3, null).then(() => close(fail)); setTimeout(() => close(fail), 700);
  }
  function close(fail, gone) { if (dead) return; dead = true; if (tearV) tearV.stop(); cancelAnimationFrame(raf); document.removeEventListener('keydown', onKey); removeEventListener('resize', onSize); root.remove(); B.size(1, 1, 1); F.size(1, 1, 1); if (o.onClose) o.onClose(fail, gone); }

  // ---------------------------------------------------------------- every frame
  let SH = {}, dprF = 2, dprB = .6, slowN = 0, slowT = 0;
  const dust = []; for (let i = 0; i < 34; i++) dust.push({ x: rnd() * 2 - 1, y: rnd() * 2 - 1, z: rnd() * 1.4 - .6, s: rnd(), p: rnd() * TAU });
  const N1 = (t, k) => Math.sin(t * 1.0 + k) * .5 + Math.sin(t * 2.31 + k * 1.7) * .3 + Math.sin(t * 4.7 + k * 2.9) * .2;
  function tick(rdt) {
    if (dead) return; if (!root.isConnected && started) return close(false, true);
    real += rdt; rate += (rateTo - rate) * (1 - Math.exp(-rdt * rateK)); let dt = rdt * rate; if (frz > 0) { frz -= rdt; dt *= .04; } T += dt;
    const live = tws; tws = []; for (const q of live) { if (q.dead) continue; const r = (T - q.t) / q.d; if (r < 0) { tws.push(q); continue; } if (q.fn) q.fn(q.ez(Math.min(1, r)), Math.min(1, r)); if (r >= 1) q.res(); else tws.push(q); }
    if (B.lost || F.lost) revive(); update(dt, rdt); render();
  }
  function update(dt, rdt) {
    // where the finger leans things
    const lean = ptr.on ? 1 : 0, nx = ptr.on ? clamp((ptr.x) / (W * .5), -1, 1) : 0, ny = ptr.on ? clamp((ptr.y - cy) / (H * .4), -1, 1) : 0; ptr.tx.go(nx, lean ? 3 : 1.5, lean ? .9 : .42); ptr.ty.go(ny, lean ? 3 : 1.5, lean ? .9 : .42); ptr.tx.step(rdt); ptr.ty.step(rdt);
    // camera
    cam.z.step(dt); cam.tr = Math.max(0, cam.tr - rdt * 1.75); const s2 = cam.tr * cam.tr; cam.v = [N1(real * 23, 1) * 22 * s2 * U, N1(real * 25, 5) * 22 * s2 * U, N1(real * 19, 9) * .035 * s2, cam.z.x]; { const [x, y, r, z] = cam.v, c = Math.cos(r) * z, s = Math.sin(r) * z; cam.M = [c, s, 0, 0, -s, c, 0, 0, 0, 0, z, 0, x, y, 0, 1]; }
    // room
    const kq = 1 - Math.exp(-dt * 5); amb.t = mix3(amb.t, amb.to, kq); amb.t2 = mix3(amb.t2, amb.to2, kq); ['amt', 'ray', 'prism', 'star', 'dark'].forEach((k) => amb[k].step(dt)); amb.spin += amb.sv * dt; amb.warp += (amb.warpTo - amb.warp) * (1 - Math.exp(-dt * 2.4)); if (amb.warp < .004 && !amb.warpTo) amb.warp = 0; amb.wp = ((amb.wp || 0) + dt * amb.warp) % 600;
    // pack
    if (pk.on) {
      ['x', 'y', 'z', 'rx', 'ry', 'rz', 's', 'open', 'glow', 'dent'].forEach((k) => pk[k].step(dt));
      const was = pk.tear; if (phase === 'tear') { const q = pk.to * NOTCH, fl = Math.floor(q), stick = pk.auto ? 0 : 1 - sat((pk.sp - .5) / 1.1), aim = pk.to >= 1 ? pk.to : lerp(pk.to, (fl + smooth(.5, .95, q - fl)) / NOTCH, stick); pk.tear += (aim - pk.tear) * (1 - Math.exp(-dt * lerp(26, 48, stick))); pk.tv = (pk.tear - was) / Math.max(dt, .004); pk.sp += (Math.max(0, pk.to - pk.tp) / Math.max(dt, .004) - pk.sp) * (1 - Math.exp(-dt * 14)); pk.tp = pk.to; pk.curl = lerp(24, 13, pk.tear); tearing(dt, was); if (pk.tear > .985) burst(); }
      if (phase === 'ready') { const q = (real * .28) % 1; pk.sweep = lerp(-2.2, 2.4, q); }
      const sw = pk.sway, tr = pk.trem, tilt = phase === 'ready' || phase === 'in' ? 1 : .55; pk.M = M(pk.x.x + (tr ? rr(-2, 2) * tr : 0), pk.y.x + Math.sin(real * 1.5) * 6 * sw, pk.z.x, pk.rx.x + Math.sin(real * 1.05 + 1) * .055 * sw - ptr.ty.x * .30 * tilt, pk.ry.x + Math.sin(real * .82) * .15 * sw + ptr.tx.x * .42 * tilt, pk.rz.x + Math.sin(real * .63 + 2) * .014 * sw + (tr ? rr(-.01, .01) * tr : 0), pk.s.x);
      if (pk.strip) { const s = pk.strip; s.t += dt; s.vy += 1350 * dt * U; s.vx *= Math.exp(-dt * .9); s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; s.rz += pk.dir * 3.4 * dt; s.rx -= 4.2 * dt; s.ry += 2.2 * dt; s.a = 1 - smooth(.55, 1.05, s.t); if (s.a <= 0) pk.strip.off = true; }
    }
    // cards
    for (const c of cards) {
      if (!c.on) continue; for (const k of SPR) c[k].step(dt); c.hud = phase === 'sum' ? 0 : c.out ? smooth(.72, .3, c.s.x) : 0; c.fl += (c.flTo - c.fl) * (1 - Math.exp(-dt * 4)); c.dim += ((c.dimTo || 0) - c.dim) * (1 - Math.exp(-dt * 6)); c.tr = c.i === cur || phase === 'sum' ? c.tr * Math.exp(-dt * .9) : 0;
      const t = real + c.ph, f = c.fl, act = c.i === cur && (phase === 'show' || phase === 'rev'), tl = act ? 1 : 0, j = c.trem;
      c.mx = M(c.x.x + (j ? rr(-2.4, 2.4) * j : 0), c.y.x + Math.sin(t * 1.35) * 4.5 * f * U + (j ? rr(-2.4, 2.4) * j : 0), c.z.x, c.rx.x + Math.sin(t * .93 + 1) * .05 * f - ptr.ty.x * .34 * tl, c.ry.x + Math.sin(t * .71) * .085 * f + ptr.tx.x * .46 * tl, c.rz.x + (j ? rr(-.012, .012) * j : 0) + (phase === 'sum' ? Math.sin(t * .8) * .006 : 0), c.s.x);
      const e = c.mx, nz = e[8] * -e[12] + e[9] * -e[13] + e[10] * (PER - e[14]); c.front = nz > 0; if (c.front && !c.shown) { c.shown = true; const q = c.onShow; c.onShow = null; if (q) q(); }
    }
    if (phase === 'show' && !next._t && real - showAt > 1.5) next.classList.add('on'); if (wx && phase === 'show') { wx.a += dt; while (wx.a > 1 / 60) { wx.a -= 1 / 60; wx.fn(); } }
    // particles
    for (let i = ps_.length - 1; i >= 0; i--) { const p = ps_[i]; p.t += dt; if (p.t >= p.life) { ps_[i] = ps_[ps_.length - 1]; ps_.pop(); continue; } const d = Math.exp(-p.dr * dt); p.vx = p.vx * d + p.ax * dt; p.vy = p.vy * d + p.ay * dt; p.vz *= d; if (p.k === 12) { p.tu += p.tv * dt; p.x += Math.sin(p.tu) * p.w * dt; } p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.r += p.vr * dt; if (p.k === 2) p.tu += p.tv * dt; }
    for (let i = lights.length - 1; i >= 0; i--) { const q = lights[i]; q.t += dt; if (q.t >= q.d) lights.splice(i, 1); }
  }
  // sparks, foil and noise off the point where it is giving way
  const NOTCH = 44; let notch = 0, tearN = 0, zipI = 0;
  function tearing(dt, was) {
    const sp = Math.abs(pk.tv), u = pk.dir > 0 ? pk.tear : 1 - pk.tear; if (tearV) { const k = sat((pk.sp - .10) / 2.3); tearV.set(.62 * Math.pow(k, .85), 1500 + 9500 * sat(pk.sp / 2.2), .86 + .34 * sat(pk.sp / 2.8)); }
    if (pk.tear > .995 || pk.tear < .004) return; const p = onPack(u, TV, 16), cols = foilCols(); tearN += (pk.tear - was) * 74; while (tearN > 1) { tearN--; flakes(p[0], p[1], p[2], 1, cols, 330, { dir: -PI / 2 + pk.dir * .5, fan: 1.8 }); if (rnd() < .75) sparks(p[0], p[1], p[2], 1, [1, .86, .55], 520, { dir: -PI / 2 + pk.dir * .7, fan: 1.6, l: .7 }); }
    pk.ry.v += pk.dir * sp * dt * 1.1; pk.rz.v += pk.dir * sp * dt * .35;
    const at = Math.floor(pk.tear * NOTCH + .08), n = at - notch; if (n > 0) { notch = at; const m = Math.min(n, 3), gap = Math.max(.012, Math.min(dt, .05) / m); for (let i = 0; i < m; i++) { zipI = (zipI + 1 + (rnd() * 4 | 0)) % 6; snd('zip' + (zipI + 1), { v: lerp(.95, .42, sat((pk.sp - .3) / 1.6)) * rr(.86, 1.06), r: lerp(.90, 1.24, pk.tear) * rr(.975, 1.025), d: i * gap, p: (u - .5) * .8 }); } buzz(5); if (pk.sp < 1) { flakes(p[0], p[1], p[2], 1, cols, 260, { dir: -PI / 2 + pk.dir * .4, fan: 1.6 }); pk.rz.v += pk.dir * .10; pk.dent.v += 1.2; } }
  }
  function render() {
    const lit = (l) => { SH = { uH: [W / 2, H / 2], uP: PER, uCam: cam.v, uT: real % 600 }; return l; };
    const drawP = (l, f) => { for (const p of ps_) { if (p.f !== f) continue; const u = p.t / p.life, a = p.a * Math.min(1, u / p.fi) * Math.min(1, (1 - u) / p.fo); if (a <= .003) continue;
      if (p.k === 1) { const v = Math.hypot(p.vx, p.vy), ln = p.s * 2.2 + v * .026, an = Math.atan2(p.vy, p.vx); l.sp(1, p.x - Math.cos(an) * ln * .5, p.y - Math.sin(an) * ln * .5, p.z, ln, p.s, an, p.c, a, 0, 0, p.q3); }
      else if (p.k === 2) { const ct = Math.cos(p.tu), cr = Math.cos(p.r), sr = Math.sin(p.r), w = p.s, h = p.s * p.w, b = Math.pow(Math.abs(Math.sin(p.tu + .6)), 3) * 1.5 + .12, hz = Math.sin(p.tu) * h; const q = [[-w, -h * ct, -hz], [w, -h * ct, -hz], [-w, h * ct, hz], [w, h * ct, hz]].map(([x, y, z]) => [p.x + cr * x - sr * y, p.y + sr * x + cr * y, p.z + z]); l.quad(2, q, p.c, a, b, 0, 1); }
      else if (p.k === 12) l.sp(12, p.x, p.y, p.z, p.s * 2.6, p.s * 2.6, 0, p.c, a * (.65 + .35 * Math.sin(p.tu * 3)), 0, 0, p.q3); else l.sp(p.k, p.x, p.y, p.z, p.s, p.s, p.r, p.c, a, p.q1, p.q2, p.q3); } };
    // behind the cards
    if (!B.lost) { lit(B); const g = B.gl; B.size(W, H, dprB); g.disable(g.DEPTH_TEST); g.disable(g.BLEND); const sy = -(cy + cam.v[1]) / H; B.prog('bg').set({ uRes: [B.cv.width, B.cv.height], uC: [cam.v[0] / H, phase === 'ready' || phase === 'in' || phase === 'tear' ? -py / H : sy], uTint: amb.t, uTint2: amb.t2, uT: real % 600, uAmt: amb.amt.x, uRay: Math.max(0, amb.ray.x), uPrism: Math.max(0, amb.prism.x), uStar: Math.max(0, amb.star.x), uDark: sat(amb.dark.x), uWarp: amb.warp, uWP: amb.wp || 0, uSpin: amb.spin, uFloor: 1 }).bind('uNoi', 'noise', 0); B.draw('quad'); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
      for (const d of dust) { const y = ((d.y - real * (.012 + d.s * .012)) % 2 + 3) % 2 - 1, x = d.x + Math.sin(real * .3 + d.p) * .05, z = d.z * 260, k = .35 + .65 * Math.sin(real * (.5 + d.s) + d.p) ** 2; B.sp(d.s > .8 ? 5 : 0, x * W * .62, y * H * .56, z, (d.s > .8 ? 7 : 2.2 + d.s * 2) * U, (d.s > .8 ? 7 : 2.2 + d.s * 2) * U, 0, mix3(amb.t, [1, .95, .85], .5), k * (d.s > .8 ? .10 : .42) * (1 - amb.dark.x * .9), 0, 0, .1); }
      for (const q of lights) if (!q.f) q.fn(B, q.t / q.d, q.t); drawP(B, 0); if (pk.on && pk.split) { if (B.sn) { B.flush(SH); } drawPack(B, -1, 1, pk.M, pk.fade); } B.flush(SH); }
    // the cards themselves
    for (const c of cards) place(c);
    // in front of them
    if (!F.lost) { lit(F); const g = F.gl; F.size(W, H, dprF); g.disable(g.DEPTH_TEST); g.clearColor(0, 0, 0, 0); g.clearDepth(1); g.depthMask(true); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
      const lc = cards.filter((c) => c.on && !c.away && (c.i === cur || c.out || phase === 'sum' || phase === 'burst' && c.i === 0)).sort((a, b) => a.tz - b.tz); for (const c of lc) { if (!c.dark && c.gloss.x + c.holo.x + c.edge.x + c.aura.x < .02 && Math.abs(Math.cos(c.ry.x)) > .99) continue; const fr = c.front, k = c.k, small = c.s.x < .6, pad = (c.aura.x > .02 || c.edge.x > .02) ? 56 : 4; F.prog('card').set(SH).set({ uCam: camV(1 - (c.hud || 0)), uM: c.mx, uS: [c.w, c.h], uPad: pad, uR: c.nu ? c.w * RAD : c.w * (small ? 16 / 118 : 16 / 250) * (small ? .92 : 1), uNew: c.nu ? (fr ? 1 : 0) : 0, uHeadOn: c.nu && c.hs && fr ? 1 : 0, uHB: [HEAD_BOX[0] + (c.pa || 0) * 11 / 288, HEAD_BOX[1] + (-(c.pb || 0) * 5 / 288) * .67, HEAD_BOX[2], HEAD_BOX[3]], uGloss: c.gloss.x * (small ? .5 : .8) * (1 - c.dim), uHolo: fr ? c.holo.x * (1 - c.dim) : c.gloss.x * .10, uKind: fr ? k.k : 4, uEdge: Math.max(0, c.edge.x), uSweep: c.sweep, uShade: phase === 'sum' ? .6 : 1, uAura: Math.max(0, c.aura.x), uHot: Math.max(0, c.hot.x), uNight: c.dark || 0, uC: k.a, uC2: k.b }).bind('uNoi', 'noise', 0); if (c.nu && c.hs) F.bind('uHead', 'hd' + c.i, 1); F.draw('quad'); if (c.tr > .03) trail(c); }
      F.flush(SH); if (pk.on) { g.enable(g.DEPTH_TEST); g.depthFunc(g.LEQUAL); if (!pk.split) drawPack(F, -1, 1, pk.M, pk.fade); drawPack(F, 1, 1, pk.M, pk.fade); if (pk.strip) { const s = pk.strip; if (!s.off) drawPack(F, 1, 2, mm([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, s.x, s.y, s.z, 1], stripM(s)), s.a); } else drawPack(F, 1, 2, pk.M, 1); g.disable(g.DEPTH_TEST); if (phase === 'tear' || phase === 'ready') packLight(F); }
      for (const q of lights) if (q.f) q.fn(F, q.t / q.d, q.t); drawP(F, 1); F.flush(SH); }
  }
  // the strip tumbles around its own middle, not the pack's
  const stripM = (s) => { const c = mulPt(s.m, pk.dir * PW * .1, (TV * .4 - .5) * PH, 10), a = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -c[0], -c[1], -c[2], 1]; return mm(M(c[0], c[1], c[2], s.rx, s.ry, s.rz, 1), mm(a, s.m)); };
  function packLight(l) {
    if (phase === 'ready') { // a bead of light runs along the line to tear
      const u = (real * .55) % 1.5; if (u < 1) { const p = onPack(u, TV, 14), k = Math.sin(PI * u); l.sp(13, p[0], p[1], p[2], 78 * ps, 7, pk.rz.x, [1, .93, .75], k * .9, 0, 0, .15); l.sp(0, p[0], p[1], p[2], 22 * ps, 22 * ps, 0, [1, .86, .55], k * .8, 1, 0, .15); } return; }
    const u = pk.dir > 0 ? pk.tear : 1 - pk.tear, p = onPack(clamp(u, 0, 1), TV, 18), k = sat(pk.tear * 9), f = .8 + .2 * Math.sin(real * 47); l.sp(0, p[0], p[1], p[2], 62 * ps, 62 * ps, 0, pk.gc, k * .95 * f, 1, 0, .2); l.sp(4, p[0], p[1], p[2], 40 * ps, 40 * ps, real * 2, [1, .95, .8], k * f * .8, 0, 0, .15);
    for (let i = 0; i < 6; i++) { const a = (i + .5) / 6 * pk.tear, w = pk.dir > 0 ? a : 1 - a, q = onPack(w, TV, -4); const hh = (74 + 30 * Math.sin(i * 2.4)) * ps, an = (w - .5) * .9; l.sp(7, q[0] + Math.sin(an) * hh, q[1] - Math.cos(an) * hh, q[2], 34 * ps, -hh, an, pk.gc, k * .42 * (.7 + .3 * Math.sin(real * 3 + i * 2)), i * .31, 0, .12); } }
  // light smeared behind the edges of a card that is turning fast
  function trail(c) {
    const w = Math.abs(c.ry.v) + Math.abs((c.lr == null ? 0 : c.ry.x - c.lr) * 60); c.lr = c.ry.x; const a = sat((w - 3) / 14) * c.tr; if (a < .02) return; const col = c.k.k === 3 ? hsv(real * .8 % 1, .6, 1) : c.k.a;
    [1, -1].forEach((sd) => { const N = 7; let p0 = null; for (let j = 0; j <= N; j++) { const an = c.ry.x - j * .085, m = M(c.x.x, c.y.x, c.z.x, c.rx.x, an, c.rz.x, c.s.x), t = mulPt(m, sd * c.w * .5, -c.h * .5, 0), b = mulPt(m, sd * c.w * .5, c.h * .5, 0); if (p0) F.quad(11, [p0[0], t, p0[1], b], col, a * (1 - j / N) * .55, 0, 0, .1, [[(j - 1) / N, -1], [j / N, -1], [(j - 1) / N, 1], [j / N, 1]]); p0 = [t, b]; } }); }
  const camV = (k) => [cam.v[0] * k, cam.v[1] * k, cam.v[2] * k, 1 + (cam.v[3] - 1) * k], camAt = (k) => { const [x, y, r, z] = camV(k), c = Math.cos(r) * z, s = Math.sin(r) * z; return [c, s, 0, 0, -s, c, 0, 0, 0, 0, z, 0, x, y, 0, 1]; };
  function place(c) {
    const set = (e, q, z, op) => { const s = 'perspective(' + PER + 'px) ' + cssM(q); if (e._t !== s) { e.style.transform = s; e._t = s; } if (e._z !== z) { e.style.zIndex = z; e._z = z; } const a = op > .996 ? 1 : f4(op); if (e._o !== a) { e.style.opacity = a; e._o = a; } };
    if (c.away) { [c.f, c.b, c.m].forEach((e) => { if (e._o !== 0) { e.style.opacity = 0; e._o = 0; } }); return; }
    if (!c.on) { if (pk.on && pk.M && !pk.split) { const k = PW * .93 / c.w, q = mm(mm(cam.M, pk.M), [k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1, 0, 0, 15, -6, 1]); set(c.f, q, 1, 1); set(c.m, q, 2, 1); set(c.b, q, 3, 1); c.vis = 1; } else if (c.vis !== 0) { c.vis = 0; [c.f, c.b, c.m].forEach((e) => { e.style.opacity = 0; e._o = 0; }); } return; }
    const m = mm(c.hud > .001 ? camAt(1 - c.hud) : cam.M, c.mx), small = smooth(.66, .52, c.s.x), fr = c.front, sc = (k) => [m[0] * k, m[1] * k, m[2] * k, m[3] * k, m[4] * k, m[5] * k, m[6] * k, m[7] * k, m[8], m[9], m[10], m[11], m[12], m[13], m[14], m[15]], turn = (q) => { const r = q.slice(); r[0] = -r[0]; r[1] = -r[1]; r[2] = -r[2]; r[3] = -r[3]; return r; };
    if (c.par && fr && c.i === cur && small < .5) { const a = c.pa = clamp(Math.sin(c.ry.x + ptr.tx.x * .46), -.6, .6), b = c.pb = clamp(Math.sin(c.rx.x - ptr.ty.x * .34), -.6, .6), k = c.w / 288, sT = (e, s) => { if (e && e._t !== s) { e.style.transform = s; e._t = s; } }; c.par[0].forEach((e, i) => sT(e, 'translate3d(' + f4(-a * (i ? 11 : 15) * k) + 'px,' + f4(b * (i ? 8 : 11) * k) + 'px,0) scale(1.09)')); sT(c.par[1], 'translate3d(' + f4(-a * 4 * k) + 'px,' + f4(b * 3 * k) + 'px,0)'); sT(c.par[2], 'translate3d(' + f4(a * 11 * k) + 'px,' + f4(-b * 5 * k + 1.5) + 'px,0) scale(1.03)'); }
    c.vis = 1; const gone = small > .995 && fr; if (gone !== !!c.lite) { c.lite = gone; c.f.style.visibility = c.b.style.visibility = gone ? 'hidden' : 'visible'; } const z = c.tz * 4, dim = 1 - c.dim * .72; if (fr) { set(c.f, m, z + 2, 1); set(c.b, sc(.97), z, small > .5 ? 0 : 1); set(c.m, sc(c.w / c.gw), z + 3, small); } else { set(c.b, turn(m), z + 2, 1); set(c.f, turn(sc(.97)), z, 1); set(c.m, turn(sc(c.w / c.gw * .96)), z - 1, 0); }
    if (c._d !== dim) { c._d = dim; const v = dim > .995 ? '' : 'brightness(' + f4(dim) + ') saturate(' + f4(lerp(.2, 1, dim)) + ')'; c.m.style.filter = v; c.f.style.filter = v; }
  }
  // Slow phone? Trade a little sharpness for a steady frame rate, once or twice at most.
  let slowQ = 0; function pace(d) { if (d > .1) return; slowT += d; slowQ += d * d; if (++slowN >= 45) { const a = slowT / slowN, sd = Math.sqrt(Math.max(0, slowQ / slowN - a * a)); if (a > 1 / 47 && !(a > .031 && a < .0355 && sd < .004) && dprF > 1.2) { dprF = Math.max(1.2, dprF - .4); dprB = Math.max(.4, dprB - .12); } slowN = slowT = slowQ = 0; } }
  function loop(now) { if (dead) return; raf = requestAnimationFrame(loop); if (paused && phase === 'sum') { if (!root.isConnected) close(false, true); return; } const d = last ? (now - last) / 1000 : 1 / 60; last = now; pace(d); tick(Math.min(.05, Math.max(d, 1e-3))); }
  const onSize = () => { const w0 = W, h0 = H; measure(); if (w0 === W && h0 === H) return; if (phase === 'ready' || phase === 'in') { pk.x.go(0); pk.y.go(py); pk.s.go(ps); } if (phase === 'sum' && cards.length) summary(false); else if (cards.length) { slots.forEach((s, i) => { s.y = H / 2 - sB - 18 - s.w * .745; s.e.style.transform = 'translate(' + s.x + 'px,' + s.y + 'px)'; }); cards.forEach((c, i) => { if (!c.on) return; if (c.out) c.y.go(slots[i].y); else c.y.go(cy); }); } };
  addEventListener('resize', onSize);

  // ---------------------------------------------------------------- go
  let started = false;
  function start(first) { // ask for the cards right away; they are ready long before the wrapper is off
    dealt = false; ready = o.deal().then(async (list) => { if (dead) return; const mk = () => { cards = build(list); best = list.reduce((a, q) => (RANK.indexOf(q.t) > RANK.indexOf(a) ? q.t : a), 'c'); cur = -1; }; if (!first) await wait(.36); mk(); await Promise.race([Promise.all([...box.querySelectorAll('img')].map((i) => (i.decode ? i.decode().catch(() => {}) : 0))), new Promise((r) => setTimeout(r, 1800))]); if (o.pictures) o.pictures(box); dealt = true; }).catch((e) => { if (o.onError) o.onError(e); finish(true); });
  }
  document.body.append(root); measure(); dprF = Math.min(devicePixelRatio || 1, 2); started = true; root.classList.add('go'); start(true); intro(true);
  if (!o.manual) raf = requestAnimationFrame(loop);
  return { root, tick, get phase() { return phase; }, get T() { return T; }, get real() { return real; }, advance: () => advance(0), tear: () => { pk.dir = 1; startTear(); autoTear(.58); }, skip: () => summary(true), again, get dealt() { return dealt; }, finish: () => finish(false), close, pk, cam, amb, get cards() { return cards; }, ps_, drag(x0, x1, u) { } };
}
// ---- holding one card: it lifts off the page, you turn it with a finger, and it goes back where it came from ----
// The room behind whatever you're holding: one for cards and medals alike.
function backLayer() { if (KIT.room && !KIT.room.lost) return KIT.room; KIT.noise = KIT.noise || noiseTex(); const b = new Layer(false, { bg: [BG_VS, BG_FS], spr: [SPR_VS, SPR_FS] }); b.tex('noise', KIT.noise, { wrap: 1 }); return KIT.room = b; }
function layers2() { if (KIT.lay2 && !KIT.lay2.b.lost && !KIT.lay2.f.lost) return KIT.lay2; const b = backLayer(), f = new Layer(true); f.tex('noise', KIT.noise, { wrap: 1 }); f.tex('none', { d: new Uint8Array([0, 0, 0, 0]), w: 1, h: 1 }, { flat: 1 }); return KIT.lay2 = { b, f }; }
// A player's cut-out, so the foil can shine behind him and not on him.
function headTex(l, name, elm, done) { const i = elm && elm.querySelector('.cx-hd,.cp-tl'); if (!i) return; const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { try { l.tex(name, im, { flat: 1 }); done(name); } catch (e) {} }; im.src = i.currentSrc || i.src; }
const HEAD_BOX = [-.015, .132, 1.03, .502], RAD = .0573; // where the player stands on the card, and its corners, as shares of its size

function showCard(o) {
  const root = el('div', 'pfx pfv'); root.id = 'mlbig'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', o.label || 'Card');
  let L = layers2(), B = L.b, F = L.f; const box = el('div', 'pfx-cards'), ui = el('div', 'pfx-ui'), foot = el('div', 'pfv-ft'), x = el('button', 'pfv-x', '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>'), tip = el('div', 'pfv-tip', 'Tap to flip · drag to turn'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); ui.append(tip, foot, x); root.append(B.cv, box, F.cv, ui); if (o.foot) foot.append(o.foot);
  const fr = el('div', 'pfx-face f'), bk = el('div', 'pfx-face k'); fr.innerHTML = o.front; bk.innerHTML = o.back; box.append(bk, fr); document.body.append(root);
  const t = TIER[o.t] || TIER.c, A = o.audio || {}, buzz = (m) => { try { o.buzz && o.buzz(m); } catch (e) {} };
  let W = 390, H = 844, w = 300, h = 447, cy = 0, sT = 0, sB = 0;
  const measure = () => { const r = root.getBoundingClientRect(); W = r.width || innerWidth; H = r.height || innerHeight; const cs = getComputedStyle(ui); sT = parseFloat(cs.paddingTop) || 0; sB = parseFloat(cs.paddingBottom) || 0; const fh = foot.offsetHeight || 0, top = sT + 58, bot = sB + fh + 52; w = Math.round(Math.max(150, Math.min(W * .82, (H - top - bot) / 1.4896, 430))); h = Math.round(w * 1.4896); cy = Math.round((top - bot) / 2); [fr, bk].forEach((e) => { e.style.cssText += ';width:' + w + 'px;height:' + h + 'px;margin:' + -h / 2 + 'px 0 0 ' + -w / 2 + 'px'; const k = e.firstElementChild; if (k) k.style.setProperty('--w', w + 'px'); }); tip.style.top = Math.round(H / 2 + cy + h / 2 + 16) + 'px'; };
  measure(); let hd = 0; headTex(F, 'head', fr, () => { hd = 1; });
  // where the picture in front stands on the card: the player on most, the logo on a team card
  const hb = (() => { const e = fr.querySelector('.cp-tl'); return e && e.offsetWidth ? [e.offsetLeft / w, e.offsetTop / h, e.offsetWidth / w, e.offsetHeight / h] : HEAD_BOX; })(), crest = !!fr.querySelector('.cp');
  const S = (v, hz, z) => new Spring(v, hz, z), p = { x: S(0, 1.7, .8), y: S(0, 1.7, .78), z: S(0, 1.8, .7), s: S(1, 1.8, .8), rx: S(0, 1.7, .55), ry: S(0, 1.6, .58), rz: S(0, 1.8, .6), gloss: S(0, 2, 1), holo: S(0, 1.4, 1), edge: S(0, 2, 1), aura: S(0, 1.6, 1), amt: S(0, 1.8, 1), ray: S(0, 1.6, 1), dim: S(0, 2.6, 1) };
  const fx = o.from; let real = 0, last = 0, raf = 0, dead = false, out = false, face = 0, sweep = -9, sw0 = -1, moved = false, started = false;
  const at = (r) => ({ x: r.left + r.width / 2 - W / 2, y: r.top + r.height / 2 - H / 2, s: r.width / w });
  if (fx && fx.width) { const a = at(fx); p.x.set(a.x); p.y.set(a.y); p.s.set(a.s); p.z.v = 700; p.ry.v = a.x < 0 ? 3.4 : -3.4; p.rz.v = a.x < 0 ? -.8 : .8; } else { p.s.set(.7); p.y.set(80); p.ry.set(-.8); }
  const grand = !!o.grand, sparks = []; let boom = -1; if (grand) { p.x.set(0); p.y.set(H * .36); p.s.set(.10); p.ry.set(-TAU * 1.5); p.rz.set(-.5); p.x.v = p.rz.v = p.ry.v = 0; p.z.v = 0; }
  p.x.go(0); p.y.go(cy); p.s.go(1); p.z.go(0); p.ry.go(0); if (grand) { p.s.go(1, 1.15, .74); p.y.go(cy, 1.15, .8); p.ry.go(0, .72, .9); p.rz.go(0, 1, .7); } p.gloss.go(1); p.dim.go(1); setTimeout(() => { if (!out) { p.holo.go(t.k ? .62 + t.k * .13 : 0); p.edge.go(t.k > 1 ? .5 : t.k ? .3 : 0); p.aura.go([0, .16, .42, .5, .6][t.k]); p.amt.go([.07, .22, .26, .2, .07][t.k]); p.ray.go([.05, .24, .4, .5, .42][t.k]); sw0 = real; } }, grand ? 620 : 260);
  const busOf = (c) => { if (KIT.bus && KIT.bus.context === c) return KIT.bus; const g = c.createGain(); g.connect(c.destination); return KIT.bus = g; };
  const snd = (n, v, r) => { try { if (A.off && A.off()) return; const c = A.ctx && A.ctx(), b = KIT.snd[n]; if (!c || !b || !b.buf) return; const q = c.createBufferSource(), g = c.createGain(); q.buffer = b.buf; q.playbackRate.value = r || 1; g.gain.value = v * .9; q.connect(g); g.connect(busOf(c)); q.start(0, b.lead); A.used && A.used(b.buf.duration); } catch (e) {} };
  snd('whoosh', .5, grand ? .8 : 1.1); if (grand) { snd('coin', .5); setTimeout(() => { if (out || dead) return; boom = real; snd('stamp', .75); snd('l_hit', .28); buzz([12, 40, 18]); for (let i = 0; i < 64; i++) { const an = rnd() * TAU, v = 240 + rnd() * 620; sparks.push([Math.cos(an) * w * .36, cy + Math.sin(an) * h * .38, Math.cos(an) * v, Math.sin(an) * v - 160, .7 + rnd() * .9, rnd()]); } }, 560); } requestAnimationFrame(() => root.classList.add('go'));

  // ---- the finger ----
  const P = { on: false, id: 0 }; const cos = (a) => Math.cos(a) >= 0;
  root.addEventListener('pointerdown', (e) => { if (e.target.closest('button,a,.pfv-ft') || P.on || out) return; Object.assign(P, { on: true, id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: real, lt: real, vx: 0, vy: 0, ry: p.ry.x, rx: p.rx.x, mv: 0, pull: 0 }); try { root.setPointerCapture(e.pointerId); } catch (_) {} buzz(5); });
  root.addEventListener('pointermove', (e) => { if (!P.on || e.pointerId !== P.id) return; const d = Math.max(1 / 240, real - P.lt); P.vx = lerp(P.vx, (e.clientX - P.x) / d, .45); P.vy = lerp(P.vy, (e.clientY - P.y) / d, .45); P.lt = real; P.x = e.clientX; P.y = e.clientY; const dx = P.x - P.sx, dy = P.y - P.sy; P.mv = Math.max(P.mv, Math.hypot(dx, dy)); if (P.mv < 7) return; moved = true; tip.classList.remove('on');
    if (P.pull || (dy > 26 && Math.abs(dx) < dy * .5 && P.mv < 60)) { P.pull = 1; p.y.go(cy + dy, 5, 1); p.x.go(dx, 5, 1); p.s.go(1 - Math.min(.35, Math.max(0, dy) / H * .7), 5, 1); p.dim.go(1 - Math.min(.8, Math.max(0, dy) / H * 1.6), 6, 1); return; }
    p.ry.go(P.ry + dx * (PI / (W * .58)), 6, 1); p.rx.go(P.rx * .4 - clamp(dy / H * 1.9, -.62, .62), 5, 1); });
  const up = (e) => { if (!P.on || e.pointerId !== P.id) return; P.on = false; if (P.pull) { if (P.y - P.sy > 110 || P.vy > 700) return leave(); P.pull = 0; p.y.go(cy, 1.9, .7); p.x.go(0, 1.9, .7); p.s.go(1, 1.9, .7); p.dim.go(1); return; }
    if (P.mv < 9 && real - P.t < .45) { if (!e.target.closest || true) flip(P.x > W / 2 ? 1 : -1); return; } const throwTo = p.ry.x + clamp(P.vx, -2600, 2600) * (PI / (W * .58)) * .16, n = Math.round(throwTo / PI); if (n !== Math.round(P.ry / PI)) { snd('flip' + (1 + (rnd() * 3 | 0)), .6); buzz(6); } p.ry.go(n * PI, 1.55, .52); p.rx.go(0, 1.6, .5); face = Math.abs(n) % 2; said(); };
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', (e) => { if (e.pointerId === P.id && P.on) { P.on = false; P.pull = 0; p.ry.go(Math.round(p.ry.x / PI) * PI, 1.6, .6); p.rx.go(0); p.y.go(cy); p.x.go(0); p.s.go(1); p.dim.go(1); } });
  root.addEventListener('touchmove', (e) => { if (!(e.target.closest && e.target.closest('.pfv-ft'))) e.preventDefault(); }, { passive: false });
  function flip(d) { moved = true; tip.classList.remove('on'); const n = Math.round(p.ry.to / PI) + d; snd('flip' + (1 + (rnd() * 3 | 0)), .7); buzz(8); p.ry.go(n * PI, 1.7, .56); p.z.v += 1300; p.rx.v += (rnd() - .5) * 1.2; face = Math.abs(n) % 2; said(); }
  const said = () => { root.dataset.face = face ? 'back' : 'front'; if (o.onFace) o.onFace(face); };
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); leave(); } else if ((e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !(e.target.closest && e.target.closest('button'))) { e.preventDefault(); flip(e.key === 'ArrowLeft' ? -1 : 1); } };
  document.addEventListener('keydown', key); x.onclick = () => leave();
  function leave(fast) { if (out) return; out = true; fr.style.opacity = bk.style.opacity = 1; if (o.onLeave) o.onLeave(); const r = !fast && o.back0 ? o.back0() : null; root.classList.add('bye2'); p.holo.go(0, 4, 1); p.aura.go(0, 4, 1); p.edge.go(0, 4, 1); p.gloss.go(0, 3, 1); p.dim.go(0, 2.6, 1); p.ry.go(Math.round(p.ry.x / TAU) * TAU, 2.6, .9); p.rx.go(0, 3, 1); snd('whoosh', .35, .95); if (r && r.width && r.bottom > 0 && r.top < H) { const a = at(r); p.x.go(a.x, 2.5, .92); p.y.go(a.y, 2.5, .92); p.s.go(a.s, 2.6, .95); setTimeout(() => close(), 330); } else { p.y.go(p.y.x + 60, 2, 1); p.s.go(.82, 2.4, 1); fr.style.transition = bk.style.transition = 'opacity .2s'; fr.style.opacity = bk.style.opacity = 0; setTimeout(() => close(), 230); } }
  function close(gone) { if (dead) return; dead = true; cancelAnimationFrame(raf); document.removeEventListener('keydown', key); removeEventListener('resize', onSize); root.remove(); B.size(1, 1, 1); F.size(1, 1, 1); if (o.onClose) o.onClose(gone); }
  const onSize = () => { measure(); if (!out) { p.y.go(cy); p.x.go(0); p.s.go(1); } }; addEventListener('resize', onSize);

  // ---- every frame ----
  const par = { art: [...fr.querySelectorAll('.cx-art>*')], big: fr.querySelector('.cx-big'), lg: fr.querySelector('.cx-lg'), hd: fr.querySelector('.cx-hd,.cp-tl') }, dep = par.art.map((e, i) => (e.classList.contains('cp-no') ? [-3, -2, 1] : [i ? 11 : 15, i ? 8 : 11, 1.09])), dust = []; for (let i = 0; i < 26; i++) dust.push([rnd() * 2 - 1, rnd() * 2 - 1, rnd(), rnd() * TAU]);
  const setT = (e, s) => { if (e && e._t !== s) { e.style.transform = s; e._t = s; } }, setO = (e, v) => { if (e._o !== v) { e._o = v; e.style.opacity = v; } }; let dprF = Math.min(devicePixelRatio || 1, 2), slowN = 0, slowT = 0;
  // A browser draws a moving layer at the size it first saw it. So the card is shown to it full size, all but invisible, for a moment before it starts out small.
  let warm = 3;
  function tick(dt) {
    if (dead) return; if (started && !root.isConnected) return close(true); if (warm > 0) { warm--; [fr, bk].forEach((e, i) => { e.style.transform = 'perspective(' + PER + 'px) translate3d(0,0,0)'; e.style.opacity = .011; e.style.zIndex = 2 - i; }); if (!warm) { fr.style.opacity = bk.style.opacity = 1; fr._t = bk._t = ''; if (o.onStart) o.onStart(); } else return; } real += dt; for (const k in p) p[k].step(dt);
    if (sw0 >= 0) { const u = (real - sw0) / .95; sweep = u < 1 ? lerp(-1.8, 1.9, E.io2(u)) : -9; if (u > 5.5) sw0 = real; }
    const idle = P.on || out ? 0 : 1, ry = p.ry.x + Math.sin(real * .75) * .11 * idle, rx = p.rx.x + Math.sin(real * .95 + 1) * .055 * idle, m = M(p.x.x, p.y.x + Math.sin(real * 1.3) * 4 * idle, p.z.x, rx, ry, p.rz.x, p.s.x), nz = m[8] * -m[12] + m[9] * -m[13] + m[10] * (PER - m[14]), front = nz > 0, turn = (q) => { const r = q.slice(); r[0] = -r[0]; r[1] = -r[1]; r[2] = -r[2]; r[3] = -r[3]; return r; }, sc = (q, k) => q.map((v, i) => (i < 8 ? v * k : v));
    // Its back is for reading: no light sweeps over that side (it comes back a moment after the card is turned around again).
    if (!front) { sweep = -9; if (sw0 >= 0) sw0 = real - 3.4; }
    // and the side you don't see is all but gone while the card is turned well to the other one, so it can't show through
    if (!out) { const seen = Math.abs(nz) / ((Math.hypot(m[8], m[9], m[10]) * Math.hypot(m[12], m[13], PER - m[14])) || 1), hid = seen > .4 ? .004 : 1; setO(fr, front ? 1 : hid); setO(bk, front ? hid : 1); }
    const css = (q) => 'perspective(' + PER + 'px) ' + cssM(q); setT(fr, css(front ? m : turn(sc(m, .97)))); setT(bk, css(front ? sc(m, .97) : turn(m))); if (tick.f !== front) { tick.f = front; fr.style.zIndex = front ? 3 : 1; bk.style.zIndex = front ? 1 : 3; if (started && !out) buzz(5); }
    // the picture has depth: the field sits back, the player stands forward
    const a = clamp(Math.sin(ry), -.6, .6), b = clamp(Math.sin(rx), -.6, .6), k = w / 288, live = front && p.s.x > .5; if (live) { par.art.forEach((e, i) => setT(e, 'translate3d(' + f4(-a * dep[i][0] * k) + 'px,' + f4(b * dep[i][1] * k) + 'px,0) scale(' + dep[i][2] + ')')); setT(par.big, 'translate3d(' + f4(-a * 4 * k) + 'px,' + f4(b * 3 * k) + 'px,0)'); setT(par.lg, 'translate3d(' + f4(a * 5 * k) + 'px,' + f4(-b * 4 * k) + 'px,0)'); setT(par.hd, 'translate3d(' + f4(a * 11 * k) + 'px,' + f4(-b * 5 * k + 1.5) + 'px,0) scale(1.03)'); }
    B.cv.style.opacity = f4(sat(p.dim.x)); const U = { uH: [W / 2, H / 2], uP: PER, uCam: [0, 0, 0, 1], uT: real % 600 };
    if (!B.lost) { const g = B.gl; B.size(W, H, .55); g.disable(g.DEPTH_TEST); g.disable(g.BLEND); B.prog('bg').set({ uRes: [B.cv.width, B.cv.height], uC: [0, -cy / H], uTint: t.k ? t.a : TC.a, uTint2: mix3(t.a, [0, 0, 0], .45), uT: real % 600, uAmt: p.amt.x, uRay: Math.max(0, p.ray.x), uPrism: o.t === 'm' ? .45 : 0, uStar: o.t === 'u' ? .8 : 0, uDark: 0, uWarp: 0, uWP: 0, uSpin: real * .014, uFloor: 1 }).bind('uNoi', 'noise', 0); B.draw('quad'); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); for (const d of dust) { const yy = ((d[1] - real * (.012 + d[2] * .012)) % 2 + 3) % 2 - 1; B.sp(d[2] > .8 ? 5 : 0, d[0] * W * .6, yy * H * .56, 0, (d[2] > .8 ? 7 : 2.4 + d[2] * 2), (d[2] > .8 ? 7 : 2.4 + d[2] * 2), 0, mix3(t.a, [1, .95, .85], .5), (.35 + .65 * Math.sin(real * (.5 + d[2]) + d[3]) ** 2) * (d[2] > .8 ? .10 : .4), 0, 0, .1); } if (boom >= 0) { const u = real - boom; if (u < 1.8) { B.sp(3, 0, cy, 0, w * (1.2 + E.out3(sat(u / .5)) * 1.9), w * (1.2 + E.out3(sat(u / .5)) * 1.9), 0, mix3(t.a, [1, 1, 1], .5), .9 * (1 - sat(u / .5)) ** 2, .16, 0, .15); for (const s of sparks) { const f = 1 - u / s[4]; if (f <= 0) continue; const q = (1 - Math.exp(-u * 2.6)) / 2.6; B.sp(12, s[0] + s[2] * q, s[1] + s[3] * q + 260 * u * u, 0, (5 + s[5] * 9) * (.4 + f * .6), (5 + s[5] * 9) * (.4 + f * .6), 0, mix3(t.a, [1, .95, .8], .35 + s[5] * .5), f * 1.1, 0, 0, .1); } } } if (p.z.x > -400) B.sp(14, p.x.x + 6, p.y.x + 22 * p.s.x, -10, w * .72 * p.s.x, h * .66 * p.s.x, 0, [0, 0, 0], .75, .8); B.flush(U); }
    if (!F.lost) { const g = F.gl; F.size(W, H, dprF); g.disable(g.DEPTH_TEST); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); F.prog('card').set(U).set({ uM: m, uS: [w, h], uPad: 60, uR: w * RAD, uGloss: p.gloss.x * .8, uHolo: front ? p.holo.x : 0, uKind: t.k, uEdge: p.edge.x, uSweep: sweep, uShade: 1, uAura: p.aura.x, uHot: 0, uNight: 0, uC: t.a, uC2: t.b, uNew: front ? (crest ? 3 : 1) : 2, uHeadOn: hd && front ? 1 : 0, uHB: [hb[0] + (a * 11 * k) / w, hb[1] + (-b * 5 * k + 1.5) / h, hb[2], hb[3]] }).bind('uNoi', 'noise', 0).bind('uHead', hd ? 'head' : 'none', 1); F.draw('quad'); }
  }
  function loop(now) { if (dead) return; raf = requestAnimationFrame(loop); const d = last ? (now - last) / 1000 : 1 / 60; last = now; if (d < .1) { slowT += d; if (++slowN >= 45) { const a = slowT / slowN; if (a > 1 / 47 && !(a > .031 && a < .0355) && dprF > 1.2) dprF = Math.max(1.2, dprF - .4); slowN = slowT = 0; } } tick(Math.min(.05, Math.max(d, 1e-3))); }
  setTimeout(() => { if (!moved && !out) tip.classList.add('on'); }, 1100); tick(1 / 60); started = true; if (!o.manual) raf = requestAnimationFrame(loop);
  return { root, tick, leave, close, flip, foot, measure: onSize, p, get face() { return face; } };
}
// ---- achievements: the medals on the page, one held in your hand, and the moment you earn it ----
function medLayers() { if (KIT.med && !KIT.med.b.lost && !KIT.med.f.lost) return KIT.med; const b = backLayer(), f = new MedalLayer(true); f.tex('noise', KIT.noise, { wrap: 1 }); return KIT.med = { b, f }; }

// The medals on the page. Each is its own little canvas; one shared engine draws whichever are moving, a sheet at a time.
// They turn to face you as they come into view, lean with the page as it scrolls, and catch the light now and then.
function gridLayer() { return KIT.grid && !KIT.grid.lost ? KIT.grid : (KIT.grid = new MedalLayer(false)); }
function medalGrid(o) {
  const G = gridLayer().cut(); const gl = G.gl, dpr = Math.min(devicePixelRatio || 1, 2.5), D = 900, items = [];
  let raf = 0, last = 0, dead = false, box = null, sy = 0, vel = 0, idle = 0, sweepT = 0, fresh = 0, freshAt = 0, nF = 0, tF = 0, lite = false, clock = 0, paused = false; const now = () => performance.now() / 1000;
  const io = new IntersectionObserver((es) => { es.forEach((e) => { const m = e.target._m; if (!m) return; m.vis = e.isIntersecting; if (m.vis && !m.seen) { m.seen = true; const t = now(); if (t - freshAt > .25) { fresh = 0; } freshAt = t; m.at = t + (o.delay || 0) + Math.min(fresh++, 14) * .042; } }); kick(); }, { root: o.root || null, rootMargin: '30px 0px' });
  function add(q) { const S = q.size, m = { q, S, px: Math.round(S * dpr), t: q.t, e: q.e, on: q.on !== false, ry: new Spring(q.on !== false ? -3.3 : -1.25, q.on !== false ? .95 : 1.5, q.on !== false ? .60 : .74), rx: new Spring(q.on !== false ? .5 : .2, 1.5, .5), s: new Spring(q.on !== false ? .45 : .8, 1.7, .62), a: 0, sw: -1, at: 0, vis: false, seen: false, dirty: true, tilt: ((items.length * 7) % 5 - 2) * .02 }; q.cv.width = q.cv.height = m.px; q.cv._m = m; m.g = q.cv.getContext('2d'); if (o.still) { m.ry.set(-.16 + m.tilt); m.rx.set(.07); m.s.set(1); m.a = 1; m.seen = true; m.at = 0; } items.push(m); io.observe(q.cv); }
  const big = () => { const z = Math.max(1024, 2 * items.reduce((a, m) => Math.max(a, m.px), 0)); if (G.cv.width < z || G.cv.height < z) G.size(z, z, 1); }; o.items.forEach(add); big();
  function paint(L) { // pack them onto the shared sheet row by row, draw, and copy each to its place
    const Z = G.cv.width; let x = 0, y = 0, row = 0, P = []; const out = () => { if (!P.length) return; P.forEach((c) => G.pic(c[0].e)); gl.viewport(0, 0, Z, Z); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
      P.forEach(([m, X, Y]) => { gl.viewport(X, Z - Y - m.px, m.px, m.px); G.medal({ t: m.t, e: m.e, R: m.S * .405 * m.s.x, rx: m.rx.x, ry: m.ry.x, lock: m.on ? 0 : 1, sw: m.sw < 0 ? 2.6 : lerp(-1.5, 1.7, E.io2(m.sw)) }, [m.S / 2, m.S / 2], D, dpr, clock); });
      P.forEach(([m, X, Y]) => { m.g.clearRect(0, 0, m.px, m.px); m.g.globalAlpha = m.a; m.g.drawImage(G.cv, X, Y, m.px, m.px, 0, 0, m.px, m.px); }); P = []; x = y = row = 0; };
    for (const m of L) { if (x + m.px > Z) { x = 0; y += row; row = 0; } if (y + m.px > Z) out(); P.push([m, x, y]); x += m.px; row = Math.max(row, m.px); } out();
  }
  function frame(t) {
    raf = 0; if (dead || paused) return; if (!items.length || !items[0].q.cv.isConnected) return stop(true); if (G.lost) { stop(); if (o.onLost) o.onLost(); return; } t /= 1000; const dt = Math.min(.05, last ? t - last : 1 / 60); last = t; clock += dt; const L = []; let busy = false;
    if (box) { const y = box === window ? scrollY : box.scrollTop, v = (y - sy) / Math.max(dt, 1 / 120); sy = y; vel = lerp(vel, v, .35); if (Math.abs(vel) < 4) vel = 0; } const lean = lite ? 0 : clamp(-vel / 2600, -.62, .62);
    if (t > sweepT && !document.hidden) { const c = items.filter((m) => m.vis && m.on && m.at && t - m.at > 1.5 && m.sw < 0); if (c.length) { const m = c[(rnd() * c.length) | 0]; m.sw = 0; if (rnd() < .22 && !lite) m.ry.v = -9; } sweepT = t + .55 + rnd() * .5; }
    for (const m of items) { if (!m.vis || !m.seen || t < m.at) { if (m.vis && m.seen && t < m.at) busy = true; continue; } const y0 = m.ry.x, x0 = m.rx.x, s0 = m.s.x, a0 = m.a; m.ry.to = -.16 + m.tilt; m.rx.to = .07 + lean; m.s.to = 1; m.ry.step(dt); m.rx.step(dt); m.s.step(dt); m.a = Math.min(1, m.a + dt / .16); if (m.sw >= 0) { m.sw += dt / .85; if (m.sw >= 1) { m.sw = -1; m.dirty = true; } }
      if (m.dirty || m.sw >= 0 || Math.abs(m.ry.x - y0) > 4e-4 || Math.abs(m.rx.x - x0) > 4e-4 || Math.abs(m.s.x - s0) > 4e-4 || m.a !== a0) { L.push(m); busy = busy || !m.dirty || m.sw >= 0; m.dirty = false; busy = true; } }
    if (L.length) paint(L); if (L.length > 5) { tF += dt; if (++nF >= 40) { const a = tF / nF; if (a > .027 && !(a > .031 && a < .0355)) lite = true; nF = tF = 0; } }
    if (busy || vel) kick(); else { last = 0; clearTimeout(idle); idle = setTimeout(kick, 420 + rnd() * 500); }
  }
  const kick = () => { if (!raf && !dead) { clearTimeout(idle); raf = requestAnimationFrame(frame); } }, onS = () => kick(); box = o.root || window; sy = box === window ? scrollY : box.scrollTop; box.addEventListener('scroll', onS, { passive: true });
  function stop(bye) { if (dead) return; dead = true; cancelAnimationFrame(raf); clearTimeout(idle); io.disconnect(); box.removeEventListener('scroll', onS); if (bye) G.size(4, 4, 1); }
  kick(); const nudge = (cv) => { const m = cv && cv._m; if (m) { m.dirty = true; m.s.v = 2.4; kick(); } };
  function swap(L) { for (let i = items.length - 1; i >= 0; i--) if (!items[i].q.cv.isConnected) { io.unobserve(items[i].q.cv); items.splice(i, 1); } fresh = 0; freshAt = 0; L.forEach(add); big(); kick(); }
  return { stop, kick, add, swap, nudge, items, get dead() { return dead; }, pause: (v) => { paused = v; if (!v) { last = 0; kick(); } }, spin: (cv) => { const m = cv && cv._m; if (m) { m.ry.v = -12; m.sw = 0; kick(); } } };
}

// On a computer there can be forty of them on the screen, and lifting every one off the shared sheet on every frame is what makes it drag.
// So there each one is drawn once, facing you, a couple per frame and a little before you scroll to it. The turn as it comes into view is
// the browser's own (style.css: .ez), which costs next to nothing, and after that only the one that's catching the light is drawn again.
function medalEasy(o) {
  const G = gridLayer().cut(), gl = G.gl, dpr = Math.min(devicePixelRatio || 1, 2), root = o.root || null, items = [], wait = [], now = () => performance.now() / 1000;
  let raf = 0, last = 0, dead = false, paused = false, idle = 0, clock = 0, sweepT = now() + 2.2, fresh = 0, freshAt = 0, nL = 0, tL = 0, quiet = false;
  const near = new IntersectionObserver((es) => { es.forEach((e) => { const m = e.target._m; if (m && e.isIntersecting && !m.got && !wait.includes(m)) wait.push(m); }); kick(); }, { root, rootMargin: '700px 0px' });
  const seen = new IntersectionObserver((es) => es.forEach((e) => { const m = e.target._m; if (m) { m.vis = e.isIntersecting; enter(m); } }), { root, rootMargin: '4px 0px' });
  function enter(m) { if (!m.vis || !m.got || m.at) return; const t = now(); if (t - freshAt > .2) fresh = 0; freshAt = t; m.at = t; m.q.cv.style.setProperty('--dl', (Math.min(fresh++, 14) * .032).toFixed(3) + 's'); m.q.cv.classList.add('in'); }
  function add(q) { const m = { q, S: q.size, px: Math.round(q.size * dpr), t: q.t, e: q.e, on: q.on !== false, ry: new Spring(-3.3, .95, .60), sw: -1, at: 0, vis: false, got: false, live: false, face: -.16 + ((items.length * 7) % 5 - 2) * .02 }; m.ry.set(m.face); q.cv.width = q.cv.height = m.px; q.cv._m = m; m.g = q.cv.getContext('2d'); q.cv.classList.add('ez'); if (o.still) q.cv.classList.add('st'); items.push(m); near.observe(q.cv); seen.observe(q.cv); }
  const big = () => { const z = items.reduce((a, m) => Math.max(a, m.px), 64); if (G.cv.width !== z || G.cv.height !== z) G.size(z, z, 1); }; o.items.forEach(add); big();
  function draw(m) { const Z = G.cv.width, z = m.px; G.pic(m.e); gl.viewport(0, 0, Z, Z); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST); gl.viewport(0, Z - z, z, z); G.medal({ t: m.t, e: m.e, R: m.S * .405, rx: .07, ry: m.ry.x, lock: m.on ? 0 : 1, sw: m.sw < 0 ? 2.6 : lerp(-1.5, 1.7, E.io2(m.sw)) }, [m.S / 2, m.S / 2], 900, dpr, clock); m.g.clearRect(0, 0, z, z); m.g.drawImage(G.cv, 0, 0, z, z, 0, 0, z, z); m.got = true; }
  function frame(t) {
    raf = 0; if (dead || paused) return; if (!items.length || !items[0].q.cv.isConnected) return stop(true); if (G.lost) { stop(); if (o.onLost) o.onLost(); return; } t /= 1000; const dt = Math.min(.05, last ? t - last : 1 / 60); last = t; clock += dt; let busy = false;
    if (wait.length) { const a = performance.now(); if (wait.some((m) => m.vis)) wait.sort((x, y) => y.vis - x.vis); do { const m = wait.shift(); if (m.q.cv.isConnected) { draw(m); enter(m); } } while (wait.length && performance.now() - a < 4.5); busy = true; }
    else if (t > sweepT && !quiet && !document.hidden) { const c = items.filter((m) => m.vis && m.on && m.at && t - m.at > 1.6); if (c.length) { const m = c[(rnd() * c.length) | 0]; m.sw = 0; m.live = true; if (rnd() < .2) m.ry.v = -9; } sweepT = t + 1.3 + rnd() * 1.4; }
    for (const m of items) if (m.live) { m.ry.to = m.face; m.ry.step(dt); if (m.sw >= 0) { m.sw += dt / .85; if (m.sw >= 1) m.sw = -1; } if (m.sw < 0 && Math.abs(m.ry.x - m.face) < 2e-3 && Math.abs(m.ry.v) < 2e-2) { m.ry.set(m.face); m.live = false; } if (m.vis) draw(m); busy = true; nL++; tL += dt; }
    if (nL >= 30) { if (tL / nL > .03) quiet = true; nL = tL = 0; } // too much for this computer: they just sit there and look good
    if (busy) kick(); else { last = 0; clearTimeout(idle); if (!quiet) idle = setTimeout(kick, Math.max(60, (sweepT - now()) * 1000)); }
  }
  const kick = () => { if (!raf && !dead) { clearTimeout(idle); raf = requestAnimationFrame(frame); } };
  function stop(bye) { if (dead) return; dead = true; cancelAnimationFrame(raf); clearTimeout(idle); near.disconnect(); seen.disconnect(); if (bye) G.size(4, 4, 1); }
  function swap(L) { for (let i = items.length - 1; i >= 0; i--) if (!items[i].q.cv.isConnected) { near.unobserve(items[i].q.cv); seen.unobserve(items[i].q.cv); items.splice(i, 1); } fresh = 0; freshAt = 0; L.forEach(add); big(); kick(); }
  const live = (cv, v) => { const m = cv && cv._m; if (m) { m.ry.v = v; m.sw = 0; m.live = true; kick(); } };
  kick(); return { stop, kick, add, swap, items, get dead() { return dead; }, nudge: (cv) => { if (cv && cv.animate) cv.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.09)' }, { transform: 'scale(.985)' }, { transform: 'scale(1)' }], { duration: 460, easing: 'ease-out' }); live(cv, 0); }, spin: (cv) => live(cv, -12), pause: (v) => { paused = v; if (!v) { last = 0; kick(); } } };
}

// Everything around a medal: the room, dust, and sound, shared by looking at one and by earning one.
function medalStage(root, B, F, A) {
  const S = { W: 390, H: 844, sT: 0, sB: 0, T: 0, dust: [], P: [], cam: { x: 0, y: 0, z: 1, r: 0 }, sh: 0, dpr: Math.min(devicePixelRatio || 1, 2.5), slowN: 0, slowT: 0 }; for (let i = 0; i < 30; i++) S.dust.push([rnd() * 2 - 1, rnd() * 2 - 1, rnd(), rnd() * TAU]);
  S.busOf = (c) => { if (KIT.bus && KIT.bus.context === c) return KIT.bus; const g = c.createGain(); g.connect(c.destination); return KIT.bus = g; };
  S.snd = (n, v, r, pan) => { try { if (A.off && A.off()) return; const c = A.ctx && A.ctx(), b = KIT.snd[n]; if (!c || !b || !b.buf) return; const q = c.createBufferSource(), g = c.createGain(); q.buffer = b.buf; q.playbackRate.value = r || 1; g.gain.value = v; q.connect(g); let out = g; if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; } out.connect(S.busOf(c)); q.start(0, b.lead); A.used && A.used(b.buf.duration); } catch (e) {} };
  S.music = (t, ch) => { try { if (A.off && A.off()) return null; const c = A.ctx && A.ctx(), m = KIT.mus && KIT.mus[t]; if (!c || !m || !m.buf || c.state !== 'running') return null; const late = Math.min(.25, c.outputLatency || c.baseLatency || 0), at = c.currentTime + .09, from = Math.max(0, m.lead + MUS_AT - ch + late + .09), /* started a little ahead, so a busy moment can't make it late */ q = c.createBufferSource(), g = c.createGain(); q.buffer = m.buf; g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(1, at + Math.min(.16, ch * .3)); q.connect(g); g.connect(S.busOf(c)); q.start(at, from); A.used && A.used(m.buf.duration - from); let gone = false; return { hit: at + m.lead + MUS_AT - from, ctx: c, fade: (sec) => { if (gone) return; gone = true; try { const n = c.currentTime; g.gain.cancelScheduledValues(n); g.gain.setValueAtTime(Math.max(.0001, g.gain.value), n); g.gain.exponentialRampToValueAtTime(.0001, n + sec); q.stop(n + sec + .05); } catch (e) {} } }; } catch (e) { return null; } };
  S.shake = (v) => { S.sh = Math.max(S.sh, v); };
  // a spark: thrown, slowed by the air, pulled down, and gone
  S.spark = (x, y, vx, vy, life, size, c, k) => { if (S.P.length < 420) S.P.push({ x, y, vx, vy, t: 0, l: life, s: size, c, k: k || 0, r: rnd() * TAU, w: (rnd() - .5) * 9, tu: rnd() * TAU, tw: (rnd() - .5) * 13 }); };
  S.step = (dt) => { S.T += dt; S.sh *= Math.exp(-dt * 6.5); const a = S.sh * S.sh * 26; S.cam.x = Math.sin(S.T * 61) * a; S.cam.y = Math.sin(S.T * 73 + 1.7) * a; S.cam.r = Math.sin(S.T * 53 + .6) * a * .0016;
    for (let i = S.P.length - 1; i >= 0; i--) { const p = S.P[i]; p.t += dt; if (p.t >= p.l) { S.P[i] = S.P[S.P.length - 1]; S.P.pop(); continue; } const d = Math.exp(-dt * (p.k === 2 ? 2.1 : 2.7)); p.vx *= d; p.vy = p.vy * d + (p.k === 2 ? 330 : 560) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.w * dt; p.tu += p.tw * dt; } };
  S.parts = (l) => { for (const p of S.P) { const u = p.t / p.l, a = Math.min(1, p.t / .03) * (u < .6 ? 1 : 1 - (u - .6) / .4); if (p.k === 2) { const ct = Math.cos(p.tu), cr = Math.cos(p.r), sr = Math.sin(p.r), w = p.s, h = p.s * .7, b = Math.pow(Math.abs(Math.sin(p.tu + .6)), 3) * 1.5 + .16, hz = Math.sin(p.tu) * h; l.quad(2, [[-w, -h * ct, -hz], [w, -h * ct, -hz], [-w, h * ct, hz], [w, h * ct, hz]].map(([x, y, z]) => [p.x + cr * x - sr * y, p.y + sr * x + cr * y, z]), p.c, a, b, 0, 1); } else { const v = Math.hypot(p.vx, p.vy), L = Math.min(46, 3 + v * .05) * (p.s / 4), q = 1 - u; if (v > 90) l.sp(1, p.x, p.y, 0, L, p.s * .42 * (.5 + q * .5), Math.atan2(p.vy, p.vx), p.c, a * 1.15, 0, 0, .1); else l.sp(12, p.x, p.y, 0, p.s * (.6 + q * .5), p.s * (.6 + q * .5), 0, p.c, a, 0, 0, .1); } } };
  S.U = () => ({ uH: [S.W / 2, S.H / 2], uP: PER, uCam: [S.cam.x, S.cam.y, S.cam.r, S.cam.z], uT: S.T % 600 });
  S.room = (t, o) => { if (B.lost) return; const g = B.gl; B.size(S.W, S.H, .55); g.disable(g.DEPTH_TEST); g.disable(g.BLEND); B.prog('bg').set({ uRes: [B.cv.width, B.cv.height], uC: [0, -o.cy / S.H], uTint: t.k ? t.a : mix3(t.a, [1, .85, .65], .25), uTint2: mix3(t.a, [0, 0, 0], .45), uT: S.T % 600, uAmt: o.amt, uRay: Math.max(0, o.ray), uPrism: t.k === 3 && !o.plain ? .5 : 0, uStar: 0, uDark: 0, uWarp: 0, uWP: 0, uSpin: S.T * .014, uFloor: 1 }).bind('uNoi', 'noise', 0); B.draw('quad'); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    for (const d of S.dust) { const yy = ((d[1] - S.T * (.012 + d[2] * .012)) % 2 + 3) % 2 - 1, z = d[2] > .8 ? 7 : 2.2 + d[2] * 2; B.sp(d[2] > .8 ? 5 : 0, d[0] * S.W * .6, yy * S.H * .56, 0, z, z, 0, mix3(t.a, [1, .95, .85], .5), (.35 + .65 * Math.sin(S.T * (.5 + d[2]) + d[3]) ** 2) * (d[2] > .8 ? .10 : .42), 0, 0, .1); } if (o.back) o.back(B); B.flush(S.U()); };
  // the medal, with the camera's nudge and lean applied to it
  S.medal = (m) => { if (F.lost) return; const g = F.gl; F.size(S.W, S.H, S.dpr); g.disable(g.DEPTH_TEST); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); (Array.isArray(m) ? m : [m]).forEach((q) => { if (!q || q.R < 1) return; const c = Math.cos(S.cam.r), s = Math.sin(S.cam.r), z = S.cam.z; F.medal(Object.assign({}, q, { x: (c * q.x - s * q.y) * z + S.cam.x, y: (s * q.x + c * q.y) * z + S.cam.y, R: q.R * z, rz: (q.rz || 0) + S.cam.r }), [S.W / 2, S.H / 2], PER, S.dpr, S.T); }); };
  // ease off if this phone can't keep up
  S.pace = (d) => { if (d < .1) { S.slowT += d; if (++S.slowN >= 45) { const a = S.slowT / S.slowN; if (a > 1 / 47 && !(a > .031 && a < .0355) && S.dpr > 1.25) S.dpr = Math.max(1.25, S.dpr - .4); S.slowN = S.slowT = 0; } } };
  return S;
}
const MUS_AT = 1.3, LAND = { c: [2.16, .09, 5], r: [2.10, .06, 8], l: [2.22, .06, 12], m: [2.16, .048, 16] }; // when the coins land, counted from the burst: on the beat of the music
const TT = { c: TIER.c, r: TIER.r, l: Object.assign({}, TIER.l, { a: hex('#ff9a1f'), b: hex('#ffe6a8') }), m: TIER.m };

// Holding one: it lifts off the page, turns with your finger, and the back says when you earned it.
function medalView(o) {
  const root = el('div', 'pfx pfv pfm'); root.id = 'mlbig'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', o.label || 'Achievement'); const L = medLayers(), B = L.b, F = L.f.cut(), md = o.medal;
  root.className += ' t' + md.t + (md.on ? '' : ' off'); const t = TT[md.t] || TT.c, A = o.audio || {}, buzz = (m) => { try { o.buzz && o.buzz(m); } catch (e) {} };
  const ui = el('div', 'pfx-ui'), foot = el('div', 'pfv-ft'), x = el('button', 'pfv-x', '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>'), tip = el('div', 'pfv-tip', 'Tap to flip · drag to spin'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); ui.append(tip, foot, x); if (o.foot) foot.append(o.foot); root.append(B.cv, F.cv, ui); document.body.append(root); if (o.fit) o.fit(foot);
  const S = medalStage(root, B, F, A); let R = 130, cy = 0; F.pic(md.e); if (md.back) F.tex('bk', backPlate(md.back));
  const measure = () => { const r = root.getBoundingClientRect(); S.W = r.width || innerWidth; S.H = r.height || innerHeight; const cs = getComputedStyle(ui); S.sT = parseFloat(cs.paddingTop) || 0; S.sB = parseFloat(cs.paddingBottom) || 0; const top = S.sT + 46, bot = S.sB + (foot.offsetHeight || 0) + 62; R = Math.max(70, Math.min(S.W * .385, (S.H - top - bot) / 2.3, 190)); cy = (top - bot) / 2; tip.style.top = Math.round(S.H / 2 + cy + R * 1.13 + 12) + 'px'; }; measure();
  const V = (v, hz, z) => new Spring(v, hz, z), p = { x: V(0, 1.7, .8), y: V(cy, 1.7, .78), s: V(1, 1.8, .78), rx: V(0, 1.7, .5), ry: V(0, 1.5, .55), amt: V(0, 1.8, 1), ray: V(0, 1.6, 1), dim: V(0, 2.6, 1), halo: V(0, 1.5, 1) }; let real = 0, last = 0, raf = 0, dead = false, out = false, started = false, sw = -9, sw0 = .9, moved = false;
  const at = (r) => ({ x: r.left + r.width / 2 - S.W / 2, y: r.top + r.height / 2 - S.H / 2, s: r.width * .405 / R }), fx = o.from; if (fx && fx.width) { const a = at(fx); p.x.set(a.x); p.y.set(a.y); p.s.set(a.s); p.ry.set(-.16); p.ry.v = a.x < 0 ? 7 : -7; } else { p.s.set(.4); p.y.set(cy + 90); p.ry.set(-2.4); }
  p.x.go(0); p.y.go(cy); p.s.go(1); p.ry.go(0); p.dim.go(1); p.amt.go(md.on ? [.12, .24, .28, .22][t.k] : .05); p.ray.go(md.on ? [.12, .28, .5, .5][t.k] : .02); p.halo.go(md.on ? 1 : .15); S.snd('whoosh', .45, 1.1); requestAnimationFrame(() => root.classList.add('go'));
  // the finger
  const P = { on: false }; root.addEventListener('pointerdown', (e) => { if (e.target.closest('button,a,.pfv-ft') || P.on || out) return; Object.assign(P, { on: true, id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: real, lt: real, vx: 0, vy: 0, ry: p.ry.x, rx: p.rx.x, mv: 0, pull: 0 }); try { root.setPointerCapture(e.pointerId); } catch (_) {} buzz(5); });
  root.addEventListener('pointermove', (e) => { if (!P.on || e.pointerId !== P.id) return; const d = Math.max(1 / 240, real - P.lt); P.vx = lerp(P.vx, (e.clientX - P.x) / d, .45); P.vy = lerp(P.vy, (e.clientY - P.y) / d, .45); P.lt = real; P.x = e.clientX; P.y = e.clientY; const dx = P.x - P.sx, dy = P.y - P.sy; P.mv = Math.max(P.mv, Math.hypot(dx, dy)); if (P.mv < 7) return; moved = true; tip.classList.remove('on');
    if (P.pull || (dy > 28 && Math.abs(dx) < dy * .5 && P.mv < 60)) { P.pull = 1; p.y.go(cy + dy, 5, 1); p.x.go(dx, 5, 1); p.s.go(1 - Math.min(.4, Math.max(0, dy) / S.H * .8), 5, 1); p.dim.go(1 - Math.min(.8, Math.max(0, dy) / S.H * 1.6), 6, 1); return; } p.ry.go(P.ry + dx * (PI / (R * 1.9)), 6, 1); p.rx.go(P.rx * .4 - clamp(dy / S.H * 2.4, -.8, .8), 5, 1); });
  const spinTo = (n) => { p.ry.go(n * PI, 1.15, .58); p.rx.go(0, 1.5, .45); said(n); };
  root.addEventListener('pointerup', (e) => { if (!P.on || e.pointerId !== P.id) return; P.on = false; if (P.pull) { if (P.y - P.sy > 105 || P.vy > 700) return leave(); P.pull = 0; p.y.go(cy, 1.9, .7); p.x.go(0, 1.9, .7); p.s.go(1, 1.9, .7); p.dim.go(1); return; } if (P.mv < 9 && real - P.t < .45) return flip(P.x > S.W / 2 ? 1 : -1); const n = Math.round((p.ry.x + clamp(P.vx, -4200, 4200) * (PI / (R * 1.9)) * .34) / PI); p.ry.v = clamp(P.vx, -4200, 4200) * (PI / (R * 1.9)); if (Math.abs(P.vx) > 500) S.snd('mwhirl', .3, .9 + rnd() * .2); buzz(6); spinTo(n); });
  root.addEventListener('pointercancel', (e) => { if (e.pointerId === P.id && P.on) { P.on = false; P.pull = 0; spinTo(Math.round(p.ry.x / PI)); p.y.go(cy); p.x.go(0); p.s.go(1); p.dim.go(1); } }); root.addEventListener('touchmove', (e) => { if (!(e.target.closest && e.target.closest('.pfv-ft'))) e.preventDefault(); }, { passive: false });
  function flip(d) { moved = true; tip.classList.remove('on'); S.snd('mwhirl', .32, 1); buzz(8); p.rx.v += (rnd() - .5) * 2.4; spinTo(Math.round(p.ry.to / PI) + d); } const said = (n) => { root.dataset.face = Math.abs(n) % 2 ? 'back' : 'front'; };
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); leave(); } else if ((e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !(e.target.closest && e.target.closest('button'))) { e.preventDefault(); flip(e.key === 'ArrowLeft' ? -1 : 1); } }; document.addEventListener('keydown', key); x.onclick = () => leave();
  function leave(fast) { if (out) return; out = true; if (o.onLeave) o.onLeave(); const r = !fast && o.back0 ? o.back0() : null; root.classList.add('bye2'); p.amt.go(0, 3, 1); p.ray.go(0, 3, 1); p.halo.go(0, 4, 1); p.dim.go(0, 2.6, 1); p.rx.go(.07, 3, 1); p.ry.go(Math.round(p.ry.x / TAU) * TAU - .16, 2.4, .9); S.snd('whoosh', .3, .95); if (r && r.width && r.bottom > 0 && r.top < S.H) { const a = at(r); p.x.go(a.x, 2.5, .92); p.y.go(a.y, 2.5, .92); p.s.go(a.s, 2.6, .95); setTimeout(() => close(), 340); } else { p.y.go(p.y.x + 60, 2, 1); p.s.go(.5, 2.4, 1); F.cv.style.transition = 'opacity .2s'; F.cv.style.opacity = 0; setTimeout(() => { F.cv.style.transition = F.cv.style.opacity = ''; close(); }, 230); } }
  function close(gone) { if (dead) return; dead = true; cancelAnimationFrame(raf); document.removeEventListener('keydown', key); removeEventListener('resize', onSize); root.remove(); B.cv.style.opacity = ''; B.size(1, 1, 1); F.size(1, 1, 1); if (o.onClose) o.onClose(gone); }
  const onSize = () => { measure(); if (!out) p.y.go(cy); }; addEventListener('resize', onSize);
  function tick(dt) { if (dead) return; if (started && !root.isConnected) return close(true); real += dt; S.step(dt); for (const k in p) p[k].step(dt); if (real > sw0) { const u = (real - sw0) / .95; sw = u < 1 ? lerp(-1.5, 1.7, E.io2(u)) : -9; if (u > 4.4) sw0 = real; } const idle = P.on || out ? 0 : smooth(.5, 1.6, real); B.cv.style.opacity = f4(sat(p.dim.x)); const mx = p.x.x, my = p.y.x + Math.sin(real * 1.3) * 3.5 * idle, Rn = R * p.s.x;
    S.room(t, { cy, amt: p.amt.x, ray: p.ray.x, plain: !md.on, back: (l) => { l.sp(14, mx + 5, my + Rn * .16, -10, Rn * 1.42, Rn * 1.42, 0, [0, 0, 0], .62 * sat(p.dim.x), .8); if (p.halo.x > .01) l.sp(0, mx, my, -8, Rn * 2.1, Rn * 2.1, 0, mix3(t.a, [1, 1, 1], .12), .34 * p.halo.x * (.9 + .1 * Math.sin(real * 1.7)), 0, 0, .15); } });
    S.medal({ t: md.t, e: md.e, lock: md.on ? 0 : 1, x: mx, y: my, R: Rn, ry: p.ry.x + Math.sin(real * .75) * .20 * idle, rx: p.rx.x + .05 + Math.sin(real * .95 + 1) * .09 * idle, sw: sw > -8 ? sw : 2.6, bk: md.back ? 'bk' : 0 }); if (started === false && o.onStart) o.onStart(); }
  function loop(n) { if (dead) return; raf = requestAnimationFrame(loop); const d = last ? (n - last) / 1000 : 1 / 60; last = n; S.pace(d); tick(Math.min(.05, Math.max(d, 1e-3))); }
  setTimeout(() => { if (!moved && !out) tip.classList.add('on'); }, 1200); tick(1 / 60); started = true; if (!o.manual) raf = requestAnimationFrame(loop); return { root, tick, leave, close, flip, foot, measure: onSize };
}

// Earning one. Light gathers, the medal bursts out spinning, its name slams in, the tokens count up, and it flies off to your trophies.
const UN = { c: { ch: .42, sp: 1.5, n: 46, ray: .15, amt: .16, jing: .20, kick: .45, fl: 0 }, r: { ch: .56, sp: 2, n: 78, ray: .28, amt: .19, jing: .06, kick: .62, fl: 0 }, l: { ch: .84, sp: 3, n: 120, ray: .40, amt: .20, jing: .52, kick: .85, fl: 60 }, m: { ch: 1.05, sp: 3.5, n: 150, ray: .48, amt: .20, jing: .09, kick: 1, fl: 90 } };
function medalUnlock(o) {
  const root = el('div', 'pfx pfm pfu'); root.id = o.id || 'achpop'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Achievement unlocked'); const L = medLayers(), B = L.b, F = L.f.cut(), A = o.audio || {}, list = o.list, buzz = (m) => { try { o.buzz && o.buzz(m); } catch (e) {} };
  const ui = el('div', 'pfx-ui'), kick = el('div', 'pfu-k', '<span>Achievement unlocked</span>'), name = el('div', 'pfu-n', '<i></i><b></b>'), desc = el('div', 'pfu-d'), rew = el('div', 'pfu-r'), go = el('div', 'pfu-go'), skip = el('button', 'pfx-skip', 'Skip'), live = el('div', 'pfx-live'); skip.type = 'button'; live.setAttribute('aria-live', 'polite'); const body = el('div', 'pfu-b'); body.append(name, desc, rew); ui.append(kick, body, go, skip, live); root.append(B.cv, F.cv, ui); if (o.onBuild) o.onBuild(); document.body.append(root); list.forEach((q) => F.pic(q.e));
  const S = medalStage(root, B, F, A); let leaving = false, pulses = [], coins = [], bank = null, R = 120, cy = -90, tws = [], dead = false, raf = 0, last = 0, started = false, i = -1, ph = '', t0 = 0, cur = null, tr = null, prev = null, conv = [], sw = -9, sw0 = 0, ringN = 0, hold = 0;
  const measure = () => { const r = root.getBoundingClientRect(); S.W = r.width || innerWidth; S.H = r.height || innerHeight; const cs = getComputedStyle(ui); S.sT = parseFloat(cs.paddingTop) || 0; S.sB = parseFloat(cs.paddingBottom) || 0; const h = S.H - S.sT - S.sB; R = Math.min(S.W * .335, h * .19, 175); cy = Math.round(-h * .135 + (S.sT - S.sB) / 2); ui.style.setProperty('--uy', Math.round(cy + R * 1.13 + 30) + 'px'); ui.style.setProperty('--ky', Math.round(cy - R * 1.13 - 46) + 'px'); }; measure();
  const V = (v, hz, z) => new Spring(v, hz, z), p = { x: V(0, 1.8, .8), y: V(cy, 1.8, .8), s: V(0, 2.1, .52), rx: V(0, 1.6, .42), uy: V(-.16, 1.6, .55), amt: V(0, 2, 1), ray: V(0, 1.8, 1), dim: V(0, 2.2, 1), halo: V(0, 2, .8), fl: V(0, 3, 1), z: V(1, 2.1, .5), core: V(0, 3, 1), pb: V(1, 3.4, .42) };
  const tw = (dur, fn, ez, delay) => tws.push({ t: S.T + (delay || 0), d: Math.max(dur, 1e-4), fn, ez: ez || E.lin }), later = (s, fn) => tws.push({ t: S.T + s, d: 0, fn: null, done: fn });
  const css = (e, s) => { for (const k in s) e.style[k] = s[k]; };
  function begin(n) { // light runs in from the edges and winds itself up
    i = n; cur = list[n]; tr = TT[cur.t] || TT.c; const u = cur.u = UN[cur.t], ch = u.ch * (n ? .72 : 1); cur.ch = ch; ph = 'charge'; t0 = S.T; hold = 0; root.className = 'pfx pfm pfu go t' + cur.t; if (o.onShow) o.onShow(cur, n); if (cur.back) F.tex('bk' + n % 2, backPlate(cur.back)); live.textContent = 'Achievement unlocked: ' + cur.n + '. ' + cur.d; p.dim.go(1); p.amt.go(u.amt * .45); p.ray.go(.02); p.core.go(1, 1.2 / ch, 1); conv = []; const N = 26 + u.n * .4; for (let j = 0; j < N; j++) conv.push({ a: rnd() * TAU, r: .55 + rnd() * .75, d: rnd() * .42, w: 1.2 + rnd() * 1.5, s: 2.4 + rnd() * 3.4, c: mix3(tr.a, tr.b, rnd()) });
    [kick, name, desc, rew, go].forEach((e) => css(e, { opacity: 0 })); cur.mu = o.music === false ? null : S.music(cur.t, ch); if (!cur.mu) { S.snd('mrise', .50 + .10 * tr.k, .66 / Math.max(ch, .3)); later(Math.max(0, ch - u.jing), () => { if (o.sound) o.sound(cur.t); }); } later(ch, burst); skip.classList.toggle('on', n < list.length - 1);
  }
  function burst() { // and lets go
    ph = 'show'; t0 = S.T; const u = cur.u, big = tr.k; p.core.go(0, 6, 1); p.fl.set(1); p.fl.go(0, 1.15, 1); p.x.set(0); p.y.set(cy); p.s.set(.10); p.s.go(1, 2.0, .50); p.s.v = 5; p.rx.set(.5); p.rx.go(0, 1.25, .30); p.uy.set(-.16); p.amt.go(u.amt); p.ray.set(u.ray * 2.6); p.ray.go(u.ray, .8, 1); p.halo.set(1.8); p.halo.go(1, 1.1, 1); p.z.set(1 + .05 * u.kick); p.z.go(1, 2, .42); S.shake(.55 * u.kick + .12); buzz(big > 1 ? 60 : 18); if (!cur.mu) S.snd('mhit', .42 + .07 * big, 1.06 - .06 * big); ringN = 1 + (big > 1 ? 1 : 0); sw = -9; sw0 = S.T + 1.15;
    for (let j = 0; j < u.n; j++) { const a = rnd() * TAU, v = (190 + rnd() * rnd() * 980) * (.8 + .14 * big), r = R * (.3 + rnd() * .5), hot = rnd(); S.spark(Math.cos(a) * r, cy + Math.sin(a) * r, Math.cos(a) * v, Math.sin(a) * v - 90, .55 + rnd() * .95, 2.6 + rnd() * 3.6, tr.k === 3 ? hsv(rnd(), .55, 1) : mix3(tr.a, hot > .5 ? [1, 1, .94] : tr.b, .25 + rnd() * .6), 0); }
    for (let j = 0; j < u.fl; j++) { const a = -PI / 2 + (rnd() - .5) * 2.6, v = 300 + rnd() * 620; S.spark((rnd() - .5) * R, cy, Math.cos(a) * v, Math.sin(a) * v, 1.7 + rnd() * 1.6, 3.2 + rnd() * 3.4, tr.k === 3 ? hsv(rnd(), .5, 1) : mix3([1, .72, .2], [1, .95, .7], rnd()), 2); }
    const K = kick.firstChild; tw(.42, (v) => { css(kick, { opacity: f4(sat(v * 1.6)), transform: 'translateY(' + f4((1 - v) * 14) + 'px)' }); K.style.letterSpacing = f4(.42 - .38 * v) + 'em'; }, E.out3, .30);
    // the name slams down
    name.children[0].textContent = name.children[1].textContent = cur.n; name.style.fontSize = ''; const w = name.children[1].offsetWidth, fit = Math.min(1, (S.W - 36) / Math.max(1, w)); name.style.fontSize = f4(fit * 46) + 'px'; const tn = .46; tw(.26, (v) => css(name, { opacity: f4(sat(v * 2.2)), transform: 'scale(' + f4(1 + (1 - v) * 1.15) + ')' }), E.in2, tn); later(tn + .26, () => { S.shake(.24 + .1 * big); if (!cur.mu) S.snd('mslam', .38 + .05 * big, 1.05 - .05 * big); buzz(10); p.uy.v = 260; cur.fx = S.T; for (let j = 0; j < 22 + big * 8; j++) { const sd = rnd() < .5 ? -1 : 1, x = sd * S.W * (.10 + rnd() * .32); S.spark(x, uyOf() + 26, sd * (60 + rnd() * 420), (rnd() - .72) * 300, .4 + rnd() * .5, 2 + rnd() * 2.2, mix3(tr.a, [1, 1, .95], .3 + rnd() * .5), 0); } }); tw(.34, (v) => css(name, { transform: 'scale(' + f4(1 + Math.sin(v * PI) * -.045) + ')' }), E.out2, tn + .26);
    desc.textContent = cur.d; tw(.4, (v) => css(desc, { opacity: f4(v), transform: 'translateY(' + f4((1 - v) * 10) + 'px)' }), E.out3, tn + .42);
    // the tier and what it pays
    const tR = tn + .70; let end = tR + .5; rew.innerHTML = '<span class="pfu-t">' + (cur.tier || tr.n) + '</span>' + (cur.tok ? '<span class="pfu-tok"><i></i><b></b></span>' : ''); css(rew, { opacity: 1 }); const chip = rew.children[0], pill = rew.children[1]; [chip, pill].forEach((e, j) => { if (!e) return; css(e, { opacity: 0 }); tw(.44, (v) => css(e, { opacity: f4(sat(v * 2)), transform: 'scale(' + f4(.4 + .6 * E.back(v)) + ')' }), E.lin, tR + j * .10); });
    coins = []; if (pill) { const b = pill.querySelector('b'), T = cur.tok, [first, gap, N] = LAND[cur.t], q = { b, pill, T, N, got: 0, shown: 0, tgt: null }; b.textContent = '+' + T.toLocaleString('en-US'); b.style.minWidth = Math.ceil(b.offsetWidth) + 'px'; b.textContent = '+0'; bank = q; p.pb.set(1);
      for (let j = 0; j < N; j++) { const a = -PI / 2 + (rnd() - .5) * 4.4, r = R * (1.15 + rnd() * .75); const d = .62 + rnd() * .10; coins.push({ t0: S.T + first + j * gap - d, d, a, r, f: rnd() * 24, w: 34 + rnd() * 26, z: 12 + rnd() * 3, on: 0 }); } end = first + (N - 1) * gap; } else later(LAND[cur.t][0] + LAND[cur.t][1] * (LAND[cur.t][2] - 1), () => accent(1)); if (cur.t === 'm') later(4.32, () => { if (cur && ph === 'show') accent(1.9); });
    const more = list.length - i - 1; go.textContent = more ? 'Tap for the next one (' + more + ' more)' : 'Tap to continue'; tw(.4, (v) => css(go, { opacity: f4(v * .8) }), E.lin, Math.max(tR + .7, end - .35)); later(.62, () => { hold = 1; });
  }
  function accent(k) { if (ph !== 'show') return; const big = tr.k, u = cur.u; pulses.push(S.T); p.halo.set(p.halo.x + .55 * k); p.halo.go(1, 1.1, 1); p.ray.set(p.ray.x + u.ray * 1.1 * k); p.ray.go(u.ray, .8, 1); p.s.v += 1.3 * k; S.shake((.14 + .07 * big) * k); sw = -9; sw0 = S.T; buzz(big > 1 ? 40 : 14); if (k > 1.5) { p.fl.set(.42); p.fl.go(0, 1.3, 1); p.z.set(1.04); p.z.go(1, 2, .42); p.uy.set(p.uy.x - TAU); }
    for (let j = 0; j < (14 + 12 * big) * k; j++) { const a = rnd() * TAU, v = (160 + rnd() * rnd() * 760) * (.8 + .12 * big), r = R * (.75 + rnd() * .3); S.spark(Math.cos(a) * r, p.y.x + Math.sin(a) * r, Math.cos(a) * v, Math.sin(a) * v - 60, .5 + rnd() * .8, 2.2 + rnd() * 3, tr.k === 3 ? hsv(rnd(), .5, 1) : mix3(tr.a, [1, 1, .94], .3 + rnd() * .6), 0); }
    for (let j = 0; j < (k > 1.5 ? 70 : 0); j++) { const a = -PI / 2 + (rnd() - .5) * 2.8, v = 320 + rnd() * 680; S.spark((rnd() - .5) * R, cy, Math.cos(a) * v, Math.sin(a) * v, 1.7 + rnd() * 1.6, 3.2 + rnd() * 3.4, hsv(rnd(), .5, 1), 2); } }
  const uyOf = () => cy + R * 1.13 + 30;
  function off(all) { // it flies to where your trophies are kept, and the next one starts
    if (ph !== 'show' || !hold) return; ph = 'leave'; const lastOne = all || i >= list.length - 1; if (o.onLeave) o.onLeave(lastOne); if (lastOne) leaving = true; if (cur.mu) cur.mu.fade(lastOne ? .8 : .42); pulses = []; t0 = S.T; hold = 0; const q = cur, r = o.to && o.to(); bank = null; coins = []; prev = { q, n: i, x: p.x.x, y: p.y.x, ry: ang(), rx: p.rx.x, s: 1, t: 0 }; const X = r ? r.left + r.width / 2 - S.W / 2 : 0, Y = r ? r.top + r.height / 2 - S.H / 2 : -S.H / 2 - R, me = prev; S.snd('whoosh', .42, 1.25); buzz(7); [kick, name, desc, rew, go].forEach((e, j) => { const o0 = Number(e.style.opacity) || 0; tw(.18, (v) => css(e, { opacity: f4(o0 * (1 - v)), transform: 'translateY(' + f4(v * -10) + 'px)' }), E.in2, j * .012); });
    const x0 = me.x, y0 = me.y, a0 = me.ry; tw(.50, (v) => { const k = 1 - v; me.x = k * k * x0 + 2 * k * v * (x0 * .4 + X * .2 - 90) + v * v * X; me.y = k * k * y0 + 2 * k * v * (Math.min(y0, Y) - 40) + v * v * Y; me.s = lerp(1, r ? .13 : .3, E.in2(v)); me.ry = a0 + v * TAU * 1.25; if (v > .1 && v < .96) S.spark(me.x + (rnd() - .5) * 20, me.y + (rnd() - .5) * 20, (rnd() - .5) * 90, (rnd() - .5) * 90 + 30, .35 + rnd() * .4, 2 + rnd() * 2, mix3(tr.a, [1, 1, .9], .4), 0); }, E.io2); later(.50, () => { prev = null; if (o.onArrive) o.onArrive(q, r); }); p.halo.go(0, 3, 1); p.ray.go(0, 3, 1); if (!all && i < list.length - 1) later(.22, () => begin(i + 1)); else { p.dim.go(0, 1.5, 1); later(.20, () => root.classList.add('bye3')); later(.62, () => close()); }
  }
  const ang = () => { const t = S.T - t0; return ph === 'charge' ? 0 : -cur.u.sp * TAU * Math.exp(-t * 2.55) + p.uy.x + Math.sin(t * .8) * .24 * smooth(1.1, 2.4, t); };
  // tap to go on; drag the medal to spin it
  const Q = { on: false }; root.addEventListener('pointerdown', (e) => { if (e.target.closest('button') || Q.on) return; Object.assign(Q, { on: true, id: e.pointerId, x: e.clientX, sx: e.clientX, sy: e.clientY, a: p.uy.x, mv: 0, vx: 0, lt: S.T, t: S.T }); });
  root.addEventListener('pointermove', (e) => { if (!Q.on || e.pointerId !== Q.id) return; const d = Math.max(1 / 240, S.T - Q.lt); Q.vx = lerp(Q.vx, (e.clientX - Q.x) / d, .45); Q.x = e.clientX; Q.lt = S.T; Q.mv = Math.max(Q.mv, Math.hypot(e.clientX - Q.sx, e.clientY - Q.sy)); if (Q.mv > 8 && ph === 'show') { p.uy.go(Q.a + (Q.x - Q.sx) * (PI / (R * 1.9)), 6, 1); p.rx.go(-clamp((e.clientY - Q.sy) / S.H * 2.4, -.7, .7), 5, 1); } });
  root.addEventListener('pointerup', (e) => { if (!Q.on || e.pointerId !== Q.id) return; Q.on = false; if (Q.mv < 10) return ph === 'charge' ? 0 : off(); const n = Math.round((p.uy.x + clamp(Q.vx, -4200, 4200) * (PI / (R * 1.9)) * .34) / TAU); p.uy.v = clamp(Q.vx, -4200, 4200) * (PI / (R * 1.9)); p.uy.go(n * TAU - .16, 1, .58); p.rx.go(0, 1.4, .4); if (Math.abs(Q.vx) > 500) S.snd('mwhirl', .3); }); root.addEventListener('pointercancel', () => { Q.on = false; p.uy.go(Math.round(p.uy.x / TAU) * TAU - .16, 1.2, .6); }); root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  const key = (e) => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopPropagation(); off(); } }; document.addEventListener('keydown', key, true); skip.onclick = () => { if (o.onSkip) o.onSkip(list.slice(i + 1)); skip.classList.remove('on'); hold = 1; if (ph === 'charge') { p.dim.go(0, 1.5, 1); tws = []; leaving = true; if (cur.mu) cur.mu.fade(.25); if (o.onLeave) o.onLeave(true); root.classList.add('bye3'); later(.35, () => close()); ph = 'leave'; } else off(true); };
  function close(gone) { if (dead) return; dead = true; if (cur && cur.mu) cur.mu.fade(.8); cancelAnimationFrame(raf); document.removeEventListener('keydown', key, true); removeEventListener('resize', measure); root.remove(); B.cv.style.opacity = ''; B.size(1, 1, 1); F.size(1, 1, 1); if (o.onDone) o.onDone(gone); } addEventListener('resize', measure);
  function tick(dt, quiet) {
    if (dead) return; if (started && !root.isConnected) return close(true); S.step(dt); for (const k in p) p[k].step(dt); for (let j = 0; j < tws.length; j++) { const w = tws[j]; if (S.T < w.t) continue; if (w.fn) { const u = Math.min(1, (S.T - w.t) / w.d); w.fn(w.ez(u)); if (u < 1) continue; } tws.splice(j--, 1); if (w.done) w.done(); if (dead) return; }
    if (quiet) return; S.cam.z = p.z.x; const t = S.T - t0, R1 = R * Math.max(0, p.s.x), show = ph === 'show'; B.cv.style.opacity = f4(sat(p.dim.x * 1.02)); if (S.T > sw0 && show) { const u = (S.T - sw0) / .9; sw = u < 1 ? lerp(-1.5, 1.7, E.io2(u)) : -9; if (u > 3.4) sw0 = S.T; }
    S.room(tr, { cy, amt: p.amt.x, ray: p.ray.x, back: (l) => { if (p.halo.x > .01 && ph !== 'charge') { l.sp(0, 0, cy, -8, R * 2.6, R * 2.6, 0, mix3(tr.a, [1, 1, 1], .15), .42 * p.halo.x, 0, 0, .12); if (show) l.sp(14, 5, p.y.x + R1 * .16, -10, R1 * 1.42, R1 * 1.42, 0, [0, 0, 0], .55, .8); } } });
    const L2 = []; if (show) L2.push({ t: cur.t, e: cur.e, x: p.x.x, y: p.y.x + Math.sin(t * 1.3) * 3 * smooth(1, 2, t), R: R1, ry: ang(), rx: p.rx.x + .05 + Math.sin(t * .95 + 1) * .08 * smooth(1, 2, t), rz: Math.exp(-t * 3) * .35, sw: sw > -8 ? sw : 2.6, fl: p.fl.x * 1.5, bk: cur.back ? 'bk' + i % 2 : 0 }); if (prev) L2.push({ t: prev.q.t, e: prev.q.e, x: prev.x, y: prev.y, R: R * prev.s, ry: prev.ry, rx: prev.rx, bk: prev.q.back ? 'bk' + prev.n % 2 : 0 }); S.medal(L2); if (F.lost) return;
    // light in front: what's gathering, the flash, the rings, the sparks
    const c = p.core.x; if (ph === 'charge') { const u = sat(t / cur.ch); for (const q of conv) { const v = sat((u - q.d) / (1 - q.d)); if (v <= 0 || v >= 1) continue; const k = Math.pow(1 - v, 1.7), r = q.r * S.H * .52 * k + 4, a = q.a + q.w * E.in2(v) * 2.2, x = Math.cos(a) * r, y = cy + Math.sin(a) * r, da = a + PI / 2 + 1.0; F.sp(1, x, y, 0, (8 + 34 * v) * (q.s / 4), q.s * .5, da, q.c, Math.min(1, v * 4) * .95, 0, 0, .1); } F.sp(0, 0, cy, 0, 26 + c * 88, 26 + c * 88, 0, mix3(tr.a, [1, 1, 1], .35), c * .95, 1, 0, .2); F.sp(4, 0, cy, 0, 60 + c * 130, 60 + c * 130, S.T * 1.4, mix3(tr.a, [1, 1, 1], .6), c * .8 * (.8 + .2 * Math.sin(S.T * 40)), 0, 0, .1); const rr0 = lerp(S.W * .62, R * .3, E.in2(u)); F.sp(3, 0, cy, 0, rr0, rr0, 0, tr.a, .35 * Math.sin(u * PI), .10, .6, .1); }
    if (ph === 'show') { const f = p.fl.x; if (f > .01) { F.sp(0, 0, cy, 0, R * 3.6, R * 3.6, 0, mix3(tr.a, [1, 1, 1], .55), f * f * 1.1, 1, 0, .2); F.sp(13, 0, cy, 0, S.W * .75, 46, 0, mix3(tr.a, [1, 1, 1], .6), f * 1.2, 0, 0, .1); } for (let j = 0; j < ringN; j++) { const u = (t - j * .11) / (.62 + j * .16); if (u > 0 && u < 1) { const r = R * .7 + E.out3(u) * S.H * (.40 + j * .12); F.sp(3, 0, cy, 0, r, r, 0, mix3(tr.a, [1, 1, 1], .35), .95 * (1 - u) ** 2, .10 + .06 * u, .5, .1); } } for (const q of pulses) { const u = (S.T - q) / .75; if (u < 1) { const r = R * .8 + E.out3(u) * S.H * .36; F.sp(3, 0, cy, 0, r, r, 0, mix3(tr.a, [1, 1, 1], .4), .8 * (1 - u) ** 2, .10 + .05 * u, .5, .1); } } if (cur.fx) { const u = (S.T - cur.fx) / .5; if (u < 1) F.sp(13, 0, uyOf() + 27, 0, S.W * (.35 + .4 * E.out3(u)), 34 * (1 - u) + 4, 0, mix3(tr.a, [1, 1, 1], .55), (1 - u) ** 1.5 * 1.2, 0, 0, .1); } }
    S.parts(F);
    // coins: out of the medal, a little hang, then into the counter one after another
    const CL = []; if (show && bank) { if (!bank.tgt && S.T > (coins[0] ? coins[0].t0 : 0) - .02) { const i0 = bank.pill.querySelector('i').getBoundingClientRect(); bank.tgt = [i0.left + i0.width / 2 - S.W / 2, i0.top + i0.height / 2 - S.H / 2, i0.width / 2]; } for (const c of coins) { if (c.on === 2 || S.T < c.t0 || !bank.tgt) continue; const u = (S.T - c.t0) / c.d; if (u >= 1) { c.on = 2; bank.got++; p.pb.v += 3.2; if (!cur.mu) S.snd('mtick', .34, .84 + .5 * bank.got / bank.N); if (bank.got % 3 === 1) buzz(3); for (let j = 0; j < 3; j++) S.spark(bank.tgt[0], bank.tgt[1], (rnd() - .5) * 260, (rnd() - .7) * 260, .3 + rnd() * .3, 1.8 + rnd() * 1.4, [1, .82, .4], 0); if (bank.got === bank.N) { if (!cur.mu) S.snd('mcoin', .46); accent(1); p.pb.v += 5.5; bank.li = 1; if (o.onReward) o.onReward(cur); } continue; }
        const m = Math.cos(c.a) * c.r, n = cy + Math.sin(c.a) * c.r, k = 1 - u, v = u < .5 ? E.out3(u * 2) * .42 : .42 + .58 * E.in3((u - .5) * 2), q = 1 - v, X = q * q * 0 + 2 * q * v * m * 1.7 + v * v * bank.tgt[0], Y = q * q * cy + 2 * q * v * (n + (n - cy) * .5) + v * v * bank.tgt[1]; CL.push({ x: X, y: Y, s: lerp(c.z, bank.tgt[2], v) * Math.min(1, u * 7), f: c.f + S.T * c.w, a: Math.min(1, u * 8), li: .10 }); F.sp(0, X, Y, 0, 26, 26, 0, [1, .72, .25], .30 * Math.min(1, u * 6), 0, 0, .1); }
      const w = bank.T * bank.got / bank.N; if (bank.shown < w) { bank.shown = Math.min(w, bank.shown + Math.max(1, bank.T * dt * 2.4)); const t2 = '+' + Math.round(bank.shown).toLocaleString('en-US'); if (t2 !== bank.b.textContent) bank.b.textContent = t2; } if (coins.length && S.T > coins[0].t0) css(bank.pill, { transform: 'scale(' + f4(p.pb.x) + ')' }); }
    F.flush(S.U()); if (CL.length) F.coins(CL, [S.W / 2, S.H / 2]);
  }
  function loop(n) { if (dead) return; raf = requestAnimationFrame(loop); const d = Math.max(0, n - last) / 1000; last = Math.max(last, n); S.pace(d); let r = Math.min(.6, d); while (r > .05) { tick(.034, true); if (dead) return; r -= .034; } tick(Math.max(r, 1e-3)); }
  begin(0); last = o.manual ? 0 : performance.now(); tick(1e-3); started = true; if (!o.manual) raf = requestAnimationFrame(loop); return { root, tick, next: () => off(), close, get leaving() { return leaving; }, get phase() { return ph; }, get i() { return i; }, get hold() { return hold; }, get T() { return S.T; } };
}
// ---- looks for the page parts: cards, hints, buttons, the title that slams in ----
const CSS = `
@font-face{font-family:MLFX;font-weight:900;font-style:italic;font-display:block;src:url(__BASE__mlfx.woff2?v=8) format('woff2')}
.mlopen.pfx{position:fixed;top:0;left:0;width:100vw;height:100dvh;z-index:9000;display:block;padding:0;margin:0;overflow:hidden;background:none;opacity:1;transition:none;touch-action:none;overscroll-behavior:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;color:#fff;font-family:Barlow,sans-serif;contain:strict}
@supports not (height:100dvh){.mlopen.pfx{height:100vh}}
.pfx.pfv{position:fixed;top:0;left:0;width:100vw;height:100dvh;z-index:9500;overflow:hidden;touch-action:none;overscroll-behavior:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;color:#fff;font-family:Barlow,sans-serif;contain:strict}
@supports not (height:100dvh){.pfx.pfv{height:100vh}}
.pfv .pfx-gb{opacity:0;transition:none}.pfv .cx{box-shadow:none}.pfx-face.f .cx-art>*,.pfx-face.f .cx-hd,.pfx-face.f .cx-lg,.pfx-face.f .cx-big,.pfx-face.f .cx-top{will-change:transform}
.pfv-ft{position:absolute;left:16px;right:16px;bottom:calc(env(safe-area-inset-bottom,0px) + 16px);pointer-events:auto;opacity:0;transform:translateY(16px);transition:opacity .3s .1s,transform .4s .1s cubic-bezier(.2,1.2,.3,1)}.pfv.go .pfv-ft{opacity:1;transform:none}.pfv.bye2 .pfv-ft,.pfv.bye2 .pfv-x,.pfv.bye2 .pfv-tip{opacity:0!important;transition:opacity .15s}
.pfv-x{position:absolute;right:14px;top:calc(env(safe-area-inset-top,0px) + 12px);width:44px;height:44px;padding:0;border-radius:50%;border:1px solid rgba(255,255,255,.2);background:rgba(0,0,0,.4);color:#fff;display:grid;place-items:center;opacity:0;transition:opacity .3s}.pfv.go .pfv-x{opacity:1}.pfv-x:active{background:rgba(255,255,255,.2)}
.pfv-tip{position:absolute;left:0;right:0;text-align:center;font:600 14px Barlow,sans-serif;color:rgba(255,255,255,.75);opacity:0;transition:opacity .35s}.pfv-tip.on{opacity:1}
.pfx.pfu{position:fixed;top:0;left:0;width:100vw;height:100dvh;z-index:9999;overflow:hidden;touch-action:none;overscroll-behavior:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;color:#fff;font-family:Barlow,sans-serif;contain:strict}
@supports not (height:100dvh){.pfx.pfu{height:100vh}}
.pfm .pfx-gb{transition:none}.pfu.bye3 .pfx-ui{opacity:0;transition:opacity .25s}
.pfu-k,.pfu-b,.pfu-go{position:absolute;left:0;right:0;text-align:center}.pfu-k{top:calc(50% + var(--ky,-260px));font:italic 900 23px/1 MLFX,'Barlow Condensed',sans-serif;color:var(--tb);text-shadow:0 1px 10px rgba(0,0,0,.7);opacity:0;will-change:transform,opacity}.pfu-k span{white-space:nowrap}
.pfu-b{top:calc(50% + var(--uy,60px));display:flex;flex-direction:column;align-items:center}
.pfu-n{position:relative;white-space:nowrap;font-size:46px;opacity:0;will-change:transform,opacity}.pfu-n b,.pfu-n i{display:block;padding:.06em .2em .12em .12em;font:italic 900 1em/1 MLFX,'Barlow Condensed',sans-serif;letter-spacing:.005em}.pfu-n i{position:absolute;inset:0;color:rgba(0,0,0,.6);text-shadow:0 3px 0 rgba(0,0,0,.55),0 0 16px var(--tg),0 0 40px var(--tg)}.pfu-n b{position:relative;background:var(--tn);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent}
.pfu-d{max-width:min(330px,84vw);margin-top:8px;font:500 17px/1.38 Barlow,sans-serif;color:rgba(255,255,255,.86);text-shadow:0 1px 8px rgba(0,0,0,.75);text-wrap:balance;opacity:0;will-change:transform,opacity}
.pfu-r{display:flex;align-items:center;justify-content:center;gap:16px;margin-top:20px;height:46px;opacity:0}.pfu-t{padding:0 13px;font:700 15px/30px Barlow,sans-serif;border-radius:999px;color:var(--tb);background:var(--tw);box-shadow:inset 0 0 0 1px var(--tl)}
.pfu-tok{display:flex;align-items:center;gap:7px;transform-origin:20px 50%;font:italic 900 36px/1 MLFX,'Barlow Condensed',sans-serif;color:#ffe08a;text-shadow:0 2px 0 rgba(0,0,0,.5),0 0 18px rgba(255,190,60,.35);will-change:transform}.pfu-tok i{width:40px;height:40px;background:var(--coin) 50% 50%/100% 100% no-repeat}.pfu-tok b{font-weight:900;text-align:left;padding-right:.14em;font-variant-numeric:tabular-nums}
.pfu-go{bottom:calc(env(safe-area-inset-bottom,0px) + 26px);font:600 15px Barlow,sans-serif;color:rgba(255,255,255,.85);text-shadow:0 1px 8px #000;opacity:0}
.pfm.tc{--tb:#b9ffdc;--tg:rgba(47,224,138,.55);--tw:rgba(30,150,92,.30);--tl:rgba(120,255,190,.45);--tn:linear-gradient(180deg,#fff 10%,#d6ffe9 42%,#5fe3a4 60%,#c9ffe3 94%)}
.pfm.tr{--tb:#e6d2ff;--tg:rgba(154,77,255,.75);--tw:rgba(120,60,220,.34);--tl:rgba(200,160,255,.5);--tn:linear-gradient(180deg,#fff 8%,#e3c9ff 40%,#a262ff 58%,#d9b8ff 92%)}
.pfm.tl{--tb:#ffe3a1;--tg:rgba(255,140,20,.75);--tw:rgba(200,110,10,.34);--tl:rgba(255,205,110,.55);--tn:linear-gradient(180deg,#fff 6%,#ffe9b4 34%,#ffb02e 52%,#f08a00 58%,#ffd98a 92%)}
.pfm.tm{--tb:#fff;--tg:rgba(255,63,208,.55);--tw:linear-gradient(100deg,rgba(255,80,80,.38),rgba(255,190,60,.38),rgba(80,220,130,.38),rgba(80,190,255,.38),rgba(200,110,255,.38));--tl:rgba(255,255,255,.4);--tn:linear-gradient(100deg,#ff6b6b,#ffc14a 18%,#fff27a 34%,#63e98d 50%,#5ad6ff 66%,#a58bff 82%,#ff7be0)}
.pfm.off{--tb:#d8dce4;--tg:rgba(0,0,0,0);--tw:rgba(150,158,172,.22);--tl:rgba(210,216,228,.35);--tn:linear-gradient(180deg,#fff 8%,#dfe3ea 42%,#98a0ae 60%,#d3d8e1 94%)}
.pfx canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.pfx-gf{pointer-events:none;z-index:2}.pfx-gb{opacity:0;transition:opacity .42s ease-out}.pfx.go .pfx-gb{opacity:1}
.pfx.bye{opacity:0!important;transition:opacity .28s ease-in!important}
.pfx-cards{position:absolute;inset:0;z-index:1;pointer-events:none;overflow:hidden}
.pfx-face{position:absolute;left:50%;top:50%;transform-origin:50% 50%;will-change:transform;-webkit-backface-visibility:visible;backface-visibility:visible}
.pfx-face>*{margin:0!important}.pfx-face .cx{box-shadow:0 0 0 .5px rgba(0,0,0,.5);cursor:default;content-visibility:visible}.pfx-face .mlc,.pfx-face .mlc *,.pfx-face .mlc::before,.pfx-face .mlc::after{animation:none!important;transition:none!important}
.pfx-face .mlc-hero,.pfx-face .mlc-who,.pfx-face .mlc-ft{-webkit-transform:none!important;transform:none!important;isolation:auto!important}
.pfx-face.f .mlc:not(.tc) .mlc-ser,.pfx-face.f .cx:not(.cx-c) .cx-ser{will-change:transform,opacity}
.pfx-face .mlc{box-shadow:0 0 0 .5px rgba(0,0,0,.5)!important;cursor:default}.pfx-face .mlc.tm::after,.pfx-face .mlc.tu::after{display:none}
.pfx-face.b img{display:block;width:100%;height:100%;border-radius:5.6%/3.8%}
.pfx-slot{position:absolute;left:50%;top:50%;box-sizing:border-box;border-radius:6px;border:1.5px solid rgba(255,255,255,.16);background:rgba(0,0,0,.28);opacity:0;transition:opacity .35s,border-color .3s}
.pfx-slot.on{opacity:1}.pfx-slot.got{border-color:var(--sc);transition-delay:0s!important}
.pfx-ui{position:absolute;inset:0;z-index:3;pointer-events:none;box-sizing:border-box;padding:env(safe-area-inset-top,0) 0 env(safe-area-inset-bottom,0)}
.pfx-ui button{pointer-events:auto}
.pfx-hint{position:absolute;left:0;right:0;top:calc(50% + var(--hy,280px));display:flex;flex-direction:column;align-items:center;gap:12px;opacity:0;transform:translateY(8px);transition:opacity .3s,transform .3s;font:700 16px Barlow,sans-serif;letter-spacing:.01em;text-shadow:0 1px 8px rgba(0,0,0,.8)}
.pfx-hint.on{opacity:1;transform:none}.pfx-hint i{position:relative;width:128px;height:4px;border-radius:4px;background:linear-gradient(90deg,rgba(255,255,255,.06),rgba(255,255,255,.3),rgba(255,255,255,.06))}
.pfx-hint i::after{content:'';position:absolute;top:-9px;left:0;width:22px;height:22px;border-radius:50%;background:radial-gradient(circle,#fff 0 34%,rgba(255,220,140,.55) 40%,rgba(255,220,140,0) 70%);animation:pfxswipe 1.7s cubic-bezier(.6,0,.2,1) infinite}
@keyframes pfxswipe{0%{transform:translateX(-6px);opacity:0}18%{opacity:1}72%{opacity:1}100%{transform:translateX(112px);opacity:0}}
.pfx-next{position:absolute;left:0;right:0;top:calc(50% + var(--ny,240px));text-align:center;font:600 15px Barlow,sans-serif;color:rgba(255,255,255,.78);opacity:0;transition:opacity .3s;text-shadow:0 1px 8px #000}.pfx-next.on{opacity:1}
.pfx-skip{position:absolute;right:14px;top:calc(env(safe-area-inset-top,0px) + 12px);min-width:64px;height:44px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,.22);background:rgba(0,0,0,.34);color:#fff;font:700 15px Barlow,sans-serif;opacity:0;visibility:hidden;transition:opacity .3s,visibility .3s,background .15s;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.pfx-skip.on{opacity:1;visibility:visible}.pfx-skip:active{background:rgba(255,255,255,.2)}
.pfx-ban{position:absolute;left:50%;top:50%;opacity:0;white-space:nowrap;will-change:transform,opacity;pointer-events:none}
.pfx-ban b,.pfx-ban i{display:block;padding:.06em .18em .1em .1em;font:italic 900 66px/1 MLFX,'Barlow Condensed',sans-serif;letter-spacing:.02em;text-transform:uppercase}.pfx-ban i{position:absolute;inset:0;color:rgba(0,0,0,.55);text-shadow:0 3px 0 rgba(0,0,0,.6),0 0 14px var(--g),0 0 34px var(--g)}.pfx-ban b{position:relative;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent}
.pfx-ban.tr{--g:rgba(154,77,255,.75)}.pfx-ban.tr b,.pfx-ban.tr i{font-size:44px}.pfx-ban.tr b{background-image:linear-gradient(180deg,#fff 8%,#e3c9ff 40%,#a262ff 58%,#d9b8ff 92%)}
.pfx-ban.tl{--g:rgba(255,106,10,.8)}.pfx-ban.tl b{background-image:linear-gradient(180deg,#fff 6%,#ffe3a1 34%,#ff9a1f 52%,#ff5a00 58%,#ffc35c 92%)}
.pfx-ban.tm{--g:rgba(255,63,208,.6)}.pfx-ban.tm b,.pfx-ban.tm i{font-size:72px}.pfx-ban.tm b{background-image:linear-gradient(100deg,#ff5b5b,#ffc14a 18%,#fff27a 34%,#63e98d 50%,#5ad6ff 66%,#a58bff 82%,#ff7be0)}
.pfx-ban.tu{--g:rgba(255,214,120,.9)}.pfx-ban.tu b,.pfx-ban.tu i{font-size:78px;letter-spacing:.05em}.pfx-ban.tu b{background-image:linear-gradient(180deg,#fff 10%,#fff6d8 40%,#e8b84c 56%,#fff3cf 92%)}
.pfx-sum{position:absolute;inset:0;pointer-events:none}.pfx-sum>*{opacity:0;transition:opacity .35s,transform .45s cubic-bezier(.2,1.2,.3,1)}.pfx-sum.on>*{opacity:1}
.pfx-h{position:absolute;left:0;right:0;top:calc(env(safe-area-inset-top,0px) + 20px);text-align:center;transform:translateY(-10px)}.pfx-sum.on .pfx-h{transform:none}
.pfx-h b{font:italic 900 34px/1 MLFX,'Barlow Condensed',sans-serif;letter-spacing:.01em;text-shadow:0 2px 10px rgba(0,0,0,.7)}
.pfx-sum:not(.live) .pfx-hit,.pfx-sum:not(.on) button{pointer-events:none!important}.pfx-hit{position:absolute;left:50%;top:50%;padding:0;border:0;background:none;border-radius:12px;-webkit-tap-highlight-color:transparent}
.pfx-live{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.pfx-hit:focus-visible,.pfx-ui .pb:focus-visible,.pfx-skip:focus-visible{outline:2px solid #ffd667;outline-offset:3px}
.pfx-new{position:absolute;left:50%;top:50%;height:19px;padding:0 7px;border-radius:999px;background:linear-gradient(180deg,#fff3b8,#f7c23c);color:#231700;font:800 11px/19px Barlow,sans-serif;letter-spacing:.02em;box-shadow:0 2px 6px rgba(0,0,0,.55);pointer-events:none}
.pfx-sell{position:absolute;left:50%;top:50%;height:32px;padding:0;border-radius:999px;border:1px solid rgba(255,255,255,.24);background:rgba(20,18,16,.72);color:#fff;font:700 13px Barlow,sans-serif;display:flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap}
.pfx-sell::after{content:'';position:absolute;inset:-6px 0}.pfx-sell:active{background:rgba(255,255,255,.2)}.pfx-sell:disabled{border-color:transparent;background:none;color:#ffd667}
.pfx-ft{position:absolute;left:16px;right:16px;bottom:calc(env(safe-area-inset-bottom,0px) + 18px);display:flex;gap:10px;justify-content:center;transform:translateY(14px)}.pfx-sum.on .pfx-ft{transform:none}
.pfx .pb{flex:1 1 0;max-width:320px;min-height:52px;padding:0 12px;white-space:nowrap;border-radius:14px;border:1px solid rgba(255,255,255,.26);background:rgba(20,18,16,.72);color:#fff;font:700 17px Barlow,sans-serif}.pfx .pb.p{border-color:transparent;background:linear-gradient(180deg,#ffe08a,#f2b92c);color:#1d1500}.pfx .pb.p:not(:last-child){flex-grow:1.75}.pfx .pb:active{transform:scale(.97)}
`;
let styled = false; const style = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.id = 'pfxcss'; let css = CSS.replace('__BASE__', KIT.base); /* the page may have the title font already: asking for it twice would blank every title while it loads again */ try { for (const f of document.fonts) if (/^["']?MLFX/.test(f.family)) { css = css.replace(/@font-face\{[^}]*\}/, ''); break; } } catch (e) {} s.textContent = css; document.head.append(s); try { document.fonts.load('italic 900 40px MLFX'); } catch (e) {} };
// ---- what the site calls ----
const SOUNDS = ['lift', 'crk1', 'crk2', 'crk3', 'rip', 'zip1', 'zip2', 'zip3', 'zip4', 'zip5', 'zip6', 'burst', 'rise', 'tick', 'land', 'flip1', 'flip2', 'flip3', 'tink', 'whoosh', 'tray', 'stamp', 'sum', 'r_up', 'r_hit', 'coin', 'spin', 'l_up', 'l_hit', 'm_up', 'm_hit', 'u_up', 'u_hit'];
// All the sounds come down as one small file: a list of names and sizes, then the clips end to end.
const SOUNDS_A = ['whoosh', 'mrise', 'mhit', 'mwhirl', 'mslam', 'mtick', 'mcoin']; // earning an achievement: its own small file, so nobody waits on the packs' sounds
function soundPack(f) { f = f || 'snd.bin'; KIT.pack = KIT.pack || {}; return KIT.pack[f] = KIT.pack[f] || fetch(KIT.base + f + '?v=' + VER).then((r) => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then((b) => { const n = new DataView(b).getUint32(0, true), L = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), m = {}; let at = 4 + n; L.forEach(([k, z]) => { m[k] = b.slice(at, at + z); at += z; }); return m; }).catch(() => { KIT.pack[f] = null; return {}; }); }
function loadSound(n, ctx, file) {
  const k = KIT.snd[n] = KIT.snd[n] || {}; if (k.buf || k.busy || !ctx) return k.busy;
  return k.busy = soundPack(file).then((m) => { if (!m[n]) throw 0; return new Promise((ok, no) => { const p = ctx.decodeAudioData(m[n].slice(0), ok, no); if (p && p.catch) p.catch(no); }); }).then((buf) => { const d = buf.getChannelData(0); let i = 0; const top = Math.min(d.length, buf.sampleRate * .09 | 0); while (i < top && Math.abs(d[i]) < .0035) i++; k.lead = i >= top ? 0 : Math.max(0, i / buf.sampleRate - .001); k.buf = buf; k.busy = null; }).catch(() => { k.busy = null; });
}
const VER = '8';
let probe = null;
// Can this phone do it at all? Checked once, with a tiny throwaway drawing.
function supported() { if (probe != null) return probe; try { probe = !!(window.WebGL2RenderingContext && document.createElement('canvas').getContext('webgl2')); } catch (e) { probe = false; } return probe; }
// Everything slow happens here, before anybody taps anything.
async function prepare(o) { KIT.base = o.base || KIT.base; if (!supported()) return false; style(); const kinds = [...new Set((o.kinds || []).map((k) => KINDS[k] || 'reg'))]; const jobs = [loadImg('back.webp').catch(() => {})]; kinds.forEach((k) => jobs.push(loadImg(k + '.webp').catch(() => {}), loadImg(k + '-map.webp').catch(() => {}))); if (o.sound !== false) jobs.push(soundPack()); if (o.ctx) SOUNDS.forEach((n) => { const j = loadSound(n, o.ctx); if (j) jobs.push(j); }); await Promise.all(jobs); if (o.warm) { try { const L = layers(); await new Promise((r) => setTimeout(r, 800)); /* the graphics chip compiles on its own meanwhile */ L.b.prog('bg'); L.b.prog('pack'); L.b.prog('spr'); L.f.prog('pack'); L.f.prog('spr'); L.f.prog('card'); } catch (e) { probe = false; console.warn('FX ' + e.message); return false; } } return true; }
async function open(o) { KIT.base = o.base || KIT.base; if (!supported()) throw new Error('no webgl2'); style(); if (o.audio && o.audio.ctx && !(o.audio.off && o.audio.off())) { const c = o.audio.ctx(); if (c) SOUNDS.forEach((n) => loadSound(n, c)); } await Promise.all([dress(o.kind, o.season), loadImg('back.webp')]); const L = layers(); ['bg', 'pack', 'spr'].forEach((k) => L.b.prog(k)); ['pack', 'spr', 'card'].forEach((k) => L.f.prog(k)); return openPack(o); }
async function show(o) { KIT.base = o.base || KIT.base; if (!supported()) throw new Error('no webgl2'); style(); if (o.audio && o.audio.ctx && !(o.audio.off && o.audio.off())) { const c = o.audio.ctx(); if (c) ['whoosh', 'flip1', 'flip2', 'flip3', 'coin'].concat(o.grand ? ['stamp', 'l_hit'] : []).forEach((n) => loadSound(n, c)); } const L = layers2(); L.b.prog('bg'); L.b.prog('spr'); L.f.prog('card'); return showCard(o); }
async function warmShow(o) { KIT.base = o.base || KIT.base; if (!supported()) return false; style(); try { const L = layers2(); await new Promise((r) => setTimeout(r, 700)); L.b.prog('bg'); L.b.prog('spr'); L.f.prog('card'); } catch (e) { return false; } return true; }
// medals: the ones on the page, one in your hand, and the moment you earn it
const sounds = (o) => { if (o.audio && o.audio.ctx && !(o.audio.off && o.audio.off())) { const c = o.audio.ctx(); if (c) SOUNDS_A.forEach((n) => loadSound(n, c, 'ach.bin')); } }, coinStrip = (o) => o.coins ? (KIT.strip = KIT.strip || new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { KIT.strip = null; ok(null); }; i.src = o.coins; })) : Promise.resolve(null);
// wait for the graphics chip to finish compiling on its own, so asking for the result doesn't freeze the page
async function compiled(l, keys) { const gl = l.gl, x = gl.getExtension('KHR_parallel_shader_compile'); if (l.done) return; if (x) { const t = performance.now(); while (performance.now() - t < 4000 && !keys.every((k) => gl.getProgramParameter(l.pr[k].p, x.COMPLETION_STATUS_KHR))) await new Promise((r) => setTimeout(r, 24)); } else await new Promise((r) => setTimeout(r, 500)); l.done = true; }
function medals(o) { if (!supported()) throw new Error('no webgl2'); return o.easy ? medalEasy(o) : medalGrid(o); }
let gridP = null; function warmGrid() { if (!supported()) return Promise.resolve(false); if (gridP && KIT.grid && !KIT.grid.lost) return gridP; const G = gridLayer(); return gridP = compiled(G, ['med', 'mmap', 'mblur']).then(() => { G.cut(); return true; }); }
async function medal(o) { KIT.base = o.base || KIT.base; if (!supported()) throw new Error('no webgl2'); style(); sounds(o); if (o.medal.back) try { await Promise.race([document.fonts.load('italic 900 40px MLFX'), new Promise((r) => setTimeout(r, 400))]); } catch (e) {} if (o.alive && !o.alive()) return null; return medalView(o); }
async function warmMedals(o) { KIT.base = o.base || KIT.base; if (!supported()) return false; style(); try { const L = medLayers(); sounds(o); const [im] = await Promise.all([coinStrip(o), compiled(L.b, ['bg', 'spr']), compiled(L.f, ['med', 'mmap', 'mblur', 'spr', 'coin'])]); ['bg', 'spr'].forEach((k) => L.b.prog(k)); ['spr', 'coin', 'med'].forEach((k) => L.f.prog(k)); L.f.cut(); if (im && !L.f.tx.coin) L.f.strip(im); try { await document.fonts.load('italic 900 40px MLFX'); } catch (e) {} return true; } catch (e) { console.warn('FX ' + e.message); return false; } }
const MUS_V = '1'; // the four pieces of music, each fetched only when that tier is earned
function loadMusic(t, c) { KIT.mus = KIT.mus || {}; const k = KIT.mus[t] = KIT.mus[t] || {}; if (k.buf) return Promise.resolve(k); if (k.busy) return k.busy; return k.busy = fetch(KIT.base + 'ach_' + t + '.mp3?v=' + MUS_V).then((r) => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then((b) => new Promise((y, n) => c.decodeAudioData(b, y, n))).then((b) => { const x = b.getChannelData(0), top = Math.min(x.length, b.sampleRate * .12); let i = 0; while (i < top && Math.abs(x[i]) < .009) i++; k.lead = i < top ? i / b.sampleRate : 0; k.buf = b; k.busy = null; return k; }).catch(() => { k.busy = null; return null; }); }
async function warmMusic(o) { KIT.base = o.base || KIT.base; const a = o.audio; if (!a || !a.ctx || (a.off && a.off())) return; const c = a.ctx(); if (c) await Promise.race([Promise.all([...new Set(o.list.map((q) => q.t))].map((t) => loadMusic(t, c))), new Promise((r) => setTimeout(r, 3000))]); }
async function unlock(o) { KIT.base = o.base || KIT.base; if (!supported()) throw new Error('no webgl2'); const mu = o.music === false ? null : warmMusic(o); if (!(await warmMedals(o))) throw new Error('medals'); await mu; if (o.alive && !o.alive()) return null; return medalUnlock(o); }
return { open, show, warmShow, prepare, medals, medal, unlock, warmMedals, warmGrid, supported, KIT, seed: (n) => { seed = n >>> 0; }, VER };
})();
