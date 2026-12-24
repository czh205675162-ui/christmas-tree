// ============================================================
// main.js — Three.js 螺旋发光粒子圣诞树
// 纯发光点粒子 + 自定义 shader（位置插值在 GPU 完成，极致丝滑）
// ============================================================
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { gesture, photos, bus, nextPhotoId } from "./store.js";

console.log("✅ main.js loaded (螺旋发光粒子版)");

export let scene, camera, renderer, controls;

let booted = false;
let clock;
let treeRoot;
let treePoints, treeUniforms;
let snowPoints, snowUniforms;
let ringGroup;
let heartGroup, heartLight, heartGlow;
let photoObjects = [];

// 开场动画状态：粉色爱心桃弹跳 → 绕树盘旋上升带出粒子树
let openingT = 0;
let openingDone = false;
let openingRevealSent = false;
let openingRevealAmt = 0;
let heartReveal = 1;
let ringReveal = 1;
let openingGroup, openingCluster, openingTrail;
let openingTrailPoints = [];
let openingRipples = [];
let openingBounceIndex = 0;
const openingReduced = window.matchMedia("(prefers-reduced-motion: reduce)");

const _v = new THREE.Vector3();
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rand = (a, b) => a + Math.random() * (b - a);

/* ============================================================
   一、程序化贴图
   ============================================================ */
function radialTexture(inner = "rgba(255,255,255,0.95)", mid = "rgba(180,220,255,0.35)", outer = "rgba(120,180,255,0)") {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.3, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 带相框 + 标题的照片贴图；图片异步加载完成后刷新 */
function frameTexture(image, caption) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 640;
  const ctx = c.getContext("2d");
  const drawFrame = (drawn) => {
    ctx.clearRect(0, 0, 512, 640);
    const g = ctx.createLinearGradient(0, 0, 512, 640);
    g.addColorStop(0, "#f6ead0"); g.addColorStop(0.5, "#d9bd8c"); g.addColorStop(1, "#9a7742");
    ctx.fillStyle = g; roundRect(ctx, 6, 6, 500, 628, 16); ctx.fill();
    ctx.strokeStyle = "rgba(70,44,16,0.5)"; ctx.lineWidth = 3; roundRect(ctx, 14, 14, 484, 612, 12); ctx.stroke();
    ctx.fillStyle = "#0b1610"; roundRect(ctx, 30, 30, 452, 500, 6); ctx.fill();
    if (drawn) {
      ctx.save(); roundRect(ctx, 30, 30, 452, 500, 6); ctx.clip();
      drawCover(ctx, drawn, 30, 30, 452, 500); ctx.restore();
    } else {
      ctx.fillStyle = "rgba(255,225,170,0.12)";
      ctx.font = '64px "Apple Color Emoji","Segoe UI Emoji",serif';
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("🎄", 256, 280);
    }
    ctx.fillStyle = "rgba(20,12,4,0.35)"; roundRect(ctx, 30, 546, 452, 62, 5); ctx.fill();
    ctx.fillStyle = "#fff3d4"; ctx.font = '500 27px "Songti SC","SimSun",serif';
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    let text = String(caption || "圣诞回忆");
    if (text.length > 12) text = text.slice(0, 11) + "…";
    ctx.fillText(text, 256, 578);
  };
  drawFrame(null);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (image) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { drawFrame(img); tex.needsUpdate = true; };
    img.onerror = () => {};
    img.src = image;
  }
  return tex;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawCover(ctx, img, x, y, w, h) {
  const ir = img.width / img.height, br = w / h;
  let sw, sh, sx, sy;
  if (ir > br) { sh = img.height; sw = sh * br; sx = (img.width - sw) / 2; sy = 0; }
  else { sw = img.width; sh = sw / br; sx = 0; sy = (img.height - sh) / 2; }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
function demoDataURL(title, sub, c1, c2) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 640;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 512, 640);
  g.addColorStop(0, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 640);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.globalAlpha = Math.random() * 0.7 + 0.2;
    ctx.beginPath(); ctx.arc(Math.random() * 512, Math.random() * 640, Math.random() * 1.8 + 0.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,244,218,0.96)"; ctx.font = '300 62px "Songti SC","SimSun",serif'; ctx.fillText(title, 256, 330);
  ctx.fillStyle = "rgba(255,244,218,0.72)"; ctx.font = '300 24px "Songti SC","SimSun",serif'; ctx.fillText(sub, 256, 380);
  return c.toDataURL("image/jpeg", 0.9);
}

/* ============================================================
   二、树的形态：螺旋丝带 + 层叠环
   ============================================================ */
const TREE_H = 9.6;
const TREE_BOTTOM = -4.8;
const TREE_R = 4.5;

const OPENING = {
  fallEnd: 0.35,
  bounces: [
    { start: 0.35, end: 1.35, height: 3.65 },
    { start: 1.35, end: 2.15, height: 2.05 },
    { start: 2.15, end: 2.75, height: 0.85 },
  ],
  launch: 2.85,
  spiralEnd: 6.15,
  end: 6.95,
  groundY: TREE_BOTTOM + 0.65,
  frontZ: 3.4,
  turns: 3.0,
  landings: [0.35, 1.35, 2.15, 2.75],
};

function coneRadius(t) { return TREE_R * Math.pow(1 - t, 0.86); }
function treePoint(t, angle, jitter = 0) {
  const r = coneRadius(t) + jitter;
  return { x: Math.cos(angle) * r, y: TREE_BOTTOM + t * TREE_H, z: Math.sin(angle) * r };
}
function scatterPoint() {
  const u = Math.random(), v = Math.random();
  const theta = u * Math.PI * 2, phi = Math.acos(2 * v - 1);
  const r = rand(5.5, 12);
  return {
    x: Math.sin(phi) * Math.cos(theta) * r,
    y: Math.cos(phi) * r * 0.7 + rand(-1, 1),
    z: Math.sin(phi) * Math.sin(theta) * r,
  };
}

/** 生成螺旋 + 层叠混合的树形坐标 */
function spiralTreePoint(i, total) {
  const rnd = Math.random();
  const t = Math.pow(Math.random(), 0.72);          // 底部更密
  const baseR = coneRadius(t);
  let angle, r;
  if (rnd < 0.68) {
    // 螺旋丝带：6 条主螺旋
    const strands = 6, turns = 7.5;
    const strand = i % strands;
    angle = t * turns * Math.PI * 2 + strand * (Math.PI * 2 / strands) + rand(-0.14, 0.14);
    r = baseR * (0.9 + 0.22 * Math.random());
  } else if (rnd < 0.9) {
    // 层叠圆环：13 个离散高度，每层一圈
    const layers = 13;
    const layer = Math.floor(t * layers) / (layers - 1);
    const lt = clamp(layer);
    angle = Math.random() * Math.PI * 2;
    r = coneRadius(lt) * (0.94 + 0.1 * Math.random());
    return { x: Math.cos(angle) * r, y: TREE_BOTTOM + lt * TREE_H + rand(-0.08, 0.08), z: Math.sin(angle) * r, t: lt };
  } else {
    // 飘散粒子：填充锥形内部
    angle = Math.random() * Math.PI * 2;
    r = baseR * Math.sqrt(Math.random());
  }
  return { x: Math.cos(angle) * r, y: TREE_BOTTOM + t * TREE_H + rand(-0.06, 0.06), z: Math.sin(angle) * r, t };
}

/* ============================================================
   三、发光粒子系统（GPU 插值，丝滑）
   ============================================================ */
const PARTICLE_COUNT = 28000;

const VERT = `
  attribute vec3 aTree;
  attribute vec3 aScatter;
  attribute float aSize;
  attribute float aPhase;
  attribute float aT;
  attribute vec3 aColor;
  uniform float uSpread;
  uniform float uTime;
  uniform float uDpr;
  uniform float uFade;
  uniform float uReveal;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    // 开场揭示：星星飞过的高度以下的粒子才汇聚成树，其余藏在散点里
    float revealK = clamp((uReveal - aT) / 0.16, 0.0, 1.0);
    revealK = revealK * revealK * (3.0 - 2.0 * revealK);
    float spread = mix(1.0, uSpread, revealK);
    vec3 pos = mix(aTree, aScatter, spread);
    // 散开时的漂浮扰动
    float w = spread * 0.5;
    pos.x += sin(uTime * 0.7 + aPhase) * w;
    pos.y += cos(uTime * 0.55 + aPhase) * w;
    pos.z += sin(uTime * 0.65 + aPhase * 1.4) * w;
    vColor = aColor;
    // 闪烁 × 整体淡出（OK 文案时粒子隐去）× 开场揭示进度
    vAlpha = (0.55 + 0.45 * sin(uTime * 2.2 + aPhase * 2.0)) * uFade * revealK;
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = aSize * uDpr * (72.0 / max(-mv.z, 0.1)) * (1.0 - 0.25 * spread);
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    // 双层辉光：紧致亮核 + 柔和外晕，让粒子像真正的发光星点而非硬白点
    float core = smoothstep(0.17, 0.0, d);              // 中心亮点
    float halo = smoothstep(0.5, 0.0, d);               // 外围柔光
    halo *= halo;                                       // 等价于 pow(...,2)，比 pow 更快
    float glow = core * 0.85 + halo * 0.6;
    // 亮核处微微提亮并偏白，边缘保留本色，层次更通透
    vec3 lit = mix(vColor, vec3(1.0), core * 0.35);
    gl_FragColor = vec4(lit, glow * clamp(vAlpha, 0.0, 1.0));
  }
`;

function treeColor(t) {
  // 深冰蓝 → 冰蓝 → 银白 → 暖粉 → 粉金，五段通透渐变（顶部更饱满梦幻）
  const deep = new THREE.Color(0x3d8fd6);
  const cold = new THREE.Color(0x8fd8ff);
  const white = new THREE.Color(0xf6faff);
  const warm = new THREE.Color(0xffc4e0);
  const gold = new THREE.Color(0xffe0c0);
  const c = new THREE.Color();
  if (t < 0.28) c.copy(deep).lerp(cold, smoothstep(0, 0.28, t));
  else if (t < 0.55) c.copy(cold).lerp(white, smoothstep(0.28, 0.55, t));
  else if (t < 0.82) c.copy(white).lerp(warm, smoothstep(0.55, 0.82, t));
  else c.copy(warm).lerp(gold, smoothstep(0.82, 1, t));
  c.offsetHSL(rand(-0.012, 0.012), rand(-0.035, 0.035), rand(-0.05, 0.07));
  return c;
}

function buildTreeParticles() {
  const geo = new THREE.BufferGeometry();
  const tree = new Float32Array(PARTICLE_COUNT * 3);
  const scatter = new Float32Array(PARTICLE_COUNT * 3);
  const colors = new Float32Array(PARTICLE_COUNT * 3);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const phases = new Float32Array(PARTICLE_COUNT);
  const heights = new Float32Array(PARTICLE_COUNT);

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const tp = spiralTreePoint(i, PARTICLE_COUNT);
    const sc = scatterPoint();
    tree[i * 3] = tp.x; tree[i * 3 + 1] = tp.y; tree[i * 3 + 2] = tp.z;
    scatter[i * 3] = sc.x; scatter[i * 3 + 1] = sc.y; scatter[i * 3 + 2] = sc.z;
    const tNorm = clamp(tp.t ?? clamp((tp.y - TREE_BOTTOM) / TREE_H));
    heights[i] = tNorm;
    const c = treeColor(tNorm);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    // 大小分层：多数细密星点 + 少量较大亮点，制造闪烁层次
    sizes[i] = Math.random() < 0.08 ? rand(2.2, 3.4) : rand(0.7, 1.7);
    phases[i] = rand(0, Math.PI * 2);
  }

  geo.setAttribute("position", new THREE.BufferAttribute(tree, 3)); // 占位，实际用 aTree
  geo.setAttribute("aTree", new THREE.BufferAttribute(tree, 3));
  geo.setAttribute("aScatter", new THREE.BufferAttribute(scatter, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geo.setAttribute("aT", new THREE.BufferAttribute(heights, 1));

  treeUniforms = {
    uSpread: { value: 0 },
    uTime: { value: 0 },
    uDpr: { value: Math.min(window.devicePixelRatio || 1, 1.5) },
    uFade: { value: 1 },
    uReveal: { value: 2 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: treeUniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  treePoints = new THREE.Points(geo, mat);
  treePoints.frustumCulled = false;
  treeRoot.add(treePoints);
}

/** 底部同心光环 */
function buildGroundRings() {
  ringGroup = new THREE.Group();
  const radii = [2.6, 3.4, 4.3, 5.4];
  const glowTex = radialTexture("rgba(255,255,255,0.95)", "rgba(150,210,255,0.35)", "rgba(120,170,255,0)");
  radii.forEach((radius, ri) => {
    const count = 900 + ri * 250;
    const pos = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand(-0.01, 0.01);
      const r = radius + rand(-0.12, 0.12);
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = TREE_BOTTOM - 0.15 + rand(-0.05, 0.05);
      pos[i * 3 + 2] = Math.sin(a) * r;
      sizes[i] = rand(0.7, 1.5);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    const ringColors = [0xbfe6ff, 0xffd9e8, 0x9ed4ff, 0xffc9de];
    const mat = new THREE.PointsMaterial({
      color: ringColors[ri % ringColors.length],
      size: 0.16, map: glowTex, transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    });
    const ring = new THREE.Points(geo, mat);
    ring.userData.speed = (ri % 2 === 0 ? 1 : -1) * (0.03 + ri * 0.012);
    ringGroup.add(ring);
  });
  treeRoot.add(ringGroup);
}

/** 树顶发光心形（替代实心灯泡） */
function buildTopHeart() {
  heartGroup = new THREE.Group();
  const pts = [];
  for (let i = 0; i < 1400; i++) {
    const t = Math.random() * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push(x * 0.028 + rand(-0.02, 0.02), y * 0.028 + rand(-0.02, 0.02), rand(-0.06, 0.06));
  }
  const pos = new Float32Array(pts);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xff9fc4, size: 0.13, map: radialTexture("rgba(255,255,255,1)", "rgba(255,160,200,0.4)", "rgba(255,120,180,0)"),
    transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  heartGroup.add(new THREE.Points(geo, mat));
  heartGroup.position.set(0, TREE_BOTTOM + TREE_H + 0.55, 0);

  heartLight = new THREE.PointLight(0xffb0cf, 3.5, 22, 1.8);
  heartGroup.add(heartLight);

  heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture("rgba(255,225,240,0.95)", "rgba(255,150,195,0.4)", "rgba(255,120,180,0)"),
    color: 0xffc8de, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85,
  }));
  heartGlow.scale.set(3.6, 3.6, 1);
  heartGroup.add(heartGlow);

  // 第二层更大更淡的外晕，营造柔和光雾
  const heartAura = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture("rgba(255,200,225,0.5)", "rgba(255,140,190,0.18)", "rgba(255,120,180,0)"),
    color: 0xffd0e2, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5,
  }));
  heartAura.scale.set(6.2, 6.2, 1);
  heartGroup.add(heartAura);

  treeRoot.add(heartGroup);
}

function buildStars() {
  const N = 1600;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const warm = new THREE.Color(0xffd9b8), cool = new THREE.Color(0xbfe0ff), white = new THREE.Color(0xffffff);
  for (let i = 0; i < N; i++) {
    const r = rand(35, 100), th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
    pos[i * 3 + 1] = Math.cos(ph) * r;
    pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
    // 冷暖色层次：多数冷白，少量暖金与淡蓝
    const roll = Math.random();
    const base = roll < 0.12 ? warm : roll < 0.3 ? cool : white;
    const w = rand(0.35, 1);
    col[i * 3] = base.r * w; col[i * 3 + 1] = base.g * w; col[i * 3 + 2] = base.b * w;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({
    size: 0.62, vertexColors: true, transparent: true, opacity: 0.78,
    sizeAttenuation: true, depthWrite: false, blending: THREE.AdditiveBlending,
    map: radialTexture("rgba(255,255,255,1)", "rgba(255,255,255,0.25)", "rgba(255,255,255,0)"),
  })));
}

/** 下雪特效：GPU 循环飘落，不占用主线程逐粒子更新；片元着色器绘制六角枝晶雪花 */
const SNOW_VERT = `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aSway;
  uniform float uTime;
  uniform float uDpr;
  uniform float uHeight;
  uniform float uSpan;
  varying float vAlpha;
  varying float vRot;
  varying float vPx;
  void main() {
    vec3 pos = position;
    float fall = mod(pos.y + uTime * aSpeed, uSpan);
    pos.y = uHeight - fall;
    pos.x += sin(uTime * 0.45 + aPhase) * aSway;
    pos.z += cos(uTime * 0.35 + aPhase * 1.3) * aSway * 0.6;
    // 顶部入场与底部淡出，避免循环时突然出现或消失
    float hNorm = fall / uSpan;
    float edgeFade = smoothstep(0.0, 0.08, hNorm) * smoothstep(1.0, 0.9, hNorm);
    vAlpha = (0.62 + 0.38 * sin(uTime * 1.8 + aPhase * 3.0)) * edgeFade;
    // 每片雪花绕自身缓慢旋转
    vRot = aPhase * 1.7 + uTime * (0.22 + aSpeed * 0.12);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    // 离镜头太近的大雪花压一下尺寸，避免糊屏
    float dist = max(-mv.z, 0.1);
    float sizeFade = smoothstep(1.5, 5.0, dist);
    gl_PointSize = aSize * uDpr * (72.0 / dist) * mix(0.35, 1.0, sizeFade);
    vPx = gl_PointSize;
    gl_Position = projectionMatrix * mv;
  }
`;
const SNOW_FRAG = `
  precision mediump float;
  varying float vAlpha;
  varying float vRot;
  varying float vPx;
  float seg(vec2 p, vec2 a, vec2 b, float w) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    float dist = length(pa - ba * h);
    return smoothstep(w, 0.0, dist);
  }
  void main() {
    vec2 uv0 = gl_PointCoord - 0.5;
    float d = length(uv0);
    if (d > 0.5) discard;
    float c = cos(vRot), s = sin(vRot);
    vec2 uv = mat2(c, -s, s, c) * uv0;
    // 六重对称折叠：把方向折进 60° 扇形，一条主臂 + 三对侧枝构成六角雪花
    float sector = 1.04719755;
    float ang = mod(atan(uv.y, uv.x) + sector * 0.5, sector) - sector * 0.5;
    vec2 q = vec2(cos(ang), sin(ang)) * d;
    q.y = abs(q.y);
    // 线宽至少约 1.8 像素，小雪花也能看清枝杈
    float w = max(0.02, 0.9 / max(vPx, 1.0));
    float crystal = seg(q, vec2(0.0, 0.0), vec2(0.47, 0.0), w);
    crystal = max(crystal, seg(q, vec2(0.19, 0.0), vec2(0.26, 0.118), w));
    crystal = max(crystal, seg(q, vec2(0.31, 0.0), vec2(0.365, 0.092), w));
    crystal = max(crystal, seg(q, vec2(0.42, 0.0), vec2(0.455, 0.058), w));
    // 中心亮核 + 极淡柔光，像一片晶莹的雪花
    float core = smoothstep(0.13, 0.02, d);
    float glow = smoothstep(0.5, 0.18, d) * 0.12;
    float alpha = max(crystal, max(core * 0.85, glow)) * clamp(vAlpha, 0.0, 1.0);
    vec3 col = mix(vec3(0.82, 0.91, 1.0), vec3(1.0), max(crystal, core));
    gl_FragColor = vec4(col, alpha * 0.95);
  }
`;

function buildSnow() {
  const N = 2300;
  const SPAN = 34;
  const HEIGHT = 22;
  const pos = new Float32Array(N * 3);
  const sizes = new Float32Array(N);
  const phases = new Float32Array(N);
  const speeds = new Float32Array(N);
  const sways = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = rand(-26, 26);
    pos[i * 3 + 1] = rand(0, SPAN);               // 0..SPAN 的初始相位，实际高度在 shader 里循环
    pos[i * 3 + 2] = rand(-22, 12);
    sizes[i] = Math.random() < 0.08 ? rand(6.8, 10.5) : rand(3.6, 6.4);
    phases[i] = rand(0, Math.PI * 2);
    speeds[i] = rand(0.9, 2.4);
    sways[i] = rand(0.25, 1.0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geo.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));
  geo.setAttribute("aSway", new THREE.BufferAttribute(sways, 1));

  snowUniforms = {
    uTime: { value: 0 },
    uDpr: { value: renderDpr || Math.min(window.devicePixelRatio || 1, MAX_DPR) },
    uHeight: { value: HEIGHT },
    uSpan: { value: SPAN },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: snowUniforms,
    vertexShader: SNOW_VERT,
    fragmentShader: SNOW_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  snowPoints = new THREE.Points(geo, mat);
  snowPoints.frustumCulled = false;
  scene.add(snowPoints);
}

/* ============================================================
   四、照片（相框 + 光晕 + 各自出场动效）
   ============================================================ */
const ENTRANCES = [
  (p) => ({ s: 0.25 + 0.75 * smoothstep(0, 1, p) + Math.sin(p * Math.PI) * 0.28, ry: 0, rz: 0, y: 0, o: smoothstep(0, 0.25, p) }),
  (p) => ({ s: smoothstep(0, 1, p), ry: (1 - p) * Math.PI, rz: 0, y: 0, o: smoothstep(0, 0.4, p) }),
  (p) => ({ s: smoothstep(0, 1, p), ry: 0, rz: (1 - p) * Math.PI * 2, y: (1 - p) * 5, o: smoothstep(0, 0.5, p) }),
  (p) => ({ s: 1, ry: p < 0.5 ? (0.5 - p) * Math.PI * 2 : 0, rz: 0, y: 0, o: smoothstep(0, 0.2, p) }),
  (p) => {
    const c = 1.70158, c3 = c + 1;
    const e = 1 + c3 * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);
    return { s: clamp(e, 0, 1.45), ry: 0, rz: 0, y: (1 - p) * -2, o: smoothstep(0, 0.3, p) };
  },
  (p) => ({ s: smoothstep(0, 1, p) * (1 + Math.sin(p * Math.PI * 3) * 0.06), ry: 0, rz: (1 - p) * 0.5, y: (1 - p) * -3.5, o: smoothstep(0, 0.45, p) }),
];

function createPhotoObject(rec) {
  const glowTex = radialTexture("rgba(255,240,220,0.9)", "rgba(255,200,150,0.35)", "rgba(255,170,110,0)");
  const tex = frameTexture(rec.src, rec.caption);
  const group = new THREE.Group();
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.82, 1.02),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, toneMapped: false })
  );
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 2.1),
    new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  );
  halo.position.z = -0.05;
  group.add(halo, plane);
  treeRoot.add(group);

  // 随机挂在树上（不同高度、不同角度）
  const t = rand(0.14, 0.88);
  const tree = treePoint(t, rand(0, Math.PI * 2), rand(0.15, 0.55));
  const sc = scatterPoint();
  const obj = {
    id: rec.id, group, plane, halo, tex,
    tx: tree.x, ty: tree.y, tz: tree.z,
    sx: sc.x, sy: sc.y, sz: sc.z,
    baseRotY: rand(-0.3, 0.3), phase: rand(0, 6.28),
    style: rec.id % ENTRANCES.length,
    enterStart: clock ? clock.getElapsedTime() : 0,
    enterDur: rand(0.85, 1.35),
    highlight: 0, highlightTarget: 0,
  };
  rec._obj = obj;
  photoObjects.push(obj);
  return obj;
}

export function addPhoto(src, caption) {
  const rec = { id: nextPhotoId(), src, caption: caption || "圣诞回忆" };
  photos.push(rec);
  if (booted) createPhotoObject(rec);
  bus.emit("photo:added", rec);
  return rec;
}
export function removePhoto(id) {
  const i = photos.findIndex(p => p.id === id);
  if (i >= 0) photos.splice(i, 1);
  const oi = photoObjects.findIndex(o => o.id === id);
  if (oi >= 0) {
    const o = photoObjects[oi];
    treeRoot.remove(o.group);
    o.plane.geometry.dispose(); o.plane.material.dispose();
    o.halo.geometry.dispose(); o.halo.material.map?.dispose(); o.halo.material.dispose();
    o.tex.dispose();
    photoObjects.splice(oi, 1);
  }
  bus.emit("photo:removed", id);
}
export function getScreenPhotos() {
  if (!booted) return [];
  treeRoot.updateMatrixWorld(true);
  const W = window.innerWidth, H = window.innerHeight;
  return photoObjects.map(o => {
    _v.copy(o.group.position); treeRoot.localToWorld(_v);
    const ndc = _v.clone().project(camera);
    return {
      id: o.id,
      x: (ndc.x * 0.5 + 0.5) * W, y: (-ndc.y * 0.5 + 0.5) * H,
      nx: ndc.x * 0.5 + 0.5, ny: -ndc.y * 0.5 + 0.5,
      visible: ndc.z < 1,
    };
  }).filter(p => p.visible);
}
export function highlightPhoto(id, on) {
  const o = photoObjects.find(x => x.id === id);
  if (o) o.highlightTarget = on ? 1 : 0;
}
export function pulsePhoto(id) {
  const o = photoObjects.find(x => x.id === id);
  if (o) o.highlightTarget = 1;
}

/* ============================================================
   四点五、开场：粉色爱心桃弹跳 → 绕树盘旋上升带出圣诞树（带彗星尾）
   ============================================================ */
const OPENING_TRAIL_COUNT = 150;

function cometTailColor(f) {
  // f: 1=彗头, 0=尾端。亮粉白 → 玫粉 → 蓝紫，越靠尾越淡
  const fade = Math.pow(f, 1.15);
  let r, g, b;
  if (f > 0.6) {
    const k = (f - 0.6) / 0.4;
    r = 1.0; g = lerp(0.55, 0.92, k); b = lerp(0.8, 0.97, k);
  } else if (f > 0.22) {
    const k = (f - 0.22) / 0.38;
    r = 1.0; g = lerp(0.38, 0.55, k); b = lerp(0.66, 0.8, k);
  } else {
    const k = f / 0.22;
    r = lerp(0.48, 1.0, k); g = lerp(0.45, 0.38, k); b = lerp(1.0, 0.66, k);
  }
  return [r * fade, g * fade, b * fade];
}

function buildOpening() {
  openingGroup = new THREE.Group();
  scene.add(openingGroup);

  // 开场粉色爱心桃：简洁的心形轮廓 + 柔和填充 + 亮芯 + 粉色光晕
  openingCluster = new THREE.Group();
  openingGroup.add(openingCluster);

  // 经典心形参数方程，归一化并居中（y 顶部双弧、底部尖角）
  const heartPoint = (a) => {
    const x = 16 * Math.pow(Math.sin(a), 3);
    const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
    return [x / 17, (y + 2.65) / 17];
  };
  const PINK_OUT = [1.0, 0.34, 0.62], PINK_MID = [1.0, 0.52, 0.76], PINK_LIGHT = [1.0, 0.76, 0.88], PINK_HOT = [1.0, 0.93, 0.97];
  const mixColor = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
  const makeHeartLayer = (count, size, baseOpacity, opts) => {
    const { rMin = 0, rMax = 1, depth = 0.34, colorAt } = opts;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const [hx, hy] = heartPoint(a);
      const r = Math.sqrt(rand(rMin * rMin, rMax * rMax));
      const px = hx * r, py = hy * r;
      const pz = rand(-1, 1) * depth * (1 - 0.35 * r);
      const c = colorAt(r, py);
      const b = 0.72 + Math.random() * 0.28;
      pos[i * 3] = px; pos[i * 3 + 1] = py; pos[i * 3 + 2] = pz;
      col[i * 3] = c[0] * b; col[i * 3 + 1] = c[1] * b; col[i * 3 + 2] = c[2] * b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      size, map: radialTexture("rgba(255,255,255,1)", "rgba(255,255,255,0.45)", "rgba(255,255,255,0)"),
      vertexColors: true, transparent: true, opacity: baseOpacity, blending: THREE.AdditiveBlending,
      depthWrite: false, sizeAttenuation: true, toneMapped: false,
    }));
    pts.userData.baseOpacity = baseOpacity;
    pts.userData.flickerPhase = rand(0, Math.PI * 2);
    pts.frustumCulled = false;
    openingCluster.add(pts);
  };
  // 心形轮廓：深粉边缘
  makeHeartLayer(220, 0.4, 0.95, {
    rMin: 0.9, rMax: 1.06, depth: 0.26,
    colorAt: (r, py) => mixColor(PINK_MID, PINK_OUT, clamp(0.65 - py * 0.45)),
  });
  // 主体填充：中心浅粉 → 边缘玫粉
  makeHeartLayer(260, 0.5, 0.95, {
    rMin: 0.1, rMax: 0.94, depth: 0.4,
    colorAt: (r) => r < 0.55 ? mixColor(PINK_HOT, PINK_LIGHT, r / 0.55) : mixColor(PINK_LIGHT, PINK_MID, (r - 0.55) / 0.45),
  });
  // 亮芯：淡淡的粉白光点，让心形更立体
  makeHeartLayer(80, 0.62, 1.0, {
    rMin: 0, rMax: 0.42, depth: 0.18,
    colorAt: (r) => mixColor([1.0, 0.97, 0.99], PINK_LIGHT, clamp(r * 1.8)),
  });
  // 柔和粉色光晕
  const heartHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture("rgba(255,225,240,0.9)", "rgba(255,150,195,0.35)", "rgba(255,120,180,0)"),
    color: 0xffb0d0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55,
  }));
  heartHalo.scale.set(2.9, 2.9, 1);
  heartHalo.position.z = -0.25;
  heartHalo.userData.baseOpacity = 0.55;
  heartHalo.userData.isGlow = true;
  openingCluster.add(heartHalo);

  // 彗星尾巴：亮粉白彗头 → 玫粉 → 蓝紫尾焰，三层叠加出明显拖尾
  const trailGeo = new THREE.BufferGeometry();
  const tPositions = new Float32Array(OPENING_TRAIL_COUNT * 3);
  const tColors = new Float32Array(OPENING_TRAIL_COUNT * 3);
  for (let i = 0; i < OPENING_TRAIL_COUNT; i++) {
    const f = 1 - i / (OPENING_TRAIL_COUNT - 1);
    const c = cometTailColor(f);
    tColors[i * 3] = c[0]; tColors[i * 3 + 1] = c[1]; tColors[i * 3 + 2] = c[2];
  }
  trailGeo.setAttribute("position", new THREE.BufferAttribute(tPositions, 3));
  trailGeo.setAttribute("color", new THREE.BufferAttribute(tColors, 3));
  const trailMap = radialTexture("rgba(255,255,255,1)", "rgba(255,255,255,0.45)", "rgba(255,255,255,0)");
  openingTrail = new THREE.Group();
  const trailGlow = new THREE.Points(trailGeo, new THREE.PointsMaterial({
    size: 2.0, map: trailMap, vertexColors: true, transparent: true, opacity: 0.3,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false,
  }));
  const trailOuter = new THREE.Points(trailGeo, new THREE.PointsMaterial({
    size: 1.05, map: trailMap, vertexColors: true, transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false,
  }));
  const trailCore = new THREE.Points(trailGeo, new THREE.PointsMaterial({
    size: 0.46, map: trailMap, vertexColors: true, transparent: true, opacity: 1.0,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false,
  }));
  trailGlow.frustumCulled = false;
  trailOuter.frustumCulled = false;
  trailCore.frustumCulled = false;
  trailGlow.userData.baseOpacity = 0.3;
  trailOuter.userData.baseOpacity = 0.9;
  trailCore.userData.baseOpacity = 1.0;
  openingTrail.add(trailGlow, trailOuter, trailCore);
  openingTrail.visible = false;
  scene.add(openingTrail);

  // 落地涟漪
  const ringGeo = new THREE.RingGeometry(0.62, 0.74, 64);
  openingRipples = [];
  for (let i = 0; i < 3; i++) {
    const mesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0xffc2dc, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    scene.add(mesh);
    openingRipples.push({ mesh, age: 99 });
  }
}

function starPath(t) {
  const { fallEnd, bounces, launch, spiralEnd, end, groundY, frontZ, turns } = OPENING;
  const spin = 1.8 + t * 2.4;
  if (t <= launch) {
    if (t < fallEnd) {
      const f = clamp(t / fallEnd);
      return { x: 0, y: lerp(groundY + 5.2, groundY, f * f), z: frontZ, spin, settle: 0 };
    }
    for (const b of bounces) {
      if (t < b.end) {
        const f = (t - b.start) / (b.end - b.start);
        const hop = 4 * f * (1 - f) * b.height;
        return { x: 0, y: groundY + hop, z: frontZ, spin, settle: 0 };
      }
    }
    return { x: 0, y: groundY, z: frontZ, spin, settle: 0 };
  }
  const p = clamp((t - launch) / (spiralEnd - launch));
  const e = p * p * (3 - 2 * p) * 0.35 + p * 0.65;
  const angle = Math.PI / 2 + e * turns * Math.PI * 2;
  const radius = TREE_R * Math.pow(1 - e, 0.86) * 1.06 + 0.12;
  const sy = TREE_BOTTOM + 0.35 + e * (TREE_H - 0.1);
  if (t >= spiralEnd) {
    const s = smoothstep(spiralEnd, end, t);
    const topY = TREE_BOTTOM + TREE_H + 0.55;
    return {
      x: Math.cos(angle) * radius * (1 - s),
      y: lerp(sy, topY, s),
      z: Math.sin(angle) * radius * (1 - s),
      spin, settle: s,
    };
  }
  const blend = smoothstep(launch, launch + 0.5, t);
  return {
    x: Math.cos(angle) * radius * blend,
    y: lerp(groundY, sy, blend),
    z: lerp(frontZ, Math.sin(angle) * radius, blend),
    spin, settle: 0,
  };
}

function spawnRipple(index) {
  const r = openingRipples[index];
  if (!r) return;
  r.age = 0;
  r.mesh.position.set(0, OPENING.groundY - 0.62, OPENING.frontZ);
  r.mesh.scale.setScalar(0.6);
  r.mesh.visible = true;
}

function updateOpeningRipples(dt) {
  for (const r of openingRipples) {
    if (!r.mesh.visible) continue;
    r.age += dt;
    const k = r.age / 0.95;
    if (k >= 1) { r.mesh.visible = false; r.mesh.material.opacity = 0; continue; }
    r.mesh.scale.setScalar(0.6 + k * 6.2);
    r.mesh.material.opacity = 0.7 * (1 - k) * (1 - k);
  }
}

function updateOpening(t) {
  const path = starPath(t);
  openingGroup.position.set(path.x, path.y, path.z);
  // 粉色爱心桃面朝镜头轻轻摇摆（不整圈翻滚），保持心形轮廓清晰
  openingCluster.rotation.y = Math.sin(path.spin * 0.75) * 0.36;
  openingCluster.rotation.x = Math.sin(path.spin * 0.95) * 0.13;
  openingCluster.rotation.z = Math.sin(path.spin * 0.85 + 0.5) * 0.15;

  const settleK = smoothstep(0.35, 1, path.settle);
  const opacity = 1 - settleK;
  openingCluster.children.forEach((layer) => {
    const ph = layer.userData.flickerPhase || 0;
    const shimmer = layer.userData.isGlow
      ? 0.9 + 0.1 * Math.sin(t * 3.2)
      : 0.92 + 0.08 * Math.sin(t * 2.4 + ph);
    layer.material.opacity = layer.userData.baseOpacity * opacity * shimmer;
  });
  // 柔和的心跳呼吸，让爱心桃轻轻跳动
  const beatPhase = (t * 1.85) % 1;
  const lub = Math.exp(-Math.pow((beatPhase - 0.1) / 0.09, 2));
  const dub = 0.6 * Math.exp(-Math.pow((beatPhase - 0.3) / 0.1, 2));
  const beat = 1 + 0.075 * (lub + dub);
  const heartScale = (1 - 0.55 * settleK) * beat;
  openingCluster.scale.setScalar(heartScale);
  openingGroup.visible = opacity > 0.02;

  // 星星飞到哪，粒子树就亮到哪
  const launch = OPENING.launch, spiralEnd = OPENING.spiralEnd;
  const p = clamp((t - launch) / (spiralEnd - launch));
  const e = p * p * (3 - 2 * p) * 0.35 + p * 0.65;
  openingRevealAmt = t < launch ? 0 : e * 1.18;

  while (openingBounceIndex < OPENING.landings.length && t >= OPENING.landings[openingBounceIndex]) {
    spawnRipple(openingBounceIndex % openingRipples.length);
    openingBounceIndex++;
  }

  // 彗星尾巴从下落/弹跳一路跟随，盘旋上升时拉长成明显拖尾，收拢到树顶渐隐
  const trailOn = t >= 0.12 && path.settle < 0.55;
  if (trailOn) {
    if (openingTrailPoints.length === 0) {
      for (let i = 0; i < OPENING_TRAIL_COUNT; i++) openingTrailPoints.push([path.x, path.y, path.z]);
    }
    openingTrailPoints.unshift([path.x, path.y, path.z]);
    openingTrailPoints.pop();
    const geo = openingTrail.children[0].geometry;
    const posAttr = geo.getAttribute("position");
    const colAttr = geo.getAttribute("color");
    // 弹跳阶段：尾巴短、散得收；螺旋上升阶段拉长成醒目的彗星拖尾
    const mess = 1 - smoothstep(launch - 0.25, launch + 0.5, t);
    const tailLen = lerp(30, 105, 1 - mess);
    for (let i = 0; i < OPENING_TRAIL_COUNT; i++) {
      const pnt = openingTrailPoints[i];
      const f = clamp(1 - i / (tailLen - 1));
      const c = cometTailColor(f);
      colAttr.setXYZ(i, c[0], c[1], c[2]);
      if (mess > 0.01 && f < 1) {
        const q = i / tailLen;
        const k = mess * (0.05 + 0.45 * q);
        posAttr.setXYZ(
          i,
          pnt[0] + (Math.random() - 0.5) * 2 * k,
          pnt[1] + (Math.random() - 0.5) * 2 * k * 0.9,
          pnt[2] + (Math.random() - 0.5) * 2 * k * 0.7
        );
      } else {
        posAttr.setXYZ(i, pnt[0], pnt[1], pnt[2]);
      }
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    const tailFade = 1 - smoothstep(0.15, 0.55, path.settle);
    openingTrail.children.forEach((layer) => {
      layer.material.opacity = layer.userData.baseOpacity * tailFade;
    });
    openingTrail.visible = tailFade > 0.02;
  } else {
    openingTrailPoints = [];
    if (openingTrail) openingTrail.visible = false;
  }

  heartReveal = smoothstep(spiralEnd - 0.3, spiralEnd + 0.5, t);
  ringReveal = smoothstep(launch, launch + 1.0, t);
}

function emitOpeningReveal() {
  if (openingRevealSent) return;
  openingRevealSent = true;
  window.__treeOpeningDone = true;
  window.dispatchEvent(new CustomEvent("xmas:opening-reveal"));
}

function finishOpening() {
  if (openingDone) return;
  openingDone = true;
  openingRevealAmt = 2;
  heartReveal = 1;
  ringReveal = 1;
  if (openingGroup) openingGroup.visible = false;
  if (openingTrail) openingTrail.visible = false;
  openingTrailPoints = [];
  for (const r of openingRipples) { r.mesh.visible = false; r.mesh.material.opacity = 0; }
  if (controls) controls.enabled = true;
  emitOpeningReveal();
}

/* ============================================================
   五、主循环
   ============================================================ */
let spreadCur = 0;
let spreadTarget = 0;
let spreadVel = 0;
let scaleCur = 1;
let spinCur = 0;   // 手掌旋转驱动的角速度
let fadeCur = 1;   // 整体淡出：1=完整显示，≈0=隐去（OK文案时）

/** 临界阻尼平滑（SmoothDamp）：输出值与其速度都连续，无过冲，与帧率无关。
    让 25Hz 的手势采样在 60fps 渲染里呈现连续的速度曲线，绽放/收缩不再有台阶感 */
function smoothDamp(cur, target, vel, smoothTime, dt) {
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel + omega * change) * dt;
  const out = target + (change + temp) * exp;
  if ((target - cur > 0) === (out > target)) return [target, 0];
  return [out, (vel - omega * temp) * exp];
}

/* ---- 自适应渲染分辨率：卡时自动降、流畅时逐步恢复 ----
   MAX_DPR 封顶 1.5：28000 个加法混合粒子在 2x 高分屏上填充率过高，是掉帧主因之一 */
const MAX_DPR = 1.5;
let renderDpr = 1;
let frameTimeAvg = 16.7;
let lastQualityEval = 0;

function applyRenderDpr(dpr) {
  renderDpr = dpr;
  renderer.setPixelRatio(dpr);
  if (treeUniforms) treeUniforms.uDpr.value = dpr;
}

function updatePhotos(time, fade = 1) {
  for (const o of photoObjects) {
    let s = 1, ry = 0, rz = 0, oy = 0, opa = 1;
    if (o.enterStart >= 0) {
      const p = clamp((time - o.enterStart) / o.enterDur);
      const st = ENTRANCES[o.style](p);
      s = st.s; ry = st.ry; rz = st.rz; oy = st.y; opa = st.o;
      if (p >= 1) o.enterStart = -1;
    }
    o.highlight += (o.highlightTarget - o.highlight) * 0.12;
    const k = clamp(spreadCur, 0, 1);
    const bob = Math.sin(time * 0.9 + o.phase) * 0.12;
    o.group.position.set(
      lerp(o.tx, o.sx, k),
      lerp(o.ty, o.sy, k) + oy + bob,
      lerp(o.tz, o.sz, k)
    );
    o.group.scale.setScalar(s * (1 + 0.35 * o.highlight));
    o.group.lookAt(camera.position);
    o.group.rotateY(o.baseRotY + ry);
    o.group.rotateZ(rz);
    o.plane.material.opacity = opa * fade;
    o.halo.material.opacity = ((0.28 + 0.14 * Math.sin(time * 1.8 + o.phase)) * opa + o.highlight * 0.45) * fade;
  }
}

function animate() {
  requestAnimationFrame(animate);
  const rawDt = clock.getDelta();
  step(rawDt, clock.getElapsedTime());
}

function step(rawDt, time) {
  const dt = Math.min(rawDt, 0.05);

  // 开场动画推进：星星弹跳 → 绕树飞行带出粒子树 → 树顶心形亮起
  if (!openingDone) {
    openingT += dt;
    updateOpening(openingT);
    if (openingT >= OPENING.end) finishOpening();
  }
  updateOpeningRipples(dt);

  // 自适应画质：平滑统计帧耗时，每 1.5s 评估一次，>22ms 降分辨率、<13.5ms 回升
  frameTimeAvg += (Math.min(rawDt * 1000, 100) - frameTimeAvg) * 0.08;
  if (time - lastQualityEval > 1.5) {
    lastQualityEval = time;
    const dprBase = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    if (frameTimeAvg > 22 && renderDpr > 0.75) {
      applyRenderDpr(Math.max(0.75, +(renderDpr * 0.85).toFixed(2)));
      // 掉帧时同时关掉磨砂玻璃（backdrop-filter 会每帧重模糊动态画布，开销很大）
      document.body.classList.add("perf-low");
    } else if (frameTimeAvg < 13.5 && renderDpr < dprBase) {
      applyRenderDpr(Math.min(dprBase, +(renderDpr * 1.12).toFixed(2)));
      if (renderDpr >= dprBase - 0.001) document.body.classList.remove("perf-low");
    }
  }

  // 手势 → 形态：先短低通抹平 25Hz 识别采样的台阶，再用临界阻尼弹簧在每帧积分，
  // 绽放/收缩速度连续、无过冲，手感跟手且全程丝滑
  let target = smoothstep(0.16, 0.82, gesture.openness);
  if (!gesture.handPresent) target = 0;
  if (gesture.pinch) target = Math.max(target, 0.9);   // 捏合：保持散开
  if (gesture.ok) target = 1;                          // OK：粒子彻底四散
  spreadTarget += (target - spreadTarget) * (1 - Math.exp(-dt * 28));
  const sd = smoothDamp(spreadCur, spreadTarget, spreadVel, 0.16, dt);
  spreadCur = sd[0];
  spreadVel = sd[1];

  // 整体淡出：OK 文案展示期间粒子几乎隐去，让文案成为绝对主角
  let fadeTarget = 1;
  if (gesture.wishActive) fadeTarget = 0.06;          // 文案：粒子隐去
  fadeCur += (fadeTarget - fadeCur) * (1 - Math.exp(-dt * (gesture.wishActive ? 4.5 : 3.2)));

  const sTarget = gesture.handPresent ? clamp(gesture.scale, 0.55, 1.75) : 1;
  scaleCur += (sTarget - scaleCur) * (1 - Math.exp(-dt * 4));
  treeRoot.scale.setScalar(scaleCur);

  // 旋转：基础缓慢旋转 + 手掌顺逆时针控制；OK 四散时轻微加速，营造绽放感
  spinCur += (gesture.spin - spinCur) * (1 - Math.exp(-dt * 6));
  const spinBoost = gesture.ok ? 0.5 : 0;
  treeRoot.rotation.y += dt * (0.06 + spreadCur * 0.12 + spinCur + spinBoost);
  treeRoot.position.y = Math.sin(time * 0.7) * 0.1;

  // 更新 shader uniform（位置插值全在 GPU）
  treeUniforms.uSpread.value = spreadCur;
  treeUniforms.uTime.value = time;
  treeUniforms.uFade.value = fadeCur;
  treeUniforms.uReveal.value = openingDone ? 2 : openingRevealAmt;

  // 光环随散开淡入并反向缓慢旋转（跟随整体淡出）
  ringGroup.children.forEach(r => {
    r.rotation.y += dt * r.userData.speed * (1 + spreadCur);
    r.material.opacity = (0.35 + spreadCur * 0.4) * fadeCur * ringReveal;
  });

  // 心形呼吸（跟随整体淡出，开场星星到顶后才亮起）
  const pulse = 0.85 + 0.15 * Math.sin(time * 2.1);
  heartLight.intensity = (2.8 + pulse * 1.2) * fadeCur * heartReveal;
  heartGlow.material.opacity = (0.6 + pulse * 0.3) * fadeCur * heartReveal;
  heartGlow.scale.setScalar(3.0 + pulse * 0.5);
  heartGroup.rotation.z = Math.sin(time * 0.5) * 0.06;
  heartGroup.scale.setScalar(0.001 + heartReveal * 0.999);
  heartGroup.visible = heartReveal > 0.01;

  updatePhotos(time, fadeCur);
  // 下雪：减弱动态时定格雪花，不持续飘落
  if (snowUniforms) {
    snowUniforms.uTime.value = openingReduced.matches ? 0 : time;
    snowUniforms.uDpr.value = renderDpr;
  }
  controls.update();
  renderer.render(scene, camera);
}

/* ============================================================
   六、启动
   ============================================================ */
export function bootScene() {
  if (booted) return;
  booted = true;

  const canvas = document.getElementById("scene-canvas");
  // 加法混合的发光粒子对 MSAA 不敏感，关掉抗锯齿可省下可观的填充带宽
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: "high-performance" });
  renderDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  renderer.setPixelRatio(renderDpr);
  if (treeUniforms) treeUniforms.uDpr.value = renderDpr;
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030a10);
  scene.fog = new THREE.FogExp2(0x030a10, 0.006);

  camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 400);
  camera.position.set(0, 1.2, 19);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 8;
  controls.maxDistance = 34;
  controls.maxPolarAngle = Math.PI * 0.88;
  controls.target.set(0, 0.4, 0);

  clock = new THREE.Clock();

  treeRoot = new THREE.Group();
  scene.add(treeRoot);

  buildStars();
  buildSnow();
  buildTreeParticles();
  buildGroundRings();
  buildTopHeart();
  buildOpening();

  // 照片由 app.js 在启动时从 /api/photos 自动加载，这里不再塞默认示例图。
  // 若调用方已提前 addPhoto（如 localStorage 恢复），则正常创建其 3D 对象。
  photos.forEach(createPhotoObject);

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  });

  // 初始化开场：粉色爱心桃从底部弹跳，再绕树盘旋带出粒子树；减弱动态时直接呈现完整树
  if (openingReduced.matches) {
    openingDone = true;
    openingRevealAmt = 2;
    heartReveal = 1;
    ringReveal = 1;
    openingRevealSent = true;
    if (openingGroup) openingGroup.visible = false;
    controls.enabled = true;
    treeUniforms.uReveal.value = 2;
    emitOpeningReveal();
  } else {
    openingT = 0;
    openingDone = false;
    openingRevealAmt = 0;
    openingRevealSent = false;
    openingBounceIndex = 0;
    heartReveal = 0;
    ringReveal = 0;
    controls.enabled = false;
    treeUniforms.uReveal.value = 0;
    updateOpening(0);
  }

  animate();
  bus.emit("scene:ready");
  console.log("✅ 螺旋发光粒子场景就绪");
}
