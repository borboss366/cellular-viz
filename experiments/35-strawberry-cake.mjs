// 35 · Strawberry Cake: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=35-strawberry-cake. Its adapter is the HOST export at the end.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1), from the user's cake video of 6-8 Dec:
//   reference  a white party cake on a pale plate, a bakery advert at night: frosting rosettes and four strawberries
//              on top, two layers of strawberry jam and cream inside; a chef's knife cuts it to the music, in half,
//              quarters, 8ths and 16ths, and the pieces hop apart to show the inside, then jump back together
//   palette    a dark plum room #160a22 (true black at the corners); the cake white #fff6ee with jam red #c8102e and
//              strawberries #d90a1f; lights pink #ff4d9e (rim) and blue #4fa0ff (fill); the bokeh lights behind are pink,
//              blue and amber. The colour knob turns it to candlelight: amber rim #ffa040, ember fill #b03a2e
//   light      a warm key from above left with soft shadows, a pink rim light from behind that outlines the cake, the
//              steel blade's glint; the bright things are the frosting's lit side, the jam's gloss and the bokeh
//   motion     within a beat: the cake (or each piece) hops and lands with a squash and a wobble; across a bar: the
//              knife's strokes on the beats, the pieces hopping in turn (halves on beats, 8ths on eighths, 16ths on
//              sixteenths); across the 20-bar cycle: whole, halves, quarters, 8ths, 16ths, then whole again, with the
//              camera turning once round the plate
//   kick       the landing squash and the rim light's glow on each kick, the bokeh lights flare on each section's
//              first beat. No beat: no hops; the music's own kicks wobble the cake, the cuts still follow the clock
// Drawing: one raymarched pass (distance fields: the cake pieces as wedges, the plate, the knife, crumbs; soft shadows,
// ambient occlusion, one reflection off the plate and the table) into a float target at the render scale, then the
// final pass (vignette, ACES, sRGB by hand, ±0.5/255 dither).
import * as M from './35-strawberry-cake-math.mjs';

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const SCENE_FS = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uRes;
uniform float uSeed, uCrumbT, uRim, uBokeh, uExposure;
uniform int uN;                // wedge pieces: 2, 4, 8, 16
uniform int uZero;             // 0, but the compiler can't know: loops over map() stay loops (one inlined copy each)
uniform vec4 uPiece[16];       // per piece: slide out along its bisector, turn (halves only), hop, y scale
uniform vec4 uKnife;           // blade bottom y, tilt, visible, yaw
uniform vec4 uCam;             // azimuth, elevation, distance, target y
uniform vec3 uRimC, uFilC, uKeyC, uBok0, uBok1, uBok2, uRoom;
uniform vec4 uCrumb[${M.N_CRUMBS}];   // x, y, z, radius (0: none)
out vec4 o;

const float R = 1.0, H = 0.9, BASE = 0.05;
const float PI = 3.14159265;

float hash(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float fbm(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*noise(p); p*=2.03; a*=0.5; } return s; }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
float smin(float a, float b, float k){ float h = clamp(0.5+0.5*(b-a)/k,0.0,1.0); return mix(b,a,h)-k*h*(1.0-h); }
float sdRoundCyl(vec3 p, float r, float h, float rr){
  vec2 d = vec2(length(p.xz)-r+rr, abs(p.y-h*0.5)-h*0.5+rr);
  return min(max(d.x,d.y),0.0)+length(max(d,0.0))-rr;
}
float sdBox(vec3 p, vec3 b){ vec3 q=abs(p)-b; return length(max(q,0.0))+min(max(q.x,max(q.y,q.z)),0.0); }

// materials (-1: a bounding proxy, a safe step but not a surface: shadows and occlusion ignore it): 1 frosting, 2 cut face, 3 strawberry, 4 leaf, 5 plate, 6 table, 7 blade, 8 handle, 9 crumb, 10 jam drop
vec3 gQ;
float gCap;   // how far a march step may go before it could reach a piece map() did not check
const float PHI0 = -1.5707963;   // the first cut runs along x = 0

vec2 cakeWhole(vec3 q){
  float d = sdRoundCyl(q, R, H, 0.06);
  d += 0.004*sin(atan(q.z,q.x)*22.0 + q.y*6.0) * smoothstep(0.3,0.85,q.y);   // a soft ripple in the side frosting
  vec2 res = vec2(d, 1.0);
  // piped rosettes round the rim
  float N = 14.0, sec = 2.0*PI/N, a = atan(q.z,q.x);
  float ai = (floor(a/sec)+0.5)*sec;
  vec3 lp = q - vec3(cos(ai)*0.83, H+0.035, sin(ai)*0.83);
  float sw = atan(lp.z, lp.x);
  float ros = length(lp*vec3(1.0,1.25,1.0)) - 0.085 - 0.013*sin(sw*7.0 + lp.y*55.0);
  ros = smin(ros, length(lp-vec3(0,0.07,0)) - 0.035, 0.04);
  res.x = smin(res.x, ros*0.75, 0.025);
  if (q.y < H - 0.1) return res;   // the strawberries sit on top: skip them low down
  for (int k=0;k<4;k++){   // strawberries, tip up, kept off the cut planes
    float ang = PI*0.25 + float(k)*PI*0.5;
    vec3 sp = q - vec3(cos(ang)*0.42, H+0.11, sin(ang)*0.42);
    sp.xz = rot(float(k)*1.3) * sp.xz;
    float rr = 0.13*(1.0 - 0.55*smoothstep(-0.06,0.17,sp.y));
    float s = (length(vec3(sp.x, sp.y*0.82, sp.z)) - rr)*0.7;
    if (s < res.x) res = vec2(s, 3.0);
    vec3 lf = sp - vec3(0,-0.085,0);
    float la = atan(lf.z, lf.x);
    float leaf = max(length(lf.xz) - (0.10 + 0.05*cos(la*5.0)), abs(lf.y + 0.02*length(lf.xz)) - 0.008);
    if (leaf < res.x) res = vec2(leaf*0.8, 4.0);
  }
  return res;
}

// piece k of N: a wedge of the cake, moved by its uPiece transform; lq gets the local, unsquashed point
vec2 cakePiece(vec3 p, int k, out vec3 lq){
  float w = 2.0*PI/float(uN);
  float a0 = PHI0 + float(k)*w, a1 = a0 + w, bm = a0 + 0.5*w;
  vec4 P = uPiece[k];
  vec3 q = p;
  q.xz -= P.x * vec2(cos(bm), sin(bm));
  vec3 piv = vec3(0.0, 0.0, -0.95);
  q -= piv; q.xz = rot(P.y) * q.xz; q += piv;
  q.y -= BASE + P.z;
  float sy = P.w, sxz = inversesqrt(sy);
  vec3 qs = vec3(q.x/sxz, q.y/sy, q.z/sxz);
  lq = qs;
  float cut = max(dot(qs.xz, vec2(sin(a0), -cos(a0))), dot(qs.xz, vec2(-sin(a1), cos(a1))));
  // the wedge of a cylinder that holds the piece (strawberries and all): away from it, its distance stands in
  float hull = max(sdRoundCyl(qs, R + 0.01, H + 0.26, 0.0), cut);
  if (hull > 0.06) return vec2(hull * min(sy, sxz), -1.0);
  vec2 c = cakeWhole(qs);
  if (cut > c.x) c = vec2(cut, 2.0);
  c.x *= min(sy, sxz);
  return c;
}

vec2 knife(vec3 p){
  if (uKnife.z < 0.5) return vec2(1e5, 7.0);
  vec3 k = p - vec3(0.0, uKnife.x, 0.0);
  k.xz = rot(uKnife.w) * k.xz;
  k.yz = rot(uKnife.y) * k.yz;
  // the blade's profile in (z, y): spine at y .62, edge at y 0 curving up to the tip at z -1.5
  float zb = -0.5;
  float edge = k.z < zb ? 0.62*pow(clamp((zb-k.z)/1.0,0.0,1.0),1.6) : 0.0;
  float prof = max(max(edge - k.y, k.y - 0.62), max(-1.5 - k.z, k.z - 1.15));
  float th = 0.002 + 0.018*clamp(k.y/0.62,0.0,1.0);
  float blade = max(prof*0.6, abs(k.x) - th);
  vec2 res = vec2(blade, 7.0);
  vec3 hp = k - vec3(0.0, 0.47, 1.62);
  float handle = sdBox(hp, vec3(0.045, 0.085, 0.45)) - 0.03;
  float bolster = sdBox(k - vec3(0.0, 0.42, 1.17), vec3(0.03, 0.2, 0.03)) - 0.01;
  if (bolster < res.x) res = vec2(bolster, 7.0);
  if (handle < res.x) res = vec2(handle, 8.0);
  return res;
}

vec2 map(vec3 p){
  gCap = 1e5;
  vec2 res = vec2(p.y, 6.0);   // the table
  float plate = sdRoundCyl(p, 1.9, BASE, 0.02);
  plate = max(plate, -(sdRoundCyl(p - vec3(0,BASE-0.012,0), 1.72, 0.2, 0.02)));
  if (plate < res.x) res = vec2(plate, 5.0);
  // the pieces stay inside a cylinder of radius 2.5 and height 2.6 (spread, turn, hop and squash at their caps) (spread, hop and stretch at their caps): outside it
  // that cylinder's distance stands in for theirs, which is most of every ray
  float bound = length(vec2(max(length(p.xz) - 2.5, 0.0), max(p.y - 2.6, 0.0)));
  if (bound > 0.05) { if (bound < res.x) res = vec2(bound, -1.0); }
  else {
    // A moved wedge stays inside its own sector (the halves turn, so they check every piece). For 8 and 16 pieces a
    // point checks its own sector and both neighbours, and the step is capped at the distance out of those three
    // sectors, so a ray never jumps over a piece it did not check.
    vec3 lq;
    if (uN <= 4) {
      for (int k=0;k<4;k++){ if (k >= uN) break; vec2 c = cakePiece(p, k, lq); if (c.x < res.x) { res = c; gQ = lq; } }
    } else {
      float w = 2.0*PI/float(uN);
      int kc = int(floor(mod(atan(p.z,p.x) - PHI0, 2.0*PI) / w));
      for (int j=-1;j<=1;j++){
        int k = (kc + j + uN) % uN;
        vec2 c = cakePiece(p, k, lq); if (c.x < res.x) { res = c; gQ = lq; }
      }
      float lo = PHI0 + float(kc-1)*w, hi = PHI0 + float(kc+2)*w;
      float exitCone = max(min(dot(p.xz, vec2(-sin(lo), cos(lo))), dot(p.xz, vec2(sin(hi), -cos(hi)))), 0.0);
      gCap = exitCone + 0.004;
    }
  }
  vec2 kn = knife(p);
  if (kn.x < res.x) { res = kn; }
  if (uCrumbT > 0.0) {
    for (int i=0;i<${M.N_CRUMBS};i++){
      vec4 c = uCrumb[i];
      if (c.w <= 0.0) continue;
      vec3 dc = p - c.xyz; float d = length(dc) - c.w;
      if (d < 0.02) d = length(dc) - c.w*(0.8 + 0.4*noise(dc*90.0 + float(i)*7.0));   // lumpy, close up only
      if (d < res.x) res = vec2(d, i < 3 ? 10.0 : 9.0);
    }
  }
  return res;
}

// the cake for shadows and occlusion: each piece as its wedge of a plain cylinder (rosettes and strawberries left out),
// the knife; no plate or table (they only receive). A tenth of map()'s cost, and shadows are soft anyway
// (as the reflected ray's cake: material 2 on the cut faces, 1 on the shell, gQ the piece-local point, as map() sets them)
vec2 pieceLite(vec3 p, int k, out vec3 lq){
  float w = 2.0*PI/float(uN);
  float a0 = PHI0 + float(k)*w, a1 = a0 + w, bm = a0 + 0.5*w;
  vec4 P = uPiece[k];
  vec3 q = p;
  q.xz -= P.x * vec2(cos(bm), sin(bm));
  vec3 piv = vec3(0.0, 0.0, -0.95);
  q -= piv; q.xz = rot(P.y) * q.xz; q += piv;
  q.y -= BASE + P.z;
  float sy = P.w, sxz = inversesqrt(sy);
  vec3 qs = vec3(q.x/sxz, q.y/sy, q.z/sxz);
  float cut = max(dot(qs.xz, vec2(sin(a0), -cos(a0))), dot(qs.xz, vec2(-sin(a1), cos(a1))));
  float cyl = sdRoundCyl(qs, R, H, 0.06);
  lq = qs;
  // 0.012 inside the real surface, so a point on the real cake never shadows itself
  return vec2((max(cyl, cut) + 0.012) * min(sy, sxz), cut > cyl && P.x + abs(P.y) > 0.005 ? 2.0 : 1.0);   // a closed seam reads as shell
}
vec2 mapLite(vec3 p){
  gCap = 1e5;
  float bound = length(vec2(max(length(p.xz) - 2.5, 0.0), max(p.y - 2.6, 0.0)));
  vec2 res = vec2(1e5, -1.0);
  vec3 lq;
  if (bound > 0.05) res = vec2(bound, -1.0);
  else if (uN <= 4) {
    for (int k=0;k<4;k++){ if (k >= uN) break; vec2 c = pieceLite(p, k, lq); if (c.x < res.x) { res = c; gQ = lq; } }
  } else {
    float w = 2.0*PI/float(uN);
    int kc = int(floor(mod(atan(p.z,p.x) - PHI0, 2.0*PI) / w));
    for (int j=-1;j<=1;j++){ vec2 c = pieceLite(p, (kc + j + uN) % uN, lq); if (c.x < res.x) { res = c; gQ = lq; } }
    float lo = PHI0 + float(kc-1)*w, hi = PHI0 + float(kc+2)*w;
    gCap = max(min(dot(p.xz, vec2(-sin(lo), cos(lo))), dot(p.xz, vec2(sin(hi), -cos(hi)))), 0.0) + 0.004;
  }
  vec2 kn = knife(p);
  if (kn.x < res.x) res = kn;
  return res;
}

vec3 calcNormal(vec3 p){   // the tetrahedron of four map() calls, as a loop: one copy of map() for the compiler
  vec3 n = vec3(0.0);
  for (int i=uZero;i<4;i++){ vec3 e = 0.5773*(2.0*vec3(float(((i+3)>>1)&1), float((i>>1)&1), float(i&1)) - 1.0); n += e*map(p + 0.0007*e).x; }
  return normalize(n);
}
vec3 calcNormalLite(vec3 p){   // the reflected cake's normal: the plain wedges are enough at 12-45 %
  vec3 n = vec3(0.0);
  for (int i=uZero;i<4;i++){ vec3 e = 0.5773*(2.0*vec3(float(((i+3)>>1)&1), float((i>>1)&1), float(i&1)) - 1.0); n += e*mapLite(p + 0.002*e).x; }
  return normalize(n);
}

vec2 march(vec3 ro, vec3 rd, int steps){
  float t = 0.02;
  for (int i=uZero;i<110;i++){
    if (i >= steps) break;
    vec2 h = map(ro + rd*t);
    if (h.x < 0.0004*t) return vec2(t, h.y);
    t += min(h.x, max(gCap, 0.004));
    if (t > 40.0) break;
  }
  return vec2(-1.0, 0.0);
}

// the reflected ray: the plain cake (mapLite), the plate and the table as planes it can't see from the plate
vec2 marchLite(vec3 ro, vec3 rd, int steps){
  float t = 0.02;
  for (int i=uZero;i<48;i++){
    if (i >= steps) break;
    vec2 h = mapLite(ro + rd*t);
    if (h.x < 0.0008*t && h.y > 0.0) return vec2(t, h.y);
    t += min(h.x, max(gCap, 0.006));
    if (t > 12.0) break;
  }
  return vec2(-1.0, 0.0);
}

float shadow(vec3 ro, vec3 rd, int steps, float minStep){
  float res = 1.0, t = 0.02;
  for (int i=uZero;i<16;i++){
    if (i >= steps) break;
    vec2 hm = mapLite(ro + rd*t); float h = hm.x;
    if (hm.y > 0.0) res = min(res, 10.0*h/t);
    t += clamp(min(h, gCap), minStep, 0.3);
    if (res < 0.002 || t > 8.0) break;
  }
  return clamp(res, 0.0, 1.0);
}
float ao(vec3 p, vec3 n){
  float o = 0.0, s = 1.0;
  for (int i=uZero;i<3;i++){ float h = 0.015 + 0.09*float(i); vec2 hm = mapLite(p+n*h); o += (h - (hm.y > 0.0 ? hm.x : h))*s; s *= 0.8; }
  return clamp(1.0 - 2.2*o, 0.0, 1.0);
}

// the room behind: dark, with soft bokeh lights (seeded), which flare on the crash
vec3 env(vec3 rd){
  float y = rd.y;
  vec3 col = mix(uRoom*0.27, uRoom, smoothstep(-0.2,0.6,y));
  float az = atan(rd.z, rd.x), el = asin(clamp(rd.y,-1.0,1.0));
  vec2 g = vec2(az*5.0, el*5.0);
  vec2 cell = floor(g), f = fract(g) - 0.5;
  float h = hash(vec3(cell, 2.0 + uSeed));
  vec2 off = vec2(hash(vec3(cell,5.0 + uSeed)), hash(vec3(cell,7.0 + uSeed))) - 0.5;
  float r = 0.18 + 0.12*h;
  float disc = smoothstep(r, r - 0.04, length(f - off*0.4));
  vec3 bc = h < 0.33 ? uBok0 : h < 0.66 ? uBok1 : uBok2;
  col += bc * disc * (0.035 + 0.16*uBokeh*step(0.4,h)) * smoothstep(-0.1,0.3,y);
  col += uRimC * 1.2 * pow(max(dot(rd, normalize(vec3(0.7,0.35,-0.8))),0.0), 30.0);
  return col;
}

// the inside of the cake, as the cut face shows it, by local height y and position
vec3 cutColor(vec3 q, out float gloss){
  gloss = 0.1;
  float r = length(q.xz);
  vec3 frost = vec3(1.0, 0.985, 0.97);
  if (q.y > H - 0.01) {
    vec2 sc = vec2(0.0); float best = 1e5;
    for (int k=0;k<4;k++){ float ang = PI*0.25 + float(k)*PI*0.5; vec2 c = vec2(cos(ang), sin(ang))*0.42;
      float dd = length(q.xz - c); if (dd < best) { best = dd; sc = c; } }
    if (best < 0.15) { gloss = 0.7;
      float rr = length(vec2(best, (q.y - H - 0.11)*0.8));
      return mix(vec3(1.0,0.82,0.8), vec3(0.85,0.08,0.14), smoothstep(0.03, 0.1, rr)); }
  }
  if (r > R - 0.055 || q.y > H - 0.065) { gloss = 0.25; return frost; }
  float w = 0.007*sin(q.z*9.0 + q.y*3.0) + 0.012*(noise(q*vec3(1,1,14.0)) - 0.5);
  float y = q.y + w;
  // layers: sponge | cream | jam | sponge | cream | jam | sponge
  float jam1 = smoothstep(0.004,0.0,abs(y-0.315)-0.042);
  float jam2 = smoothstep(0.004,0.0,abs(y-0.635)-0.042);
  float cream1 = smoothstep(0.004,0.0,abs(y-0.262)-0.016);
  float cream2 = smoothstep(0.004,0.0,abs(y-0.582)-0.016);
  float n = fbm(q*38.0);   // white sponge with crumb holes
  float holes = smoothstep(0.42, 0.30, n);
  vec3 sponge = mix(vec3(0.96,0.91,0.80), vec3(0.74,0.61,0.44), holes*0.75);
  sponge *= 0.92 + 0.08*noise(q*120.0);
  float soak = exp(-max(min(abs(y-0.315), abs(y-0.635))-0.042,0.0)/0.02);   // the jam soaks a little into the sponge
  sponge = mix(sponge, vec3(0.95,0.5,0.52), soak*0.22*(0.6+0.4*n));
  vec3 col = sponge;
  col = mix(col, frost, max(cream1, cream2));
  float chunk = smoothstep(0.55, 0.7, noise(q*vec3(30.0,60.0,30.0)));
  vec3 jam = mix(vec3(0.78,0.03,0.12), vec3(0.45,0.0,0.05), chunk);
  float seed = smoothstep(0.92, 0.97, noise(q*150.0));
  jam = mix(jam, vec3(1.0,0.75,0.35), seed*0.6);
  float j = max(jam1, jam2);
  col = mix(col, jam, j);
  gloss = mix(0.08, 0.9, j);
  col = mix(col, frost, smoothstep(R-0.075, R-0.06, r));   // the frosting's rim at the shell
  return col;
}

vec3 shade(vec3 ro, vec3 rd, vec2 hit, bool allowRefl){
  vec3 p = ro + rd*hit.x;
  float m = hit.y;
  vec3 q = gQ;                  // the piece-local point: march's last map() call was at this hit
  float rr0 = length(p.xz);
  // the table is flat: its normal is known; far from the plate it gets no occlusion, no shadow, the room as reflection
  bool far = m == 6.0 && rr0 > 2.7;
  vec3 n = m == 6.0 ? vec3(0.0, 1.0, 0.0) : calcNormal(p);
  if (!allowRefl) {   // the reflected cake (seen at 12-45 % in the plate and the table): flat colours, the key and the rim
    float y = q.y;
    vec3 a = m == 7.0 ? vec3(0.6,0.62,0.66) : m == 8.0 ? vec3(0.05,0.04,0.045) : vec3(1.0,0.985,0.965);
    if (m == 2.0 && length(q.xz) < R - 0.06 && y < H - 0.065) {
      float j = max(smoothstep(0.046,0.042,abs(y-0.315)), smoothstep(0.046,0.042,abs(y-0.635)));
      float c = max(smoothstep(0.02,0.016,abs(y-0.262)), smoothstep(0.02,0.016,abs(y-0.582)));
      a = mix(mix(vec3(0.9,0.8,0.66), vec3(1.0,0.985,0.97), c), vec3(0.7,0.03,0.1), j);
    }
    vec3 kL = normalize(vec3(-0.5, 0.95, 0.65)), rL = normalize(vec3(0.7, 0.35, -0.8)), fL = normalize(vec3(-0.8, 0.25, -0.4));
    float wrap = clamp((dot(n,rL)+0.45)/1.45, 0.0, 1.0);   // the frosting's glow under the rim, as shade() gives it
    return a * (uKeyC*1.15*max(dot(n,kL),0.0) + uRimC*1.3*(1.0+uRim)*wrap + uFilC*0.6*max(dot(n,fL),0.0)
      + mix(vec3(0.08,0.068,0.064), vec3(0.19,0.176,0.168), n.y*0.5+0.5));
  }
  vec3 alb = vec3(1.0); float gloss = 0.2; float sss = 0.0; float metal = 0.0;
  if (m == 1.0) { alb = vec3(1.0,0.985,0.965); gloss = 0.3; sss = 0.5; }
  else if (m == 2.0) { alb = cutColor(q, gloss); sss = 0.3;
    vec3 qn = q*40.0;
    n = normalize(n + 0.25*(0.67*vec3(noise(qn+3.0), noise(qn+7.0), noise(qn+11.0)) + 0.33*vec3(noise(qn*2.03+3.0), noise(qn*2.03+7.0), noise(qn*2.03+11.0)) - 0.5)*(1.0-gloss)); }   // crumb relief (two octaves)
  else if (m == 3.0) {
    vec3 lq = q;
    alb = vec3(0.85,0.04,0.08);
    vec2 sg = vec2(atan(lq.z, lq.x)*9.0/3.14159, lq.y*40.0);
    sg.x += 0.5*mod(floor(sg.y),2.0);
    vec2 sf = fract(sg) - 0.5;
    float seed = smoothstep(0.2, 0.1, length(sf*vec2(1.0,1.5)));
    alb = mix(alb, vec3(1.0,0.85,0.3), seed*0.7);
    gloss = 0.85; sss = 0.4;
  }
  else if (m == 4.0) { alb = vec3(0.15,0.55,0.12); gloss = 0.3; }
  else if (m == 5.0) { float r = length(p.xz); float gold = smoothstep(1.80,1.82,r)*smoothstep(1.86,1.84,r);   // a black glazed plate with a gold line
    alb = mix(vec3(0.018,0.012,0.02), vec3(1.0,0.72,0.3), gold); gloss = mix(0.85, 0.6, gold); }
  else if (m == 6.0) { alb = vec3(0.012,0.009,0.016); gloss = 0.6; }
  else if (m == 7.0) { alb = vec3(0.75,0.77,0.80); metal = 0.35; gloss = 0.95; }   // brushed: a little diffuse light, so the blade is steel grey, not a dark cut-out over the white cake (#462 run 3)
  else if (m == 8.0) { alb = vec3(0.05,0.04,0.045); gloss = 0.6; }
  else if (m == 9.0) { alb = vec3(0.98,0.93,0.82); gloss = 0.05; sss = 0.3; }
  else if (m == 10.0) { alb = vec3(0.75,0.02,0.1); gloss = 0.95; }

  vec3 keyL = normalize(vec3(-0.5, 0.95, 0.65));
  vec3 rimL = normalize(vec3(0.7, 0.35, -0.8));
  vec3 filL = normalize(vec3(-0.8, 0.25, -0.4));
  vec3 keyC = uKeyC*1.15;   // the frosting in the upper mids, so the jam, the rim and the glints are the bright things (loop round 1)
  vec3 rimC = uRimC*1.3*(1.0 + uRim);
  vec3 filC = uFilC*0.6*(1.0 + 0.5*uRim);
  // the reflected ray (allowRefl false) is seen at 12-45 %: no occlusion, no shadows there
  float occ = far || !allowRefl ? 1.0 : ao(p, n);
  float sh = !allowRefl || (m == 6.0 && rr0 > 4.2) ? 1.0 : shadow(p + n*0.003, keyL, 16, 0.025);
  float shRim = allowRefl && !far ? shadow(p + n*0.003, rimL, 8, 0.05) : 1.0;
  vec3 col = vec3(0.0);
  float spPow = mix(8.0, 140.0, gloss);
  for (int i=0;i<3;i++){
    vec3 L = i==0 ? keyL : i==1 ? rimL : filL;
    vec3 C = i==0 ? keyC*sh : i==1 ? rimC*shRim : filC;
    float ndl = dot(n, L);
    float dif = mix(max(ndl,0.0), clamp((ndl+0.45)/1.45,0.0,1.0), sss);
    vec3 hv = normalize(L - rd);
    float spe = pow(max(dot(n,hv),0.0), spPow) * (0.04 + 0.96*pow(1.0-max(dot(hv,-rd),0.0),5.0));
    col += C * (alb*dif*(1.0-metal) + spe*gloss*(metal > 0.5 ? alb*6.0 : vec3(m == 6.0 ? 0.25 : 3.0)));
  }
  vec3 amb = mix(vec3(0.08,0.068,0.064), vec3(0.19,0.176,0.168), n.y*0.5+0.5);
  col += alb * amb * occ * (1.0-metal);
  col += alb * sss * rimC * 0.06 * pow(clamp(1.0+dot(rd,n),0.0,1.0), 2.0);   // frosting and sponge glow under the rim
  if (metal > 0.5) { vec3 rf = reflect(rd, n);
    vec3 studio = mix(vec3(0.08,0.07,0.1), vec3(0.9,0.88,0.95), smoothstep(-0.4,0.6,rf.y))
      + uRimC*1.2*smoothstep(0.6,0.9,dot(rf, normalize(vec3(0.7,0.2,-0.7))))
      + vec3(2.0)*smoothstep(0.02,0.0,abs(rf.y-0.35)-0.04);
    col += alb * (studio + env(rf)); }
  if (m == 2.0 || m == 10.0 || m == 3.0) col += gloss*0.25*mix(vec3(0.05), vec3(1.0,0.95,0.95), smoothstep(0.2,0.9,reflect(rd,n).y));
  if (allowRefl && (m == 6.0 || m == 5.0)) {
    vec3 rr = reflect(rd, n);
    vec2 h2 = far && rr0 > 4.5 ? vec2(-1.0, 0.0) : marchLite(p + n*0.004, rr, 40);
    vec3 rc = h2.x > 0.0 ? shade(p + n*0.004, rr, h2, false) : env(rr);
    float fr = 0.04 + 0.96*pow(1.0 - max(dot(n,-rd),0.0), 5.0);
    col += rc * (m == 6.0 ? mix(0.12, 0.45, fr) : 0.12 + 0.4*fr);
  }
  return col;
}
`;

// GLSL has no recursion: the reflected ray uses a copy of shade without reflections
const SCENE_MAIN = `
void main(){
  float az = uCam.x, el = uCam.y, dist = uCam.z;
  vec3 ta = vec3(0.0, uCam.w, -0.1);
  vec3 ro = ta + dist*vec3(sin(az)*cos(el), sin(el), cos(az)*cos(el));
  vec3 cw = normalize(ta - ro), cu = normalize(cross(cw, vec3(0,1,0))), cv = cross(cu, cw);
  float aspect = uRes.x/uRes.y;
  float fl = aspect >= 1.0 ? min(2.0, 1.2*aspect) : 1.45*aspect;
  vec2 uv = (gl_FragCoord.xy - 0.5*uRes) / uRes.y;
  vec3 rd = normalize(uv.x*cu + uv.y*cv + fl*cw);
  vec2 h = march(ro, rd, 110);
  vec3 col = h.x > 0.0 ? shade(ro, rd, h, true) : env(rd);
  o = vec4(col * uExposure, 1.0);
}
`;
export function sceneSource() {
  const at = SCENE_FS.indexOf('vec3 shade(');
  const shadeSrc = SCENE_FS.slice(at);
  const shade0 = shadeSrc.replace('vec3 shade(', 'vec3 shade0(').replace('shade(p + n*0.004, rr, h2, false)', 'vec3(0.0)').replace(': calcNormal(p);', ': calcNormalLite(p);');
  const shadeMain = shadeSrc.replace('shade(p + n*0.004, rr, h2, false)', 'shade0(p + n*0.004, rr, h2, false)');
  return SCENE_FS.slice(0, at) + shade0 + shadeMain + SCENE_MAIN;
}

const FINAL_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform vec2 uRes;
uniform float uFrame, uOpacity;
out vec4 o;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texture(uScene, uv).rgb;
  c *= 0.55 + 0.45 * pow(16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y), 0.25);   // vignette: the corners go to black
  c = srgb(aces(c)) * uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;   // ±0.5/255: no banding, black stays 0
  o = vec4(max(c, 0.0), 1.0);
}`;

// the raymarch's most pixels: 720x405, three quarters of the capture size (960x540) each way, upscaled by the final
// pass (box GPU gate, 8 Dec: the 780M took 33 ms at 1280x720)
const CAP_PX = 720 * 405;

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, floatOk = false, scale = 0.5, parallel = null, building = null;
  const st = {
    seed: 1, az: 0, kickEnv: 0, kickAt: null, eKickAt: null, eAmp: 0, onset: M.onsetCreate(), jump: null, crumbAt: null, prevBeats: null, lastT: null, act: 0,
    kicks: 0, kicksFromEnergy: 0, jumps: 0, crumbs: 0, stages: {}, chops: 0, hopPeak: 0, squashMin: 1, maxMove: 0, maxMoveAt: null, prevPieces: null, prevN: 0,
    spreadS: null, hopKS: 0, fadeAt: null,
    pending: [], compileFrames: 0, triggerLog: [], triggerEnv: [0, 0], frames: 0, metrics: {}, view: null,
  };

  // build starts the compile and asks nothing, so with KHR_parallel_shader_compile the page's thread never waits on it
  // (the box, 8 Dec: a 9 s first compile held the clock's timers, 72 steps booked late); finish checks and reads it
  function build(fs) {
    const p = gl.createProgram(), sh = [];
    for (const [type, src] of [[gl.VERTEX_SHADER, VS_FULL], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); sh.push(s);
    }
    gl.linkProgram(p);
    return { p, sh };
  }
  function ready(b) { return !parallel || gl.getProgramParameter(b.p, parallel.COMPLETION_STATUS_KHR) !== false; }
  function compile(fs) { return finish(build(fs)); }
  function finish({ p, sh }) {
    for (const s of sh) {
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); for (const x of sh) gl.deleteShader(x); gl.deleteProgram(p); throw new Error('35 strawberry cake shader: ' + log); }
    }
    for (const s of sh) gl.deleteShader(s);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('35 strawberry cake link: ' + log); }
    const u = {}, nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < nu; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }
  function target(w, h) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    const make = fl => gl.texImage2D(gl.TEXTURE_2D, 0, fl ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, fl ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    make(floatOk);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    let ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (!ok && floatOk) { floatOk = false; gl.bindTexture(gl.TEXTURE_2D, t); make(false); ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; }   // 8 bits, dithered at the end
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`35 strawberry cake: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  function freeTargets() { if (T) { gl.deleteTexture(T.scene.t); gl.deleteFramebuffer(T.scene.f); } T = null; }
  // the raymarch at the render scale, at most 720x405 (CAP_PX), upscaled by the final pass
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0)) return;
    if (T && W === w && H === h && T.scale === scale) return;
    freeTargets(); W = w; H = h;
    // never more pixels than CAP_PX: at 1080p and above the scale drops to stay there
    const s = Math.min(scale, Math.sqrt(CAP_PX / (w * h)));
    T = { scene: target(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))), scale };
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (gl && W && H) { const w = W, h = H; W = 0; resize(w, h); } } return scale; }
  function init(g, { width, height, seed = 1, renderScale = 0.5 }) {
    gl = g; st.seed = Math.max(1, Math.round(+seed) || 1); scale = Math.max(0.25, Math.min(1, +renderScale || 0.5));
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    parallel = gl.getExtension('KHR_parallel_shader_compile');
    progs = { scene: null, final: compile(FINAL_FS) };
    building = build(sceneSource());
    if (!parallel) { progs.scene = finish(building); building = null; }
    resize(width, height);
    reset();
  }
  function dispose() {
    if (!gl) return;
    freeTargets();
    for (const p of Object.values(progs || {})) if (p) gl.deleteProgram(p.p);
    if (building) { for (const s of building.sh) gl.deleteShader(s); gl.deleteProgram(building.p); }
    progs = null; building = null; gl = null; W = H = 0;
  }
  // Play pressed (or a new slot): the camera starts where the seed puts it, nothing in the air
  function reset() {
    st.az = (M.unit(st.seed, 11) - 0.5) * 0.8; st.kickEnv = 0; st.kickAt = null; st.eKickAt = null; st.eAmp = 0; st.onset = M.onsetCreate();
    st.jump = null; st.crumbAt = null; st.prevBeats = null; st.lastT = null; st.prevPieces = null; st.pending = []; st.spreadS = null; st.fadeAt = null;
  }

  // triggers: 1 "jump" (every piece hops and lands on a beat); 2 "crumbs" (a burst now)
  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    st.triggerLog.push(e); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot !== 1 && slot !== 2) { e.fired = false; return false; }
    st.pending.push({ slot, e });
    return true;
  }
  function release() { return true; }

  function frame({ target = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = performance.now(), kicks, beatWeight, energy }) {
    if (!gl) return;
    const fw = target ? target.width : W, fh = target ? target.height : H;
    resize(fw, fh);
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    const b = Number.isFinite(beats) ? beats : 0, cb = M.cycleBeat(b);
    const dB = st.prevBeats === null ? 0 : b - st.prevBeats;
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);   // a seek, forceDrop or Stop: the picture follows at once
    if (jumped) { st.jump = null; st.eKickAt = null; st.crumbAt = null; }
    // after a seek (forceDrop, Stop, a slot's start) the picture fades in from black over FADE_IN_S instead of cutting:
    // a cut to the white cake raised a window's mean by 0.55 in 100 ms on the box (8 Dec, flash pass at the drop)
    if (jumped || st.fadeAt === null) st.fadeAt = tNow;
    const fadeIn = M.fadeInOf(tNow - st.fadeAt);
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} };
    const level = Number.isFinite(E.level) ? E.level : 0;
    st.act += (M.clamp01(w + (1 - w) * level * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));
    const BT = M.beatTerms(ctl.beatGain), tempo = bpm > 0 ? bpm : 120;

    for (const { slot, e } of st.pending.splice(0)) {
      if (slot === 1) { st.jump = { from: b, land: M.jumpLand(b) }; st.jumps++; }
      else { st.crumbAt = b; st.crumbs++; }
      e.fired = true; e.firedAt = now;
    }
    if (st.jump && b > st.jump.land + 3) st.jump = null;

    // the kicks: the clock's this frame, else the beat crossing; without a beat, the music's own
    let nk = 0;
    if (!jumped) {
      if (Array.isArray(kicks)) nk = kicks.length;
      else if (st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats)) nk = 1;
    }
    st.kicks += nk;
    if (nk > 0) st.kickAt = tNow;
    st.kickEnv = st.kickAt === null ? 0 : M.kickEnvOf(tNow - st.kickAt);
    const fromEnergy = M.energyOnset(st.onset, E.kick, tNow) && w < 0.98;
    if (fromEnergy) { st.kicksFromEnergy++; st.eKickAt = b; st.eAmp = M.clamp01(E.kick); }
    const eWob = st.eKickAt === null ? 0 : (1 - w) * st.eAmp * Math.min(1.5, BT.squash + 0.5) * M.kickWobble(b - st.eKickAt);
    const J = M.jumpAt(st.jump, b);

    // the cake: where every piece is
    // the spread and the hop's strength glide to a new value (a knob turned fast, the beat knob, a weight that steps),
    // so only the music moves a piece in a frame (the box, 8 Dec: 0.118 in a frame on both spread ends)
    const spreadT = M.spreadOf(ctl.spread ?? 0.5), hopT = BT.hop * w, glide = 1 - Math.exp(-dt / M.GLIDE_S);
    if (st.spreadS === null || jumped) { st.spreadS = spreadT; st.hopKS = hopT; }
    else { st.spreadS += (spreadT - st.spreadS) * glide; st.hopKS += (hopT - st.hopKS) * glide; }
    const spread = st.spreadS;
    const S = M.stateAt(cb, { hopK: st.hopKS, sqK: BT.squash * w, spread, wob: eWob + J.sq, jumpHop: J.hop });
    st.stages[S.n] = (st.stages[S.n] || 0) + 1;
    if (!jumped && st.prevBeats !== null) for (const c of M.CHOPS) if (M.cycleBeat(st.prevBeats) < c && cb >= c && cb - c < 1) st.chops++;
    for (let k = 0; k < S.n; k++) { st.hopPeak = Math.max(st.hopPeak, S.pieces[4 * k + 2]); st.squashMin = Math.min(st.squashMin, S.pieces[4 * k + 3]); }
    // the largest move of a piece in one frame (slide, hop), for the comfort gate; a stage change or a jump starts again
    // (per 60 fps frame at 120 bpm, a 30th of a beat, so a slow machine's longer frames do not read as jumps)
    if (st.prevPieces && st.prevN === S.n && !jumped && dB > 1e-4) for (let k = 0; k < S.n; k++) {
      const slide = Math.abs(S.pieces[4 * k] - st.prevPieces[4 * k]), hop = Math.abs(S.pieces[4 * k + 2] - st.prevPieces[4 * k + 2]);
      const mv = Math.max(slide, hop) / (dB * 30);
      if (mv > st.maxMove) {   // where it happened, so a box run that fails says what moved
        st.maxMove = mv;
        st.maxMoveAt = { cb: +cb.toFixed(3), dB: +dB.toFixed(4), n: S.n, k, what: slide >= hop ? 'slide' : 'hop', w: +w.toFixed(3), g: +BT.g.toFixed(3), spread: +spread.toFixed(3), jump: !!st.jump };
      }
    }
    st.prevPieces = S.pieces; st.prevN = S.n;

    // the camera: the keys' sway, the orbit knob's steady turn, a small shake on each stroke of the knife
    const orbit = M.orbitRate(ctl.orbit ?? 0.5);
    if (!jumped && dB > 0) st.az = (st.az + dB * orbit * 2 * Math.PI / M.BEATS) % (2 * Math.PI);
    const cam = S.cam.slice();
    cam[0] += st.az;
    const chop = M.CHOPS.find(c => cb >= c && cb < c + 0.6);
    if (chop !== undefined) { const tau = cb - chop; cam[0] += BT.shake * w * Math.exp(-tau * 10) * Math.sin(tau * 60); }

    // the light: the rim on each kick, the bokeh on the kick and the crash; without a beat, the music's own kick
    const eEnv = st.eKickAt === null ? 0 : st.eAmp * Math.exp(-Math.max(0, b - st.eKickAt) * 5);
    const rim = BT.rim * (w * st.kickEnv + (1 - w) * eEnv);
    const bokeh = BT.bokeh * (w * st.kickEnv + (1 - w) * eEnv) * 0.5 + M.BEAT.CRASH * M.crashAt(cb) * Math.min(1, BT.g) * w;
    const sinceDrop = M.sinceDrop(cb, tempo), sinceCrumb = st.crumbAt === null ? -1 : (b - st.crumbAt) * 60 / tempo;
    const crumbT = [sinceDrop, sinceCrumb].filter(x => x > 0 && x < M.CRUMB_S).reduce((a, x) => Math.min(a, x), Infinity);
    const pal = M.paletteAt(ctl.colour ?? 0);
    st.prevBeats = b;

    // ======================= draw
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    if (building && ready(building)) { progs.scene = finish(building); building = null; }
    if (!progs.scene) {   // still compiling: the room's black, and the clock runs on
      gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null); gl.viewport(0, 0, fw, fh);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      st.compileFrames++;
      st.fadeAt = tNow;   // the fade starts when the cake is first drawn, not while the shader builds (box run 2: a cut from black)
    } else {
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f); gl.viewport(0, 0, T.scene.w, T.scene.h);
    const sp = progs.scene, su = sp.u; gl.useProgram(sp.p);
    gl.uniform2f(su.uRes, T.scene.w, T.scene.h);
    if (su.uSeed) gl.uniform1f(su.uSeed, (st.seed % 97) * 0.37);
    gl.uniform1f(su.uCrumbT, Number.isFinite(crumbT) ? crumbT : -1);
    gl.uniform4fv(su.uCrumb, M.crumbsAt(st.seed, Number.isFinite(crumbT) ? crumbT : -1));
    gl.uniform1f(su.uRim, rim); gl.uniform1f(su.uBokeh, bokeh);
    gl.uniform1f(su.uExposure, ctl.intensity ?? 1);
    gl.uniform1i(su.uN, S.n); gl.uniform1i(su.uZero, 0); gl.uniform4fv(su.uPiece, S.pieces); gl.uniform4fv(su.uKnife, S.knife); gl.uniform4fv(su.uCam, cam);
    gl.uniform3fv(su.uRimC, pal.rim); gl.uniform3fv(su.uFilC, pal.fill); gl.uniform3fv(su.uKeyC, pal.key);
    gl.uniform3fv(su.uBok0, pal.bokeh[0]); gl.uniform3fv(su.uBok1, pal.bokeh[1]); gl.uniform3fv(su.uBok2, pal.bokeh[2]); gl.uniform3fv(su.uRoom, pal.room);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // the final pass: vignette, tone map, sRGB, dither
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null); gl.viewport(0, 0, fw, fh);
    const fp = progs.final, fu = fp.u; gl.useProgram(fp.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.scene.t); gl.uniform1i(fu.uScene, 0);
    gl.uniform2f(fu.uRes, fw, fh);
    gl.uniform1f(fu.uFrame, st.frames % 1024); gl.uniform1f(fu.uOpacity, (ctl.opacity ?? 1) * fadeIn);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // leave the GL state as found (#85 GL rules)
    gl.bindTexture(gl.TEXTURE_2D, null); gl.useProgram(null);
    }
    st.frames++;
    st.view = { bar: Math.floor(cb / bpb), cycleBeat: cb, n: S.n, open: S.open, knife: S.knife[2] > 0.5, palette: pal.name, cam,
      floatTargets: floatOk, render: [T.scene.w, T.scene.h], canvas: [fw, fh] };
    st.metrics = { act: st.act, w, n: S.n, open: S.open, stages: { ...st.stages }, chops: st.chops, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy,
      hopPeak: st.hopPeak, squashMin: st.squashMin, maxMove: st.maxMove, maxMoveAt: st.maxMoveAt, compileFrames: st.compileFrames, orbit, spread: spreadT, jumps: st.jumps, crumbs: st.crumbs, crumbT: Number.isFinite(crumbT) ? crumbT : -1,
      rim, bokeh, beat: { g: BT.g, hop: BT.hop, squash: BT.squash, rim: BT.rim, now: rim } };
  }

  return {
    id: '35-strawberry-cake', title: '35 · Strawberry Cake',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['jump', 'crumbs'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get frames() { return st.frames; }, get renderScale() { return scale; } },
  };
}

// the #85 manifest: macros, triggers, detail inputs (the host reads the same lists)
export const MACROS = [
  { slot: 'macro1', name: 'orbit', label: 'orbit', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'spread', label: 'spread', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'colour', label: 'colour', default: 0, quantise: 'none' },
  { slot: 'macro4', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'jump', label: 'jump', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'crumbs', label: 'crumbs', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
// macro 4 → the light (0.6 … 1.4 ×; 1 at the default 0.5)
export const intensityOf = m => 0.6 + 0.8 * M.clamp01(m);
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};

// the scene host's adapter (experiments/host/adapters.js has the shape). Knobs: beat on 1 (the host's), orbit 2,
// spread 3, colour 4; the cycle is 20 bars and its first drop (the halves spring open) is bar 5
const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '35 · Strawberry Cake', hudName: '35 strawberry cake', surface: 'cake',
  theme: { text: '#fff6ee', h3: '#ff4d9e', label: '#e8d6dc', border: '#3a2032', button: '#14080f', on: '#3a1024', onBorder: '#ff4d9e', link: '#4fa0ff' },
  drop: [M.BARS, 5], lanes: ['kick'], knobs: { orbit: 2, spread: 3, colour: 4 }, macroAliases: ['orbit', 'spread', 'colour'], detail: [],
  hud: (m, v) => ` · ${m.n} pieces${v.knife ? ' · knife' : ''} · open ${m.open.toFixed(2)} · ${v.palette} · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get cake() {
      const m = S.metrics || {}, v = S.view || {};
      return { act: m.act, w: m.w, n: m.n, open: m.open, stages: m.stages, chops: m.chops, kicks: m.kicks, kicksFromEnergy: m.kicksFromEnergy, hopPeak: m.hopPeak,
        squashMin: m.squashMin, maxMove: m.maxMove, maxMoveAt: m.maxMoveAt, compileFrames: m.compileFrames, render: v.render, orbit: m.orbit, spread: m.spread, jumps: m.jumps, crumbs: m.crumbs, rim: m.rim, bokeh: m.bokeh,
        cycleBeat: v.cycleBeat, palette: v.palette, knobs: knobsOf(params, ['orbit', 'spread', 'colour']), controls: state.ctlNow };
    },
    comfort: { ...M.COMFORT },
  }),
};
