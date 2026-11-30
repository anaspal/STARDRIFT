// STARDRIFT 2.0 — Core bootstrap (all core modules are loaded locally by index.html).
const profile = window.STARDRIFT.Storage.load();
const gameSettings = window.STARDRIFT.Settings.normalize(profile.settings);
profile.settings = gameSettings;
const progression = window.STARDRIFT.Progression.create(profile);
const shipyard = window.STARDRIFT.Shipyard.create(profile);
let currentShipSpec = shipyard.getSelectedShip();
let hangarOpen = false;

// STARDRIFT — الخطوة 4: لعبة كاملة (شاشة بداية/نهاية، كرات طاقة، سكور، صعوبة تزيد مع الوقت)

const CONFIG = {
  bg: 0x12151B,        // الخلفية: فحمي غامق
  star: 0xF5F0E8,      // النجوم: عاجي
  engine: 0xFF7A1A,    // المحرك: أورانج
  starCount: 1400,
  speed: 60,
  depth: 220,
  streak: 0.05,
  rangeY: 3.0,         // مدى حركة السفينة رأسياً
  camFollow: 0.55,     // قد إيه الكاميرا تمشي ورا السفينة
};
let flow = 1;        // سرعة التدفق العامة (تبطّأ عند الخسارة)
let speedMul = 1;    // السرعة بتزيد مع الوقت
let shipRate = 3.2;  // استجابة السفينة (بتزيد مع السرعة)
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- المشهد والكاميرا ----------
const canvas = document.getElementById('scene');
const errBox = document.getElementById('err');
function showError(msg, kind) {
  console.error(msg);
  if (errBox) { errBox.textContent = msg; errBox.dataset.kind = kind || ''; errBox.hidden = false; }
}
const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
const deviceMemoryGB = Number(navigator.deviceMemory) || 4;
const hardwareCores = Number(navigator.hardwareConcurrency) || 4;
const lowPowerDevice = deviceMemoryGB <= 2 || hardwareCores <= 2 || (coarsePointer && deviceMemoryGB <= 4 && hardwareCores <= 4);
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !lowPowerDevice,
    powerPreference: 'high-performance'
  });
} catch (e) {
  showError('المتصفح ما قدر يشغّل WebGL، فما في مشهد يتعرض. جرّب متصفحاً آخر أو فعّل تسريع الرسوم (Hardware acceleration) من إعدادات المتصفح.');
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarsePointer ? 1.2 : 1.35));
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  showError('فُقد سياق الرسومات مؤقتاً. تم إيقاف الرحلة لحماية تقدمك؛ انتظر استعادة الرسومات ثم اضغط استكمال.', 'webgl');
  if (typeof state !== 'undefined' && state === 'playing') pauseGame('webgl');
});
canvas.addEventListener('webglcontextrestored', () => {
  if (typeof resize === 'function') resize();
  if (typeof state !== 'undefined' && state === 'paused') {
    showError('تمت استعادة الرسومات. اضغط «استكمال اللعب» للعودة إلى رحلتك.', 'webgl-restored');
  } else {
    if (errBox && errBox.dataset.kind && errBox.dataset.kind.startsWith('webgl')) errBox.hidden = true;
    if (typeof scheduleFrame === 'function') scheduleFrame();
  }
});
renderer.setClearColor(CONFIG.bg);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(CONFIG.bg, 40, CONFIG.depth);

const camera = new THREE.PerspectiveCamera(65, 1, 0.3, 6000);
const camLook = new THREE.Vector3(0, 0, -12);
camera.position.set(0, 2.1, 8);

const ambientLight = new THREE.AmbientLight(0xF5F0E8, 0.25);
scene.add(ambientLight);
const sun = new THREE.DirectionalLight(0xFFFFFF, 0.6);
sun.position.set(3, 5, 4);
scene.add(sun);

// بيئة انعكاسات بسيطة عشان اللمعان (سوفت بوكس + وهج المحرك)
function buildEnvironment() {
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x232A38, side: THREE.BackSide })));
  const panel = (hex, k, w, h, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(pos[0], pos[1], pos[2]);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  panel(0xF5F0E8, 6, 24, 10, [0, 20, -4]);
  panel(0xBFD0FF, 2.5, 8, 18, [-22, 4, 4]);
  panel(0xF5F0E8, 3, 8, 18, [22, 2, -6]);
  panel(CONFIG.engine, 4, 16, 8, [0, 0, 24]);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(env, 0.02).texture;
  pm.dispose();
  return tex;
}
try { scene.environment = buildEnvironment(); } catch (e) { console.warn('تعذّر بناء بيئة الانعكاسات', e); }

// ---------- Bloom انتقائي: المحرك وكرات الطاقة والجزيئات المضيئة بس ----------
const mobile = coarsePointer;
const bloomLayer = new THREE.Layers(); bloomLayer.set(1);
function glowOn(o) { o.layers.enable(1); }
let bloomComposer = null, finalComposer = null;
function getAutoQualityTier() {
  if (deviceMemoryGB <= 2 || hardwareCores <= 2) return 0;
  if (mobile && (deviceMemoryGB <= 4 || hardwareCores <= 4)) return 1;
  if (!mobile && deviceMemoryGB >= 8 && hardwareCores >= 8) return 2;
  return 1;
}
let qual = gameSettings.quality === 'low' ? 0 : gameSettings.quality === 'high' ? 2 : gameSettings.quality === 'auto' ? getAutoQualityTier() : 1;
const PR = [mobile ? 0.68 : 0.78, mobile ? 0.92 : 1, Math.min(window.devicePixelRatio || 1, mobile ? 1.2 : 1.35)];
const perf = { elapsed: 0, frameTotal: 0, samples: 0, goodWindows: 0, cooldown: 0 };
function updateAdaptiveQuality(dt) {
  if (gameSettings.quality !== 'auto') return;
  perf.elapsed += dt;
  perf.frameTotal += dt;
  perf.samples++;
  perf.cooldown = Math.max(0, perf.cooldown - dt);
  if (perf.elapsed < 2 || !perf.samples) return;
  const averageFrameTime = perf.frameTotal / perf.samples;
  perf.elapsed = 0; perf.frameTotal = 0; perf.samples = 0;
  if (averageFrameTime > 0.027 && qual > 0) {
    qual--;
    perf.goodWindows = 0;
    perf.cooldown = 12;
    applyQuality();
    return;
  }
  if (averageFrameTime < 0.018 && qual < getAutoQualityTier() && perf.cooldown <= 0) {
    perf.goodWindows++;
    if (perf.goodWindows >= 4) {
      qual++;
      perf.goodWindows = 0;
      perf.cooldown = 12;
      applyQuality();
    }
  } else {
    perf.goodWindows = 0;
  }
}
const darkMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
const stO = [], stM = [];
function darken(o) {
  if (!o.visible || !(o.isMesh || o.isPoints || o.isLine || o.isSprite) || bloomLayer.test(o.layers)) return;
  stO.push(o);
  if (o.isMesh) { stM.push(o.material); o.material = darkMat; } else { stM.push(null); o.visible = false; }
}
function fxInit() {
  if (!THREE.EffectComposer || !THREE.UnrealBloomPass || !THREE.RenderPass || !THREE.ShaderPass) return;
  try {
    const bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.4, 0.1);
    bloomComposer = new THREE.EffectComposer(renderer);
    bloomComposer.renderToScreen = false;
    bloomComposer.addPass(new THREE.RenderPass(scene, camera));
    bloomComposer.addPass(bloomPass);
    const mix = new THREE.ShaderPass(new THREE.ShaderMaterial({
      uniforms: { baseTexture: { value: null }, bloomTexture: { value: bloomComposer.renderTarget2.texture } },
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'uniform sampler2D baseTexture;uniform sampler2D bloomTexture;varying vec2 vUv;void main(){gl_FragColor=texture2D(baseTexture,vUv)+texture2D(bloomTexture,vUv);}',
    }), 'baseTexture');
    mix.needsSwap = true;
    finalComposer = new THREE.EffectComposer(renderer);
    finalComposer.addPass(new THREE.RenderPass(scene, camera));
    finalComposer.addPass(mix);
  } catch (e) { console.warn('تعذّر تشغيل Bloom', e); bloomComposer = finalComposer = null; }
}
function fxResize(w, h) {
  if (!bloomComposer) return;
  bloomComposer.setPixelRatio(PR[qual] * (mobile ? 0.4 : 0.5)); bloomComposer.setSize(w, h);
  finalComposer.setPixelRatio(PR[qual]); finalComposer.setSize(w, h);
}
function applyQuality() { renderer.setPixelRatio(PR[qual]); renderer.setSize(viewW, viewH, false); fxResize(viewW, viewH); }
function renderFX() {
  // المستوى المنخفض يتجاوز الـBloom متعدد المرور لتخفيف حمل GPU على الأجهزة المحدودة.
  if (!bloomComposer || !finalComposer || qual === 0) { renderer.render(scene, camera); return; }
  const fog = scene.fog;
  scene.fog = null;
  renderer.setClearColor(0x000000);
  scene.traverse(darken);
  try {
    bloomComposer.render();
  } finally {
    for (let i = 0; i < stO.length; i++) {
      if (stM[i]) stO[i].material = stM[i];
      else stO[i].visible = true;
    }
    stO.length = 0; stM.length = 0;
    scene.fog = fog;
    renderer.setClearColor(CONFIG.bg);
  }
  finalComposer.render();
}
fxInit();

// ---------- خلفية الفضاء: شمس + أرض + قمر + مريخ + مشتري + زحل (كلها 3D، الخامات بالكود) ----------
const hash3 = (x, y, z) => { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); };
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = x - xi, v = y - yi, w = z - zi, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v), sw = w * w * (3 - 2 * w);
  const L = (a, b, t) => a + (b - a) * t, H = (i, k, l) => hash3(xi + i, yi + k, zi + l);
  return L(L(L(H(0, 0, 0), H(1, 0, 0), su), L(H(0, 1, 0), H(1, 1, 0), su), sv),
           L(L(H(0, 0, 1), H(1, 0, 1), su), L(H(0, 1, 1), H(1, 1, 1), su), sv), sw);
}
function fbm(x, y, z, o) { let a = 0.5, s = 0, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f, z * f); f *= 2; a *= 0.5; } return s; }
const mixc = (a, b, t) => a + (b - a) * t, cl01 = (v) => Math.min(1, Math.max(0, v));
function paint(w, h, fn) {                                       // خامة كروية بدون خط وصل
  const sc = mobile ? 0.5 : 1; w = Math.round(w * sc); h = Math.round(h * sc);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  for (let j = 0; j < h; j++) {
    const lat = (0.5 - j / (h - 1)) * Math.PI, cs = Math.cos(lat), y = Math.sin(lat);
    for (let i = 0; i < w; i++) {
      const lon = (i / w) * Math.PI * 2, o = (j * w + i) * 4, p = fn(cs * Math.cos(lon), y, cs * Math.sin(lon));
      d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2]; d[o + 3] = p[3] === undefined ? 255 : p[3];
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}
const backdrop = new THREE.Group(); scene.add(backdrop);
const bodies = [], spinners = [];
function sphereOf(r, map, seg) {
  return new THREE.Mesh(new THREE.SphereGeometry(r, seg || 40, seg ? Math.round(seg * 0.7) : 28), new THREE.MeshStandardMaterial({
    map, emissive: 0xFFFFFF, emissiveMap: map, emissiveIntensity: 0.35, roughness: 0.9, metalness: 0, fog: false, envMapIntensity: 0.15 }));
}
// nx/ny: مكان الجرم بالنسبة لنصف عرض/ارتفاع الشاشة، D: البعد. بتتظبط تلقائياً مع شكل الشاشة (موبايل/كمبيوتر)
function addBody(g, nx, ny, D) { backdrop.add(g); bodies.push({ g, nx, ny, D }); }
function layoutBackdrop() {
  for (const b of bodies) {
    const hh = b.D * 0.637, hw = hh * Math.min(camera.aspect, 1.8);
    b.g.position.set(b.nx * hw, (b.ny - 0.17) * hh, -b.D);      // 0.17 تعويض ميلان الكاميرا لتحت
  }
}
{
  // الشمس (أعلى اليمين) مع هالة تتوهّج بالـ Bloom
  const sun = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(240, 32, 24), new THREE.MeshBasicMaterial({ color: 0xFFD9A0, fog: false, toneMapped: false }));
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(['255,240,200', '255,150,50']), blending: THREE.AdditiveBlending,
    transparent: true, depthWrite: false, toneMapped: false, fog: false, opacity: 0.6 }));
  halo.scale.set(1500, 1500, 1);
  sun.add(core, halo); glowOn(core); glowOn(halo);
  addBody(sun, 0.78, 0.55, 2400);

  // الأرض (يسار تحت) + غيوم + غلاف جوي أزرق
  const earth = new THREE.Group(), R = 120;
  const eMap = paint(512, 256, (x, y, z) => {
    const n = fbm(x * 2.2 + 3, y * 2.2, z * 2.2, 5);
    if (Math.abs(y) > 0.9 - n * 0.12) return [240, 246, 255];
    if (n > 0.52) { const e = cl01((n - 0.52) * 4), dry = cl01(fbm(x * 3 + 9, y * 3, z * 3, 3) * 2 - 0.6);
      return [mixc(40, 150, dry) + e * 40, mixc(105, 120, dry) + e * 20, mixc(45, 70, dry) + e * 20]; }
    const dp = cl01((0.52 - n) * 3);
    return [mixc(40, 8, dp), mixc(110, 35, dp), mixc(185, 95, dp)];
  });
  const cMap = paint(512, 256, (x, y, z) => [255, 255, 255, cl01((fbm(x * 3 + 7, y * 3 + 2, z * 3, 5) - 0.48) * 4) * 230]);
  const land = sphereOf(R, eMap, 48), clouds = sphereOf(R * 1.012, cMap, 48);
  clouds.material.transparent = true; clouds.material.depthWrite = false;
  const atm = new THREE.Mesh(new THREE.SphereGeometry(R * 1.07, 48, 32), new THREE.ShaderMaterial({
    vertexShader: 'varying vec3 vN;void main(){vN=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: 'varying vec3 vN;void main(){float i=clamp(pow(max(0.72-dot(vN,vec3(0.0,0.0,1.0)),0.0),3.0),0.0,1.0);gl_FragColor=vec4(0.25,0.55,1.0,1.0)*i;}',
    side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  earth.add(land, clouds, atm); earth.rotation.z = 0.4;
  spinners.push([land, 0.03], [clouds, 0.042]);
  addBody(earth, -0.72, -0.38, 700);

  // القمر (قريب من الأرض)
  const moon = new THREE.Group();
  const mm = sphereOf(16, paint(256, 128, (x, y, z) => { const n = fbm(x * 4, y * 4, z * 4, 5), m = fbm(x * 1.5 + 5, y * 1.5, z * 1.5, 3), v = (m > 0.55 ? 95 : 140) + n * 70; return [v, v, v * 0.97]; }), 24);
  moon.add(mm); spinners.push([mm, 0.02]);
  addBody(moon, -0.42, 0.1, 600);

  // المريخ (فوق وسط، صغير وبعيد)
  const mars = new THREE.Group();
  const ma = sphereOf(45, paint(256, 128, (x, y, z) => { const n = fbm(x * 3, y * 3, z * 3, 5); return Math.abs(y) > 0.93 ? [245, 240, 235] : [170 + n * 60, 80 + n * 40, 45 + n * 25]; }), 28);
  mars.add(ma); spinners.push([ma, 0.025]);
  addBody(mars, 0.02, 0.62, 1100);

  // المشتري (يمين تحت، بعيد وكبير)
  const jup = new THREE.Group();
  const ju = sphereOf(150, paint(256, 128, (x, y, z) => { const w = fbm(x * 2, y * 0.4, z * 2, 3), b = Math.sin(Math.asin(y) * 16 + w * 5) * 0.5 + 0.5;
    return [mixc(150, 235, b), mixc(100, 205, b), mixc(65, 165, b)]; }), 36);
  jup.add(ju); spinners.push([ju, 0.05]);
  addBody(jup, 0.62, -0.3, 1500);

  // زحل بحلقاته (أعلى اليسار)
  const sat = new THREE.Group(), SR = 120;
  const sa = sphereOf(SR, paint(256, 128, (x, y, z) => { const w = fbm(x * 2, y * 0.5, z * 2, 3), b = Math.sin(Math.asin(y) * 20 + w * 2) * 0.5 + 0.5;
    return [mixc(200, 235, b), mixc(175, 210, b), mixc(120, 160, b)]; }), 36);
  const rc = document.createElement('canvas'); rc.width = rc.height = 256;
  const rg = rc.getContext('2d');
  rg.lineWidth = 2;
  for (let rr = 75; rr < 128; rr += 1.5) {
    const t = (rr - 75) / 53, a = (0.3 + 0.6 * Math.abs(Math.sin(rr * 0.35))) * (t > 0.62 && t < 0.7 ? 0.08 : 0.9);
    rg.strokeStyle = 'rgba(225,200,160,' + a.toFixed(2) + ')'; rg.beginPath(); rg.arc(128, 128, rr, 0, 6.2832); rg.stroke();
  }
  const ring = new THREE.Mesh(new THREE.RingGeometry(SR * 1.4, SR * 2.4, 96), new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(rc), transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false }));
  ring.rotation.x = -Math.PI / 2;
  sat.add(sa, ring); sat.rotation.set(0.45, 0, -0.3); spinners.push([sa, 0.04]);
  addBody(sat, -0.7, 0.62, 2000);
}
function updateBackdrop(dt) {
  backdrop.position.set(camera.position.x * 0.92, (camera.position.y - 2.1) * 0.92, 0);   // بارالاكس خفيف
  for (const s of spinners) s[0].rotation.y += s[1] * dt;
}

// ---------- النجوم ----------
const stars = createStars();
scene.add(stars.points, stars.lines);
for (let i = 0; i < CONFIG.starCount; i++) spawn(i, true);

function spawn(i, anywhere) {
  const a = Math.random() * Math.PI * 2;
  const r = 4 + Math.pow(Math.random(), 0.7) * 46;
  stars.pos[i * 3]     = Math.cos(a) * r;
  stars.pos[i * 3 + 1] = Math.sin(a) * r * 0.7;
  stars.pos[i * 3 + 2] = anywhere ? camera.position.z - Math.random() * CONFIG.depth : -CONFIG.depth;
  stars.vel[i] = 0.6 + Math.random() * 0.8;
}

function createStars() {
  const n = CONFIG.starCount;
  const s = { pos: new Float32Array(n * 3), vel: new Float32Array(n), seg: new Float32Array(n * 6) };
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(s.pos, 3));
  s.points = new THREE.Points(pg, new THREE.PointsMaterial({
    color: CONFIG.star, size: 0.4, sizeAttenuation: true, fog: true, toneMapped: false,
  }));
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(s.seg, 3));
  s.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({
    color: CONFIG.star, transparent: true, opacity: 0.5, fog: true, toneMapped: false,
  }));
  s.points.frustumCulled = false;
  s.lines.frustumCulled = false;
  return s;
}

function updateStars(dt) {
  const { pos, vel, seg } = stars;
  const limit = camera.position.z + 1;
  const sp = CONFIG.speed * speedMul * flow;
  const streakK = CONFIG.streak * (1 + (speedMul - 1) * 1.8);
  stars.lines.material.opacity = 0.4 + Math.min(0.45, (speedMul - 1) * 0.4);
  for (let i = 0; i < CONFIG.starCount; i++) {
    pos[i * 3 + 2] += sp * vel[i] * dt;
    if (pos[i * 3 + 2] > limit) spawn(i, false);
    const len = sp * vel[i] * streakK, o = i * 6;
    seg[o] = pos[i * 3]; seg[o + 1] = pos[i * 3 + 1]; seg[o + 2] = pos[i * 3 + 2];
    seg[o + 3] = pos[i * 3]; seg[o + 4] = pos[i * 3 + 1]; seg[o + 5] = pos[i * 3 + 2] - len;
  }
  stars.points.geometry.attributes.position.needsUpdate = true;
  stars.lines.geometry.attributes.position.needsUpdate = true;
}

// ---------- السفينة ----------
let ship = createShip(currentShipSpec, shipyard.getSelectedEngineColor());
scene.add(ship.root);

function makeFlame(r, len, hex) {
  const g = new THREE.ConeGeometry(r, len, 20, 1, true);
  g.translate(0, len / 2, 0);                       // القاعدة عند y=0
  const c = new THREE.Color(hex), col = [], p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {               // يتلاشى لحد الطرف
    const k = 1 - p.getY(i) / len;
    col.push(c.r * k, c.g * k, c.b * k);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.rotateX(Math.PI / 2);                           // الطرف ناحية +z (ورا)
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({
    vertexColors: true, blending: THREE.AdditiveBlending, transparent: true,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }));
}

function glowTexture(cs) {
  cs = cs || ['255,190,120', '255,122,26'];
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(' + cs[0] + ',1)');
  gr.addColorStop(0.35, 'rgba(' + cs[1] + ',0.55)');
  gr.addColorStop(1, 'rgba(' + cs[1] + ',0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function createShip(spec, engineColorHex) {
  spec = spec || currentShipSpec || { visual: {} };
  const visual = spec.visual || {};
  const engineColor = new THREE.Color(engineColorHex || visual.accentColor || CONFIG.engine);
  const engineHex = engineColor.getHex();
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';                      // يلف ثم يميل ثم يتدحرج
  const model = new THREE.Group();
  root.add(model);

  const ivory = new THREE.MeshPhysicalMaterial({
    color: visual.hullColor || 0xF5F0E8, metalness: 0.2, roughness: 0.22,
    clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.1,
  });
  const wingMat = ivory.clone(); wingMat.color.setHex(visual.wingColor || 0xE6DFD0);
  const glass = new THREE.MeshPhysicalMaterial({
    color: visual.cockpitColor || 0x07090D, metalness: 0.85, roughness: 0.04,
    clearcoat: 1, clearcoatRoughness: 0, envMapIntensity: 1.6,
  });
  const metal = new THREE.MeshStandardMaterial({ color: 0x2B2F36, metalness: 0.9, roughness: 0.4 });

  // الجسم: مقطع انسيابي (lathe) رأسه للأمام
  const prof = [[0, 1.7], [0.1, 1.55], [0.24, 1.2], [0.38, 0.7], [0.46, 0.1],
                [0.48, -0.4], [0.44, -0.9], [0.36, -1.25], [0.3, -1.3]]
    .map(p => new THREE.Vector2(p[0], p[1]));
  const hullGeo = new THREE.LatheGeometry(prof, 36);
  hullGeo.rotateX(-Math.PI / 2);
  hullGeo.scale(1, 0.8, 1);
  const hullMesh = new THREE.Mesh(hullGeo, ivory);
  model.add(hullMesh);

  // الكابينة الزجاجية
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), glass);
  cockpit.scale.set(0.3, 0.22, 0.75);
  cockpit.position.set(0, 0.28, -0.5);
  model.add(cockpit);

  // الجناحان (مع ميل بسيط لفوق)
  const ws = new THREE.Shape();
  ws.moveTo(0, -0.7); ws.lineTo(2.1, 0.55); ws.lineTo(2.1, 0.95); ws.lineTo(0, 1.0); ws.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(ws, {
    depth: 0.06, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2,
  });
  wingGeo.rotateX(Math.PI / 2);
  wingGeo.translate(0, 0.03, 0.2);
  wingGeo.rotateZ(0.08);
  const wr = new THREE.Mesh(wingGeo, wingMat);
  const wl = new THREE.Mesh(wingGeo, wingMat);
  wl.scale.x = -1;
  wr.position.y = wl.position.y = -0.08;
  wr.scale.x = Number(visual.wingSpan) || 1; wl.scale.x = -(Number(visual.wingSpan) || 1);
  model.add(wr, wl);

  // أضواء أطراف الأجنحة
  const tipMat = new THREE.MeshBasicMaterial({ color: engineHex, toneMapped: false });
  [-1, 1].forEach(s => {
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), tipMat);
    tip.position.set(s * 2.12 * (Number(visual.wingSpan) || 1), 0.08, 0.95);
    model.add(tip);
  });

  // الذيل
  const fs = new THREE.Shape();
  fs.moveTo(0, 0); fs.lineTo(0.9, 0); fs.lineTo(0.95, 0.7); fs.lineTo(0.7, 0.7); fs.closePath();
  const finGeo = new THREE.ExtrudeGeometry(fs, { depth: 0.06, bevelEnabled: false });
  finGeo.rotateY(-Math.PI / 2);
  finGeo.translate(0.03, 0.28, 0.4);
  model.add(new THREE.Mesh(finGeo, wingMat));

  // تفاصيل إضافية: مدافع الأجنحة، حلقات الهيكل، جنيحات أمامية، شرائط حواف الأجنحة، هوائي
  const accent = new THREE.MeshBasicMaterial({ color: visual.accentColor || 0xE0640F, toneMapped: false });
  const put = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); model.add(m); return m; };
  const gunGeo = new THREE.CylinderGeometry(0.07, 0.09, 1.4, 14); gunGeo.rotateX(Math.PI / 2);
  const gunTip = new THREE.CylinderGeometry(0.095, 0.095, 0.07, 14); gunTip.rotateX(Math.PI / 2);
  [-1, 1].forEach(s => {
    put(gunGeo, metal, s * 0.75, -0.06, -0.2);
    put(gunTip, accent, s * 0.75, -0.06, -0.9);
    put(new THREE.BoxGeometry(0.6, 0.03, 0.34), wingMat, s * 0.62, 0.0, -0.95).rotation.z = -s * 0.12;
    put(new THREE.BoxGeometry(2.28, 0.03, 0.045), accent, s * 1.075, 0.05, 0.14).rotation.y = -s * 0.544;
  });
  [[0.1, 0.475, metal], [0.5, 0.43, metal], [0.9, 0.37, accent]].forEach(r => {
    put(new THREE.TorusGeometry(r[1], 0.014, 8, 40), r[2], 0, 0, r[0]).scale.y = 0.8;
  });
  put(new THREE.CylinderGeometry(0.008, 0.012, 0.4, 6), metal, 0, 1.15, 1.2);

  // أجنحة أدق: لوح معدني غامق مطعّم + عروق عرضية + جنيحات الأطراف + فتحات تهوية على جنب الجسم
  const Lx = (x) => -0.35 + 0.5333 * (x - 0.3), Tx = (x) => 0.9 - 0.0333 * (x - 0.3);
  const inlay = new THREE.Shape();
  inlay.moveTo(0.3, -0.35); inlay.lineTo(1.8, 0.45); inlay.lineTo(1.8, 0.85); inlay.lineTo(0.3, 0.9); inlay.closePath();
  const inlayGeo = new THREE.ExtrudeGeometry(inlay, { depth: 0.012, bevelEnabled: false });
  inlayGeo.rotateX(Math.PI / 2); inlayGeo.translate(0, 0.072, 0.2); inlayGeo.rotateZ(0.08);
  const ri = new THREE.Mesh(inlayGeo, metal), li = new THREE.Mesh(inlayGeo, metal);
  li.scale.x = -(Number(visual.wingSpan) || 1); ri.scale.x = Number(visual.wingSpan) || 1; ri.position.y = li.position.y = -0.08;
  model.add(ri, li);
  [-1, 1].forEach(s => {
    [0.6, 0.95, 1.3, 1.65].forEach(x => {
      put(new THREE.BoxGeometry(0.018, 0.012, Tx(x) - Lx(x)), accent, s * x, -0.002 + 0.08 * x, (Lx(x) + Tx(x)) / 2 + 0.2).rotation.z = s * 0.08;
    });
    put(new THREE.BoxGeometry(0.035, 0.38, 0.46), wingMat, s * 2.1, 0.26, 0.95).rotation.z = -s * 0.2;
    put(new THREE.BoxGeometry(0.04, 0.03, 0.46), accent, s * 2.14, 0.44, 0.95).rotation.z = -s * 0.2;
    put(new THREE.BoxGeometry(0.03, 0.12, 0.55), metal, s * 0.49, -0.02, 0.35);
  });

  // تفاصيل هيكل خاصة بكل طراز؛ جميعها هندسات محلية مولّدة برمجيًا.
  const profile = visual.profile || 'balanced';
  if (profile === 'comet') {
    const podMat = new THREE.MeshStandardMaterial({ color: 0x6CAFC4, metalness: 0.82, roughness: 0.26 });
    const podGeo = new THREE.CylinderGeometry(0.16, 0.23, 1.18, 12); podGeo.rotateX(Math.PI / 2);
    [-1, 1].forEach(side => {
      const pod = put(podGeo, podMat, side * 1.12, -0.12, 1.0); pod.rotation.z = side * 0.08;
      put(new THREE.TorusGeometry(0.2, 0.035, 8, 18), accent, side * 1.12, -0.12, 1.52);
    });
  } else if (profile === 'guardian') {
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x44666B, metalness: 0.9, roughness: 0.34 });
    [-1, 1].forEach(side => {
      const plate = put(new THREE.BoxGeometry(0.62, 0.2, 1.1), armorMat, side * 1.65, 0.08, 0.42);
      plate.rotation.z = -side * 0.12;
      put(new THREE.TorusGeometry(0.38, 0.045, 8, 22), accent, side * 1.9, 0.11, 0.44).scale.z = 0.55;
    });
  } else if (profile === 'phantom') {
    const stealthMat = new THREE.MeshStandardMaterial({ color: 0x28283C, metalness: 0.9, roughness: 0.22 });
    const bladeGeo = new THREE.ConeGeometry(0.18, 1.6, 5); bladeGeo.rotateX(Math.PI / 2);
    [-1, 1].forEach(side => {
      const blade = put(bladeGeo, stealthMat, side * 1.65, 0.02, 0.12); blade.rotation.z = side * -0.48;
      put(new THREE.BoxGeometry(0.04, 0.035, 1.35), accent, side * 1.34, 0.08, 0.26).rotation.z = side * -0.2;
    });
  } else if (profile === 'titan') {
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x786044, metalness: 0.88, roughness: 0.3 });
    [-1, 1].forEach(side => {
      const plate = put(new THREE.BoxGeometry(0.86, 0.44, 1.15), armorMat, side * 1.48, -0.12, 0.38);
      plate.rotation.z = -side * 0.09;
      put(new THREE.CylinderGeometry(0.16, 0.2, 0.72, 12), metal, side * 0.68, 0.0, 1.24).rotation.x = Math.PI / 2;
      put(new THREE.CircleGeometry(0.13, 14), accent, side * 0.68, 0.0, 1.62);
    });
    const dorsal = put(new THREE.BoxGeometry(0.58, 0.3, 1.05), armorMat, 0, 0.25, 0.32);
    dorsal.rotation.x = -0.12;
  }

  // المحرك: فوهة + قرص مضيء + لهب + وهج
  const nozzleGeo = new THREE.CylinderGeometry(profile === 'titan' ? 0.34 : 0.27, profile === 'titan' ? 0.42 : 0.33, 0.3, 28);
  nozzleGeo.rotateX(Math.PI / 2);
  const nozzle = new THREE.Mesh(nozzleGeo, metal);
  nozzle.position.set(0, 0, 1.4);
  model.add(nozzle);

  const core = new THREE.Mesh(new THREE.CircleGeometry(0.25, 28),
    new THREE.MeshBasicMaterial({ color: engineHex, toneMapped: false }));
  core.position.z = 1.56;
  model.add(core);

  const outer = makeFlame(0.26, 1.9, engineHex);
  const inner = makeFlame(0.14, 1.2, 0xFFD9A0);
  outer.position.z = inner.position.z = 1.56;
  model.add(outer, inner);

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture([Math.round(engineColor.r * 255) + ',' + Math.round(engineColor.g * 255) + ',' + Math.round(engineColor.b * 255), Math.round(engineColor.r * 220) + ',' + Math.round(engineColor.g * 220) + ',' + Math.round(engineColor.b * 220)]), blending: THREE.AdditiveBlending, transparent: true,
    depthWrite: false, toneMapped: false,
  }));
  glow.position.z = 1.8;
  glow.material.opacity = 0.55;
  model.add(glow);

  const light = new THREE.PointLight(engineHex, 1.0, 7);
  light.position.z = 2.2;
  model.add(light);

  [core, outer, inner].forEach(glowOn);
  model.traverse(o => { if (o.material === tipMat) glowOn(o); });
  const shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(2.7, 24, 16), new THREE.MeshBasicMaterial({
    color: engineHex, wireframe: true, transparent: true, opacity: 0.2,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  shieldMesh.visible = false;
  root.add(shieldMesh);
  glowOn(shieldMesh);
  return { root, model, outer, inner, glow, light, shieldMesh, x: 0, y: 0, roll: 0, pitch: 0, yaw: 0, spec, engineHex };
}

function updateShip(dt, t, axis, rangeX) {
  const px = ship.x, py = ship.y;
  ship.x += (axis.x * rangeX - ship.x) * damp(shipRate, dt);
  ship.y += (axis.y * CONFIG.rangeY - ship.y) * damp(shipRate, dt);
  const vx = (ship.x - px) / dt, vy = (ship.y - py) / dt;

  // ميلان زي الطيارة: تدحرج + ميل + التفاف خفيف
  ship.roll  += (clamp(-vx * 0.07, -0.85, 0.85) - ship.roll)  * damp(6, dt);
  ship.pitch += (clamp(vy * 0.05, -0.4, 0.4)    - ship.pitch) * damp(6, dt);
  ship.yaw   += (clamp(-vx * 0.03, -0.35, 0.35) - ship.yaw)   * damp(6, dt);

  ship.root.position.set(ship.x, ship.y + Math.sin(t * 1.3) * 0.06, 0);
  ship.root.rotation.set(ship.pitch, ship.yaw, ship.roll + Math.sin(t * 0.8) * 0.02);
  if (typeof combat !== 'undefined') {
    ship.shieldMesh.visible = gameMode === 'adventure' && combat.isShielded();
    if (ship.shieldMesh.visible) {
      const shieldScale = 1 + Math.sin(t * 5.5) * 0.035;
      ship.shieldMesh.scale.setScalar(shieldScale);
      ship.shieldMesh.rotation.y += dt * 0.35;
    }
    ship.root.visible = state !== 'over' && (!combat.isInvulnerable() || Math.floor(t * 18) % 2 === 0);
  }

  // رفرفة اللهب
  const f = (1 + Math.sin(t * 38) * 0.06 + Math.random() * 0.12) * (0.9 + 0.12 * speedMul);
  ship.outer.scale.set(1, 1, f);
  ship.inner.scale.set(1, 1, f * 0.95);
  const gs = 1.6 + Math.random() * 0.3;
  ship.glow.scale.set(gs, gs, 1);
  ship.light.intensity = 0.9 + Math.random() * 0.3;
}

// ---------- الإدخال: ماوس + لمس + أسهم ----------
const input = { fireKey: 0, fireBtn: 0, fireMouse: 0, px: 0, py: 0, kx: 0, ky: 0, keys: { left: 0, right: 0, up: 0, down: 0 } };
const hint = document.getElementById('hint');
const showHint = () => {
  hint.classList.remove('hide');
  clearTimeout(showHint.t);
  showHint.t = setTimeout(() => hint.classList.add('hide'), 4500);
};

window.addEventListener('pointermove', (e) => {
  if (state === 'paused' || hangarOpen) return;
  if (e.target.closest && e.target.closest('.ctl')) return;   // إصبع زر النار ما يحرّكش السفينة
  input.px = (e.clientX / window.innerWidth) * 2 - 1;
  input.py = -((e.clientY / window.innerHeight) * 2 - 1);
});
['pointerup', 'pointercancel'].forEach(ev => window.addEventListener(ev, (e) => {
  if (e.pointerType === 'mouse') input.fireMouse = 0;
  if (e.pointerType === 'touch' && !(e.target.closest && e.target.closest('.ctl'))) { input.px = 0; input.py = 0; }   // الإصبع يرفع = السفينة ترجع للنص
}));

const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
};
window.addEventListener('keydown', (e) => {
  if (state !== 'playing') return;
  const k = KEYMAP[e.code];
  if (!k) return;
  input.keys[k] = 1; e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  const k = KEYMAP[e.code];
  if (k) input.keys[k] = 0;
});
window.addEventListener('blur', () => { for (const k in input.keys) input.keys[k] = 0; input.fireKey = input.fireBtn = input.fireMouse = 0; });
window.addEventListener('keydown', (e) => { if (e.code === 'Space' && state === 'playing') { input.fireKey = 1; e.preventDefault(); } });
window.addEventListener('keyup', (e) => { if (e.code === 'Space') input.fireKey = 0; });
canvas.addEventListener('pointerdown', (e) => { if (state === 'playing' && e.pointerType === 'mouse' && e.button === 0) input.fireMouse = 1; });
{
  const fb = document.getElementById('fire'), mb = document.getElementById('mute');
  fb.addEventListener('pointerdown', (e) => { e.preventDefault(); if (state !== 'playing') return; input.fireBtn = 1; fb.classList.add('down'); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => fb.addEventListener(ev, () => { input.fireBtn = 0; fb.classList.remove('down'); }));
  fb.addEventListener('contextmenu', (e) => e.preventDefault());
  mb.textContent = gameSettings.muted ? '🔇' : '🔊';
  mb.addEventListener('click', () => {
    gameSettings.muted = !gameSettings.muted;
    audio.init();
    audio.setMuted(gameSettings.muted);
    mb.textContent = gameSettings.muted ? '🔇' : '🔊';
    saveProfile();
  });
}

function getAxis(dt) {
  const k = input.keys;
  input.kx += (k.right - k.left - input.kx) * damp(8, dt);
  input.ky += (k.up - k.down - input.ky) * damp(8, dt);
  const axis = Math.abs(input.kx) + Math.abs(input.ky) > 0.03
    ? { x: input.kx, y: input.ky }
    : { x: input.px, y: input.py };
  return {
    x: clamp(axis.x * gameSettings.sensitivity, -1, 1),
    y: clamp(axis.y * gameSettings.sensitivity, -1, 1)
  };
}

// ---------- الحجم ----------
let rangeX = 6.5, viewW = 0, viewH = 0;
function resize() {
  const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
  if (!w || !h) return;
  if (w === viewW && h === viewH && renderer.getPixelRatio() === PR[qual]) return;
  viewW = w; viewH = h;
  renderer.setPixelRatio(PR[qual]);
  renderer.setSize(w, h, false);
  fxResize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  layoutBackdrop();
  rangeX = Math.min(6.5, 9 * camera.aspect);
}
let resizeFrame = 0;
function requestResize() {
  if (resizeFrame) return;
  resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; resize(); });
}
window.addEventListener('resize', requestResize, { passive: true });
window.addEventListener('orientationchange', requestResize, { passive: true });
if (window.ResizeObserver) new ResizeObserver(requestResize).observe(canvas);
resize();

// ---------- النيازك ----------
const AST = { count: 36, minZ: 90 };
const rockMats = [0x7A7266, 0x5F5B58, 0x8A7F70, 0x6B6A6E].map(c => new THREE.MeshStandardMaterial({
  color: c, flatShading: true, roughness: 0.95, metalness: 0.05, envMapIntensity: 0.5,
}));

// صخرة: كرة مضلعة مع إزاحة عشوائية لكل رأس (نفس الإزاحة للرؤوس المتطابقة)
function makeRockGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position, cache = {}, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = Math.round(v.x * 1000) + ',' + Math.round(v.y * 1000) + ',' + Math.round(v.z * 1000);
    if (cache[key] === undefined) cache[key] = 0.72 + Math.random() * 0.5;
    v.multiplyScalar(cache[key]);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}
const rockGeos = [0, 1, 2, 3, 4].map(makeRockGeometry);

const barGeo = new THREE.PlaneGeometry(1, 1); barGeo.translate(0.5, 0, 0);
function makeBar() {
  const g = new THREE.Group();
  const bg = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: 0x12151B, transparent: true, opacity: 0.75, depthTest: false, fog: false, toneMapped: false }));
  const fill = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: 0xF5F0E8, depthTest: false, fog: false, toneMapped: false }));
  bg.renderOrder = 20; fill.renderOrder = 21;
  g.add(bg, fill); g.visible = false; scene.add(g);
  return { g, bg, fill };
}
function placeBar(a) {
  const b = a.bar, m = a.mesh.position;
  const show = a.active && a.maxHp > 1 && m.z > -120 && m.z < camera.position.z;
  b.g.visible = show;
  if (!show) return;
  const w = 1.1 + a.r * 0.8, ratio = a.hp / a.maxHp;
  b.g.position.set(m.x, m.y + a.r * 1.3 + 0.55, m.z);
  b.g.quaternion.copy(camera.quaternion);
  b.bg.scale.set(w + 0.12, 0.26, 1); b.bg.position.x = -(w + 0.12) / 2;
  b.fill.scale.set(w * ratio, 0.14, 1); b.fill.position.x = -w / 2;
  b.fill.material.color.setHex(ratio > 0.5 ? 0xF5F0E8 : ratio > 0.25 ? 0xFF7A1A : 0xFF3B2A);
}
const asteroids = [];
for (let i = 0; i < AST.count; i++) {
  const mesh = new THREE.Mesh(rockGeos[i % 5], rockMats[i % 4]);
  mesh.visible = false;
  scene.add(mesh);
  asteroids.push({ i, mesh, bar: makeBar(), hp: 1, maxHp: 1, active: false, r: 1, vx: 0, vy: 0, vz: 0, sx: 0, sy: 0, sz: 0 });
}

let playTime = 0;   // ثواني اللعب الفعلية
const worldManager = window.STARDRIFT.Worlds.create({ THREE, scene, renderer, stars, rockMaterials: rockMats, ambientLight, keyLight: sun, config: CONFIG });
const bossFight = window.STARDRIFT.BossSystem.create({ THREE, scene });
let bossSequenceIndex = 0, bossesDefeated = 0, bossBonusScore = 0, worldsReached = 1, lastBossDefeatDistance = -Infinity;
const bossesAttemptedByWorld = [0, 0, 0, 0, 0];
const bossesDefeatedByWorld = [0, 0, 0, 0, 0];
let worldTransitionTimer = 0;

function spawnAsteroid(a, initial) {
  const worldProfile = worldManager.getCurrent();
  const size = (0.6 + Math.pow(Math.random(), 2.2) * 2.6) * worldProfile.asteroidScale; // تزداد أحجام النيازك تدريجيًا حسب العالم
  a.r = size;
  a.maxHp = a.hp = Math.max(1, Math.round(size * size * 0.9));   // الأكبر = صحة أكتر
  a.mesh.scale.set(size * (0.75 + Math.random() * 0.5), size * (0.75 + Math.random() * 0.5), size * (0.75 + Math.random() * 0.5));
  a.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
  const spin = 1.2 / (0.6 + size * 0.5);                         // الأكبر بيلف أبطأ
  a.sx = (Math.random() - 0.5) * 2 * spin;
  a.sy = (Math.random() - 0.5) * 2 * spin;
  a.sz = (Math.random() - 0.5) * 2 * spin;

  const z0 = initial ? -(AST.minZ + Math.random() * (CONFIG.depth - AST.minZ))
                     : -(CONFIG.depth + Math.random() * 40);
  a.vz = CONFIG.speed * (0.9 + Math.random() * 0.4) * worldProfile.hazard; // تختلف سرعة النيازك حسب خطورة العالم
  let x0, y0;
  if (Math.random() < 0.3 + Math.min(0.25, playTime / 240)) {    // نيزك مصوّب على السفينة (نسبته بتزيد)
    x0 = (Math.random() - 0.5) * 2 * (rangeX + 8);
    y0 = (Math.random() - 0.5) * 2 * (CONFIG.rangeY + 5);
    const T = -z0 / a.vz;
    a.vx = (ship.x - x0) / T;
    a.vy = (ship.y - y0) / T;
  } else {                                                       // نيزك عادي بانجراف خفيف
    x0 = (Math.random() - 0.5) * 2 * (rangeX + 4);
    y0 = (Math.random() - 0.5) * 2 * (CONFIG.rangeY + 3);
    a.vx = (Math.random() - 0.5) * 2;
    a.vy = Math.random() - 0.5;
  }
  a.mesh.position.set(x0, y0, z0);
  a.active = true;
  a.mesh.visible = true;
}

function updateAsteroids(dt, activeN) {
  const k = dt * flow * speedMul, kr = dt * flow;
  for (const a of asteroids) {
    if (!a.active) { if (a.i < activeN) spawnAsteroid(a, false); continue; }
    const m = a.mesh;
    m.position.x += a.vx * k;
    m.position.y += a.vy * k;
    m.position.z += a.vz * k;
    m.rotation.x += a.sx * kr; m.rotation.y += a.sy * kr; m.rotation.z += a.sz * kr;
    placeBar(a);
    if (m.position.z > camera.position.z + 6) {                  // عدّى السفينة
      if (a.i < activeN) spawnAsteroid(a, false);
      else { a.active = false; m.visible = false; a.bar.g.visible = false; }
    }
  }
}

// ---------- كرات الطاقة ----------
const ORB = { count: 10, r: 0.5 };
const orbTex = glowTexture();
const orbs = [];
for (let i = 0; i < ORB.count; i++) {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 14),
    new THREE.MeshBasicMaterial({ color: 0xFFC48A, toneMapped: false }));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14),
    new THREE.MeshBasicMaterial({ color: CONFIG.engine, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: orbTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false,
  }));
  glow.scale.set(2.6, 2.6, 1);
  g.add(core, halo, glow);
  [core, halo, glow].forEach(glowOn);
  g.visible = false;
  scene.add(g);
  orbs.push({ g, glow, active: false, vz: CONFIG.speed, phase: Math.random() * 6 });
}

function spawnOrb(initial) {
  const o = orbs.find(q => !q.active);
  if (!o) return;
  o.vz = CONFIG.speed;
  o.g.position.set((Math.random() - 0.5) * 2 * rangeX * 0.9,
                   (Math.random() - 0.5) * 2 * CONFIG.rangeY * 0.9,
                   initial ? -(100 + Math.random() * 100) : -CONFIG.depth * 0.92);
  o.active = true;
  o.g.visible = true;
}

function updateOrbs(dt, t) {
  const k = dt * flow * speedMul;
  for (const o of orbs) {
    if (!o.active) continue;
    const p = o.g.position;
    p.z += o.vz * k;
    if (state === 'playing') {                                    // مغناطيس خفيف لما تقرّب
      const dx = ship.x - p.x, dy = ship.y - p.y;
      if (dx * dx + dy * dy + p.z * p.z < 30) {
        const pull = Math.min(1, 3 * dt);
        p.x += dx * pull; p.y += dy * pull;
      }
    }
    const s = 2.6 + Math.sin(t * 6 + o.phase) * 0.35;
    o.glow.scale.set(s, s, 1);
    if (p.z > camera.position.z + 6) { o.active = false; o.g.visible = false; }
  }
}


// ---------- تعزيزات نمط Adventure: أجسام قليلة مع هندسات ومواد معاد استخدامها ----------
const POWERUP_TYPES = [
  { id: 'shield', label: 'درع الطاقة', color: 0x65D9FF, weight: 25 },
  { id: 'repair', label: 'إصلاح الهيكل', color: 0x65E6A8, weight: 18 },
  { id: 'triple', label: 'إطلاق ثلاثي', color: 0xB7A0FF, weight: 20 },
  { id: 'rapid', label: 'إطلاق سريع', color: 0xFFD36A, weight: 20 },
  { id: 'pulse', label: 'نبضة طاقة', color: 0xFF8A65, weight: 17 },
];
const POWERUP_COUNT = 5;
const powerupGeometries = [
  new THREE.OctahedronGeometry(0.5, 1),   // shield
  new THREE.DodecahedronGeometry(0.48, 0), // repair
  new THREE.TetrahedronGeometry(0.56, 1),  // triple shot
  new THREE.ConeGeometry(0.43, 0.9, 7),    // rapid fire
  new THREE.TorusGeometry(0.38, 0.13, 8, 18) // pulse
];
const powerupShellGeo = new THREE.IcosahedronGeometry(0.68, 1);
const powerupMaterials = POWERUP_TYPES.map(type => ({
  core: new THREE.MeshBasicMaterial({ color: type.color, toneMapped: false }),
  shell: new THREE.MeshBasicMaterial({ color: type.color, wireframe: true, transparent: true, opacity: 0.56, depthWrite: false, toneMapped: false }),
  glow: new THREE.SpriteMaterial({ map: glowTexture(), color: type.color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })
}));
const powerups = [];
for (let i = 0; i < POWERUP_COUNT; i++) {
  const group = new THREE.Group();
  const typeIndex = i % POWERUP_TYPES.length;
  const core = new THREE.Mesh(powerupGeometries[typeIndex], powerupMaterials[typeIndex].core);
  const shell = new THREE.Mesh(powerupShellGeo, powerupMaterials[typeIndex].shell);
  const glow = new THREE.Sprite(powerupMaterials[typeIndex].glow);
  glow.scale.set(3.2, 3.2, 1);
  group.add(core, shell, glow);
  group.visible = false;
  group.traverse(glowOn);
  scene.add(group);
  powerups.push({ group, core, shell, glow, active: false, type: null, phase: Math.random() * Math.PI * 2 });
}
let powerupTimer = 15;
let toastTimer = 0;

function choosePowerupType() {
  const total = POWERUP_TYPES.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.random() * total;
  for (const type of POWERUP_TYPES) {
    roll -= type.weight;
    if (roll <= 0) return type;
  }
  return POWERUP_TYPES[0];
}

function spawnPowerup() {
  const item = powerups.find(value => !value.active);
  if (!item) return;
  const type = choosePowerupType();
  item.type = type.id;
  const index = POWERUP_TYPES.indexOf(type);
  item.core.geometry = powerupGeometries[index];
  item.core.material = powerupMaterials[index].core;
  item.shell.material = powerupMaterials[index].shell;
  item.glow.material = powerupMaterials[index].glow;
  item.group.position.set((Math.random() - 0.5) * 2 * rangeX * 0.82,
    (Math.random() - 0.5) * 2 * CONFIG.rangeY * 0.78, -CONFIG.depth * 0.88);
  item.group.rotation.set(Math.random() * 2, Math.random() * 2, 0);
  item.active = true;
  item.group.visible = true;
}

function updatePowerups(dt, t) {
  if (gameMode === 'adventure' && state === 'playing') {
    powerupTimer -= dt;
    if (powerupTimer <= 0) {
      spawnPowerup();
      powerupTimer = 17 + Math.random() * 9;
    }
  }
  for (const item of powerups) {
    if (!item.active) continue;
    const p = item.group.position;
    p.z += CONFIG.speed * 0.92 * dt * flow * speedMul;
    item.group.rotation.y += dt * 1.25;
    item.group.rotation.x += dt * 0.45;
    const pulse = 1 + Math.sin(t * 5 + item.phase) * 0.07;
    item.group.scale.setScalar(pulse);
    item.glow.scale.set(3.2 * pulse, 3.2 * pulse, 1);
    if (p.z > camera.position.z + 6) {
      item.active = false;
      item.group.visible = false;
    }
  }
}

function showPowerupToast(message) {
  ui.powerupToast.textContent = message;
  ui.powerupToast.classList.add('show');
  toastTimer = 2.2;
}

function hidePowerupToast() {
  ui.powerupToast.classList.remove('show');
}

function activateEnergyPulse() {
  let affected = 0;
  const center = new THREE.Vector3(ship.x, ship.y, -4.5);
  for (const a of asteroids) {
    if (!a.active) continue;
    const p = a.mesh.position;
    if (p.distanceToSquared(center) > 38 * 38) continue;
    a.hp = Math.max(0, a.hp - 2);
    affected++;
    if (a.hp <= 0) destroyAsteroid(a);
    else {
      placeBar(a);
      spawnBurst(p.x, p.y, p.z, 12, 0xFF9C78, 0.35, 0.35, 7, { drag: 3 });
    }
  }
  const wave = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color: 0xFF9C78, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
  wave.position.set(ship.x, ship.y, -4);
  wave.scale.set(1, 1, 1);
  glowOn(wave);
  scene.add(wave);
  rings.push({ s: wave, life: 0.72, max: 0.72, maxS: 38 });
  shake = Math.max(shake, 0.2);
  audio.pulse();
  showPowerupToast(affected ? 'نبضة الطاقة — أصابت ' + affected + ' نيزك' : 'نبضة الطاقة — لا توجد نيازك قريبة');
}

function applyPowerup(item) {
  const type = item.type;
  item.active = false;
  item.group.visible = false;
  if (type === 'shield') {
    combat.activateShield(8);
    showPowerupToast('درع الطاقة — حماية لمدة 8 ثوانٍ');
  } else if (type === 'repair') {
    const restored = combat.repair(1);
    if (restored) showPowerupToast('تم إصلاح هيكل السفينة +1');
    else {
      energy += 1;
      ui.energy.textContent = String(energy);
      pulse(ui.energyBox);
      showPowerupToast('الهيكل مكتمل — +1 طاقة بديلة');
    }
  } else if (type === 'triple') {
    combat.activateWeapon('triple', 12);
    showPowerupToast('إطلاق ثلاثي — 12 ثانية');
  } else if (type === 'rapid') {
    combat.activateWeapon('rapid', 10);
    showPowerupToast('إطلاق سريع — 10 ثوانٍ');
  } else if (type === 'pulse') {
    activateEnergyPulse();
  }
  audio.powerup();
  updateCombatHud();
}

function collectPowerups() {
  if (gameMode !== 'adventure') return;
  for (const item of powerups) {
    if (!item.active) continue;
    const p = item.group.position;
    if (p.z < -4 || p.z > 4) continue;
    for (const point of shipPoints) {
      const radius = 1.35 + point.r;
      if (point.world.distanceToSquared(p) < radius * radius) {
        applyPowerup(item);
        break;
      }
    }
  }
}

// ---------- التصادم: كرات تغطي جسم السفينة وجناحيها ----------
const shipPoints = [
  [0, 0, 0, 0.62], [0, 0, -1.0, 0.4], [0, 0, 0.9, 0.42],
  [1.7, -0.05, 0.5, 0.42], [-1.7, -0.05, 0.5, 0.42], [0.9, -0.05, 0.3, 0.4], [-0.9, -0.05, 0.3, 0.4],
].map(p => ({ local: new THREE.Vector3(p[0], p[1], p[2]), r: p[3], world: new THREE.Vector3() }));

function syncShipPoints() {
  ship.root.updateMatrixWorld(true);
  for (const s of shipPoints) s.world.copy(s.local).applyMatrix4(ship.root.matrixWorld);
}

function findShipCollision() {
  for (const a of asteroids) {
    if (!a.active) continue;
    const p = a.mesh.position;
    if (p.z < -7 || p.z > 7) continue;
    for (const s of shipPoints) {
      const rr = a.r * 0.85 + s.r;
      if (s.world.distanceToSquared(p) < rr * rr) return a;
    }
  }
  return null;
}

function collectOrbs() {
  for (const o of orbs) {
    if (!o.active) continue;
    const p = o.g.position;
    if (p.z < -4 || p.z > 4) continue;
    for (const s of shipPoints) {
      const rr = ORB.r + s.r + 0.3;
      if (s.world.distanceToSquared(p) < rr * rr) { collectOrb(o); break; }
    }
  }
}

// ---------- جزيئات حقيقية (نار / شرر / حطام / موجة صدمة) ----------
const QN = mobile ? 0.6 : 1;
let shake = 0;
function softTex(ring) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  if (ring) { r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.7, 'rgba(255,255,255,0)'); r.addColorStop(0.86, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)'); }
  else { r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); }
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const dotTex = softTex(false), ringTex = softTex(true);
const bursts = [], rings = [];
const flash = new THREE.PointLight(0xFFB070, 0, 40); scene.add(flash);
function spawnBurst(x, y, z, n, color, size, life, speed, o) {
  o = o || {};
  n = Math.max(4, Math.round(n * QN));
  const pos = new Float32Array(n * 3), vel = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    const u = Math.random() * 2 - 1, th = Math.random() * 6.2832, s = Math.sqrt(1 - u * u);
    const sp = speed * (0.2 + Math.random() * 0.8);
    vel[i * 3] = Math.cos(th) * s * sp; vel[i * 3 + 1] = u * sp; vel[i * 3 + 2] = Math.sin(th) * s * sp;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({
    color, size, map: dotTex, transparent: true, depthWrite: false, toneMapped: false,
    blending: o.solid ? THREE.NormalBlending : THREE.AdditiveBlending,
  }));
  pts.frustumCulled = false;
  if (!o.solid) glowOn(pts);
  scene.add(pts);
  bursts.push({ pts, vel, life, max: life, size, drag: o.drag === undefined ? 2 : o.drag });
}
function spawnRing(x, y, z, maxS, life) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color: 0xFFB070, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
  s.position.set(x, y, z); glowOn(s); scene.add(s);
  rings.push({ s, life, max: life, maxS });
}
function removeBurst(i) {
  const b = bursts[i];
  scene.remove(b.pts); b.pts.geometry.dispose(); b.pts.material.dispose();
  bursts.splice(i, 1);
}
function clearBursts() {
  while (bursts.length) removeBurst(bursts.length - 1);
  while (rings.length) { const r = rings.pop(); scene.remove(r.s); r.s.material.dispose(); }
  flash.intensity = 0;
}
function updateBursts(dt) {
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i];
    b.life -= dt;
    if (b.life <= 0) { removeBurst(i); continue; }
    const arr = b.pts.geometry.attributes.position.array, dk = Math.exp(-b.drag * dt), k = b.life / b.max;
    for (let j = 0; j < arr.length; j++) { arr[j] += b.vel[j] * dt; b.vel[j] *= dk; }
    b.pts.geometry.attributes.position.needsUpdate = true;
    b.pts.material.opacity = Math.pow(k, 1.3);
    b.pts.material.size = b.size * (0.55 + 0.45 * k);
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.life -= dt;
    if (r.life <= 0) { scene.remove(r.s); r.s.material.dispose(); rings.splice(i, 1); continue; }
    const k = 1 - r.life / r.max;
    r.s.scale.setScalar(r.maxS * (0.1 + 0.9 * (1 - Math.pow(1 - k, 3))));
    r.s.material.opacity = Math.pow(1 - k, 1.5);
  }
}
function boom(x, y, z, s, big) {
  spawnBurst(x, y, z, 70 * s, 0xFF7A1A, 1.3 * s, 1.0, 9 * s, { drag: 2.2 });      // كرة النار
  spawnBurst(x, y, z, 26, 0xFFE6C0, 1.7 * s, 0.45, 4 * s, { drag: 3 });            // قلب أبيض ساخن
  spawnBurst(x, y, z, 70 * s, 0xFFD9A0, 0.2, 1.2, 26 * s, { drag: 1.6 });          // شرر سريع
  spawnBurst(x, y, z, 28 * s, 0x8A7F70, 0.4, 1.8, 9 * s, { solid: true, drag: 0.6 }); // حطام
  spawnRing(x, y, z, 16 * s, 0.55);
  flash.position.set(x, y, z + 2); flash.intensity = big ? 9 : 4;
}
function explode() {
  boom(ship.x, ship.y, 0, 1.4, true);
  spawnBurst(ship.x, ship.y, 0, 36, 0xF5F0E8, 0.35, 1.8, 10, { solid: true, drag: 0.5 });
  shake = 1.5;
  audio.boom(1.2, 1);
}

// ---------- أثر نار ورا المحرك ----------
const TRN = 120, TLIFE = 0.4;
const trail = { pos: new Float32Array(TRN * 3), col: new Float32Array(TRN * 3), vel: new Float32Array(TRN * 3), age: new Float32Array(TRN).fill(9), head: 0, acc: 0 };
{
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(trail.pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(trail.col, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.3, map: dotTex, vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
  p.frustumCulled = false; glowOn(p); scene.add(p);
}
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
function updateTrail(dt, emit) {
  trail.acc += dt * 150 * (0.8 + 0.4 * speedMul) * (mobile ? 0.7 : 1);
  ship.root.updateMatrixWorld(true);
  while (trail.acc >= 1) {
    trail.acc -= 1;
    if (!emit) continue;
    const i = trail.head; trail.head = (i + 1) % TRN;
    _v.set((Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12, 1.6); ship.root.localToWorld(_v);
    trail.pos[i * 3] = _v.x; trail.pos[i * 3 + 1] = _v.y; trail.pos[i * 3 + 2] = _v.z;
    trail.vel[i * 3] = (Math.random() - 0.5) * 0.8; trail.vel[i * 3 + 1] = (Math.random() - 0.5) * 0.8;
    trail.vel[i * 3 + 2] = 5 + speedMul * 3 + Math.random() * 2;
    trail.age[i] = 0;
  }
  for (let i = 0; i < TRN; i++) {
    const a = trail.age[i] += dt;
    if (a >= TLIFE) { trail.col[i * 3] = trail.col[i * 3 + 1] = trail.col[i * 3 + 2] = 0; continue; }
    trail.pos[i * 3] += trail.vel[i * 3] * dt; trail.pos[i * 3 + 1] += trail.vel[i * 3 + 1] * dt; trail.pos[i * 3 + 2] += trail.vel[i * 3 + 2] * dt;
    const k = 1 - a / TLIFE;
    trail.col[i * 3] = 0.55 * k; trail.col[i * 3 + 1] = 0.33 * k * k; trail.col[i * 3 + 2] = 0.12 * k * k * k;
  }
  const at = trail.pos; // تحديث الـ buffers
  trailGeo().attributes.position.needsUpdate = true; trailGeo().attributes.color.needsUpdate = true;
}
function trailGeo() { return trailGeo.g || (trailGeo.g = scene.children.find(o => o.isPoints && o.geometry.attributes.color).geometry); }

// ---------- الإطلاق: رصاص + تصويب مساعد + ضرر على النيازك ----------
const SHOT_V = 190;
const bolts = [];
{
  // رمح بلازما أزرق جليدي بمقدمة مدببة وذيل طويل (مختلف عن كرات الطاقة البرتقالية)
  const coreGeo = new THREE.CylinderGeometry(0.045, 0.045, 1.1, 8); coreGeo.rotateX(Math.PI / 2);
  const noseGeo = new THREE.ConeGeometry(0.045, 0.35, 8); noseGeo.rotateX(Math.PI / 2);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xEAF9FF, toneMapped: false });
  const gm = new THREE.SpriteMaterial({ map: glowTexture(['190,235,255', '40,160,255']), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false });
  for (let i = 0; i < 48; i++) {
    const m = new THREE.Group();
    const nose = new THREE.Mesh(noseGeo, coreMat); nose.position.z = 0.72;
    const tail = makeFlame(0.11, 3.2, 0x2FA8FF); tail.rotation.y = Math.PI; tail.position.z = -0.5;
    const s = new THREE.Sprite(gm); s.scale.set(1.3, 1.3, 1);
    m.add(new THREE.Mesh(coreGeo, coreMat), nose, tail, s);
    m.traverse(glowOn);
    m.visible = false; scene.add(m);
    bolts.push({ m, active: false, v: new THREE.Vector3(), prev: new THREE.Vector3(), life: 0 });
  }
}
let fireCd = 0, fireSide = 1;
function fireBolt(offsetX, spread) {
  const b = bolts.find(q => !q.active);
  if (!b) return false;
  ship.root.updateMatrixWorld(true);
  _v.set(offsetX, -0.06, -0.95);
  ship.root.localToWorld(_v);
  let tgt = null, best = 1e9;
  for (const a of asteroids) {
    if (!a.active) continue;
    const p = a.mesh.position;
    if (p.z > -6 || p.z < -140) continue;
    const dx = p.x - _v.x, dy = p.y - _v.y, lim = a.r * 1.2 + 2.2;
    if (dx * dx + dy * dy < lim * lim && -p.z < best) { best = -p.z; tgt = a; }
  }
  if (tgt) {
    const p = tgt.mesh.position, km = flow * speedMul;
    const timeToTarget = Math.max(0.05, (_v.z - p.z) / (SHOT_V + tgt.vz * km));
    b.v.set(p.x + tgt.vx * km * timeToTarget - _v.x,
      p.y + tgt.vy * km * timeToTarget - _v.y,
      p.z + tgt.vz * km * timeToTarget - _v.z).normalize();
  } else b.v.set(0, 0, -1);
  if (spread) b.v.x += spread;
  b.v.normalize().multiplyScalar(SHOT_V);
  b.m.position.copy(_v); b.prev.copy(_v);
  b.m.lookAt(_w.copy(_v).add(b.v));
  b.life = 1.3; b.active = true; b.m.visible = true;
  spawnBurst(_v.x, _v.y, _v.z, 4, 0x9FE3FF, 0.26, 0.13, 4, { drag: 4 });
  return true;
}
function fire() {
  if (combat.isTripleShot()) {
    fireBolt(-1.05, -0.19);
    fireBolt(0, 0);
    fireBolt(1.05, 0.19);
  } else {
    fireBolt(0.75 * fireSide, 0);
    fireSide = -fireSide;
  }
  shake = Math.max(shake, 0.04);
  audio.shoot();
}
function destroyBolt(b) { b.active = false; b.m.visible = false; }
function destroyAsteroid(a) {
  const m = a.mesh.position;
  kills++; ui.kills.textContent = kills; pulse(ui.killsBox);
  boom(m.x, m.y, m.z, 0.5 + a.r * 0.3, false);
  const near = clamp(1 - (-m.z) / 80, 0, 1);
  shake = Math.max(shake, near * (0.25 + a.r * 0.12));
  audio.boom(0.35 + a.r * 0.2, near);
  a.active = false; a.mesh.visible = false; a.bar.g.visible = false;
}
function updateBolts(dt) {
  const km = dt * flow * speedMul;
  for (const b of bolts) {
    if (!b.active) continue;
    b.prev.copy(b.m.position);
    b.m.position.addScaledVector(b.v, dt);
    b.life -= dt;
    if (b.life <= 0 || b.m.position.z < -230) { destroyBolt(b); continue; }
    const bossHit = state === 'playing' ? bossFight.hitTest(b.prev, b.m.position, currentShipSpec.stats.weaponPower) : { hit: false, defeated: false };
    if (bossHit.hit) {
      destroyBolt(b);
      spawnBurst(bossHit.x, bossHit.y, bossHit.z, 10, bossHit.color, 0.34, 0.28, 8, { drag: 3 });
      if (bossHit.defeated) handleBossDefeated(bossHit);
      else updateBossHud();
      continue;
    }
    for (const a of asteroids) {
      if (!a.active) continue;
      const c = a.mesh.position;
      if (c.z > b.prev.z + 6 || c.z < b.m.position.z - 6) continue;
      // نفس الفكرة بس في إطار النيزك المتحرك عشان الرصاصة ما تعدّيش من جواه
      const sx = b.prev.x - c.x + a.vx * km, sy = b.prev.y - c.y + a.vy * km, sz = b.prev.z - c.z + a.vz * km;
      const dx = b.m.position.x - c.x - sx, dy = b.m.position.y - c.y - sy, dz = b.m.position.z - c.z - sz;
      const dd = dx * dx + dy * dy + dz * dz || 1e-6;
      const t = clamp(-(sx * dx + sy * dy + sz * dz) / dd, 0, 1);
      const qx = sx + dx * t, qy = sy + dy * t, qz = sz + dz * t, R = a.r * 0.95 + 0.25;
      if (qx * qx + qy * qy + qz * qz < R * R) {
        const p = b.m.position;
        destroyBolt(b);
        a.hp -= currentShipSpec.stats.weaponPower; placeBar(a);
        if (a.hp <= 0) destroyAsteroid(a);
        else { spawnBurst(p.x, p.y, p.z, 14, 0x9FE3FF, 0.35, 0.35, 8, { drag: 3 }); audio.hit(); }
        break;
      }
    }
  }
}
function resetFX() {
  for (const b of bolts) destroyBolt(b);
  trail.age.fill(9); trail.col.fill(0);
  for (const a of asteroids) a.bar.g.visible = false;
  shake = 0; fireCd = 0;
}

// ---------- الصوت: كله بالكود (WebAudio) ----------
const audio = (() => {
  let ctx, master, filt, eg, ng, o1, o2, nbuf;
  let muted = gameSettings.muted, volume = gameSettings.volume, last = 0, combo = 0, comboT = 0;
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = muted ? 0 : volume; master.connect(ctx.destination);
      nbuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = nbuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 300; filt.Q.value = 2;
      eg = ctx.createGain(); eg.gain.value = 0;
      o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 48;
      o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 24;
      const g2 = ctx.createGain(); g2.gain.value = 0.5;
      o1.connect(filt); o2.connect(g2); g2.connect(filt); filt.connect(eg); eg.connect(master);
      const ns = ctx.createBufferSource(); ns.buffer = nbuf; ns.loop = true;
      const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 900; nf.Q.value = 0.6;
      ng = ctx.createGain(); ng.gain.value = 0;
      ns.connect(nf); nf.connect(ng); ng.connect(master);
      o1.start(); o2.start(); ns.start();
    } catch (e) { ctx = null; }
  }
  function engine(sp, on, t) {                                   // صوت المحرك بيعلى مع السرعة
    if (!ctx || t - last < 0.06) return;
    last = t;
    const n = ctx.currentTime, k = clamp((sp - 1) / 1.2, 0, 1);
    o1.frequency.setTargetAtTime(48 + k * 80, n, 0.12);
    o2.frequency.setTargetAtTime(24 + k * 40, n, 0.12);
    filt.frequency.setTargetAtTime(220 + k * 1100, n, 0.12);
    eg.gain.setTargetAtTime(on ? 0.13 + k * 0.1 : 0, n, on ? 0.3 : 0.12);
    ng.gain.setTargetAtTime(on ? 0.02 + k * 0.09 : 0, n, 0.2);
  }
  function tone(f0, f1, dur, type, vol, delay) {
    if (!ctx) return;
    const t = ctx.currentTime + (delay || 0), o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(dur, vol, f0, f1) {
    if (!ctx) return;
    const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = nbuf; f.type = 'lowpass';
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  return {
    init, engine,
    collect() {                                                  // بينج بيعلى نغمة لو لمّيت كذا كرة ورا بعض
      const now = performance.now();
      combo = now - comboT < 1400 ? Math.min(combo + 1, 6) : 0; comboT = now;
      const m = Math.pow(1.0595, combo * 2);
      tone(660 * m, 1320 * m, 0.14, 'sine', 0.22); tone(990 * m, 1980 * m, 0.16, 'triangle', 0.12, 0.06);
    },
    shoot() { tone(1100, 160, 0.11, 'square', 0.05); },
    hit() { tone(260, 110, 0.08, 'triangle', 0.14); noise(0.1, 0.12, 3000, 500); },
    powerup() { tone(520, 1040, 0.16, 'sine', 0.16); tone(780, 1560, 0.2, 'triangle', 0.1, 0.08); },
    shield() { tone(420, 1200, 0.28, 'sine', 0.2); noise(0.12, 0.08, 2400, 900); },
    damage() { tone(190, 48, 0.32, 'sawtooth', 0.18); noise(0.18, 0.16, 1800, 180); },
    pulse() { tone(180, 980, 0.42, 'sine', 0.22); tone(720, 90, 0.35, 'triangle', 0.13, 0.03); },
    boom(sz, near) {
      const v = clamp(near, 0.15, 1) * Math.min(1, sz);
      noise(0.5 + sz * 0.5, 0.9 * v, 2400, 100); tone(150, 28, 0.5 + sz * 0.4, 'sine', 0.9 * v);
    },
    setMuted(m) { muted = Boolean(m); if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.05); },
    setVolume(v) { volume = clamp(v, 0, 1); if (master && ctx && !muted) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.05); },
    suspend(h) { if (ctx) { if (h) ctx.suspend(); else if (ctx.state === 'suspended') ctx.resume(); } },
  };
})();
let animationFrameId = 0;
function stopAnimationLoop() {
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
  animationFrameId = 0;
}
function scheduleFrame() {
  if (document.hidden || state === 'paused' || animationFrameId) return;
  animationFrameId = requestAnimationFrame(animate);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    audio.suspend(true);
    if (typeof state !== 'undefined' && state === 'playing') pauseGame('visibility');
    stopAnimationLoop();
  } else if (typeof state !== 'undefined' && state === 'paused') {
    // Returning to the tab never resumes a run unexpectedly; the player must press Resume.
    audio.suspend(true);
  } else {
    scheduleFrame();
  }
});

// ---------- حالة اللعبة والواجهة ----------
const $ = (id) => document.getElementById(id);
const ui = {
  menu: $('menu'), over: $('over'), paused: $('paused'), settingsScreen: $('settingsScreen'), hud: $('hud'), dist: $('dist'), energy: $('energy'), energyBox: $('energyBox'),
  start: $('start'), restart: $('restart'), resume: $('resume'), pause: $('pause'), pauseRestart: $('pauseRestart'), pauseSettings: $('pauseSettings'),
  backToMenu: $('backToMenu'), closeSettings: $('closeSettings'), settingsMenu: $('settingsMenu'), qualitySetting: $('qualitySetting'),
  volumeSetting: $('volumeSetting'), volumeValue: $('volumeValue'), sensitivitySetting: $('sensitivitySetting'), sensitivityValue: $('sensitivityValue'),
  finalScore: $('finalScore'), finalDist: $('finalDist'), finalEnergy: $('finalEnergy'), kills: $('kills'), killsBox: $('killsBox'), finalKills: $('finalKills'),
  fire: $('fire'), mute: $('mute'), best: $('best'), rec: $('rec'), menuBest: $('menuBest'), menuBestNum: $('menuBestNum'),
  modeClassic: $('modeClassic'), modeAdventure: $('modeAdventure'), modeDescription: $('modeDescription'), collisionRule: $('collisionRule'), overMenu: $('overMenu'),
  healthBox: $('healthBox'), healthValue: $('healthValue'), healthFill: $('healthFill'), effectsBox: $('effectsBox'), effectValue: $('effectValue'), powerupToast: $('powerupToast'),
  progressMenu: $('progressMenu'), progressScreen: $('progressScreen'), closeProgress: $('closeProgress'), coinBalance: $('coinBalance'),
  hangarMenu: $('hangarMenu'), hangarScreen: $('hangarScreen'), closeHangar: $('closeHangar'), shipCatalog: $('shipCatalog'), shipDetails: $('shipDetails'), shipAction: $('shipAction'), enginePalette: $('enginePalette'), hangarBalance: $('hangarBalance'), hangarMessage: $('hangarMessage'),
  missionDate: $('missionDate'), dailyMissions: $('dailyMissions'), achievementList: $('achievementList'), progressStats: $('progressStats'), runRewards: $('runRewards'),
  pilotLevel: $('pilotLevel'), pilotXp: $('pilotXp'), pilotXpFill: $('pilotXpFill'), pilotXpLabel: $('pilotXpLabel'),
  leaderClassic: $('leaderClassic'), leaderAdventure: $('leaderAdventure'), leaderboardList: $('leaderboardList'),
  shipStatsList: $('shipStatsList'), worldStatsList: $('worldStatsList'), bossStatsList: $('bossStatsList'), runHistoryList: $('runHistoryList'),
  worldIndicator: $('worldIndicator'), worldTitle: $('worldTitle'), worldEnglish: $('worldEnglish'), worldTransition: $('worldTransition'),
  worldTransitionTitle: $('worldTransitionTitle'), worldTransitionSubtitle: $('worldTransitionSubtitle'), bossHud: $('bossHud'), bossName: $('bossName'), bossStage: $('bossStage'), bossHealthFill: $('bossHealthFill'),
};
const BEST_KEY = 'stardrift-best-score'; // Legacy key is retained for migration compatibility.
const ORB_SCORE = 50;                       // كل كرة طاقة = 50 نقطة
const stateMachine = window.STARDRIFT.StateMachine.create('menu');
let state = stateMachine.current;           // menu | playing | paused | over
const combat = window.STARDRIFT.Combat.create();
let gameMode = gameSettings.gameMode === 'adventure' ? 'adventure' : 'classic';
function setState(nextState) {
  if (!stateMachine.transition(nextState)) {
    console.warn('[STARDRIFT] رفض انتقال حالة غير مسموح:', state, '->', nextState);
    return false;
  }
  state = stateMachine.current;
  return true;
}
let kills = 0, distance = 0, energy = 0, shownDist = -1, overAt = 0, orbTimer = 1;
let runCommitted = false;
let best = Math.max(0, Number(profile.stats.bestScore) || 0);
let settingsReturnState = 'menu';
function saveProfile() {
  profile.settings = window.STARDRIFT.Settings.normalize(gameSettings);
  profile.stats.bestScore = Math.floor(Math.max(0, best));
  window.STARDRIFT.Storage.save(profile);
}
function applyQualityMode() {
  if (gameSettings.quality === 'low') qual = 0;
  else if (gameSettings.quality === 'high') qual = 2;
  else if (gameSettings.quality === 'auto') qual = getAutoQualityTier();
  else qual = 1;
  applyQuality();
}

function updateModePicker() {
  const adventure = gameMode === 'adventure';
  ui.modeClassic.classList.toggle('selected', !adventure);
  ui.modeAdventure.classList.toggle('selected', adventure);
  ui.modeClassic.setAttribute('aria-pressed', String(!adventure));
  ui.modeAdventure.setAttribute('aria-pressed', String(adventure));
  ui.modeDescription.textContent = adventure
    ? 'ثلاث نقاط سلامة، درع وتعزيزات — ويمكنك الصمود أمام الزعماء.'
    : 'النمط الأصلي: أي اصطدام ينهي الرحلة فورًا، بما في ذلك مقذوفات الزعماء.';
  ui.collisionRule.textContent = adventure
    ? 'في Adventure: لديك 3 نقاط سلامة، ويمكنك جمع الدروع والإصلاحات والتعزيزات ومواجهة الزعماء.'
    : 'أي اصطدام بنيزك أو مقذوف زعيم ينهي الرحلة — قواعد Classic.';
}

function selectGameMode(mode) {
  if (state !== 'menu') return;
  gameMode = mode === 'adventure' ? 'adventure' : 'classic';
  gameSettings.gameMode = gameMode;
  combat.reset(gameMode, currentShipSpec.stats.hullBonus);
  saveProfile();
  updateModePicker();
}

function updateCombatHud() {
  const adventure = gameMode === 'adventure';
  ui.healthBox.hidden = !adventure;
  ui.effectsBox.hidden = !adventure;
  if (!adventure) return;
  ui.healthValue.textContent = String(combat.hull);
  const healthMax = ui.healthBox.querySelector('small');
  if (healthMax) healthMax.textContent = '/ ' + combat.maxHull;
  ui.healthFill.style.width = (combat.hull / combat.maxHull * 100) + '%';
  ui.healthFill.style.background = combat.hull >= 3 ? '#65D6A5' : combat.hull === 2 ? '#FFD36A' : '#FF765F';
  const effects = combat.effects().map(effect => effect.label + ' ' + effect.seconds + 'ث');
  ui.effectValue.textContent = effects.length ? effects.join(' · ') : 'لا يوجد';
}

function handleAdventureCollision(asteroid, t) {
  if (!asteroid || !asteroid.active) return;
  const p = asteroid.mesh.position;
  asteroid.active = false;
  asteroid.mesh.visible = false;
  asteroid.bar.g.visible = false;
  spawnBurst(p.x, p.y, p.z, 30, 0xFF9C78, 0.55, 0.55, 8, { drag: 2.5 });
  const outcome = combat.takeHit();
  if (outcome === 'shielded') {
    spawnRing(ship.x, ship.y, -1, 9, 0.38);
    audio.shield();
    showPowerupToast('الدرع امتص الاصطدام');
  } else if (outcome === 'damaged') {
    shake = Math.max(shake, 0.32);
    audio.damage();
    showPowerupToast('تضرر هيكل السفينة — متبقٍ ' + combat.hull);
  } else if (outcome === 'fatal') {
    audio.damage();
    updateCombatHud();
    endGame(t);
  }
  updateCombatHud();
}
function updateWorldHud() {
  const world = worldManager.getCurrent();
  ui.worldTitle.textContent = world.title;
  ui.worldEnglish.textContent = world.english;
}
function showWorldTransition(world) {
  ui.worldTransitionTitle.textContent = world.title;
  ui.worldTransitionSubtitle.textContent = 'HYPERSPACE TRANSIT · ' + world.english;
  ui.worldTransition.classList.remove('show');
  void ui.worldTransition.offsetWidth;
  ui.worldTransition.classList.add('show');
  ui.worldTransition.setAttribute('aria-hidden', 'false');
  worldTransitionTimer = 2.9;
  spawnRing(ship.x, ship.y, -28, 24, 0.8);
  audio.pulse();
}
function updateBossHud() {
  const status = bossFight.getStatus();
  if (!status.active) {
    ui.bossHud.classList.remove('show');
    ui.bossHud.setAttribute('aria-hidden', 'true');
    return;
  }
  ui.bossHud.classList.add('show');
  ui.bossHud.setAttribute('aria-hidden', 'false');
  ui.bossName.textContent = status.name;
  ui.bossStage.textContent = 'BOSS ' + String(status.stageIndex + 1).padStart(2, '0') + ' / 05';
  ui.bossHealthFill.style.width = Math.max(0, status.ratio * 100) + '%';
  ui.bossHealthFill.style.background = '#' + Number(status.color).toString(16).padStart(6, '0');
}
function startScheduledBoss() {
  if (bossFight.isActive() || bossSequenceIndex >= worldManager.getWorldCount()) return;
  const world = worldManager.getWorld(bossSequenceIndex);
  if (distance < world.bossDistance || distance < lastBossDefeatDistance + 700) return;
  if (bossFight.start(world, bossSequenceIndex)) {
    bossesAttemptedByWorld[bossSequenceIndex] = (bossesAttemptedByWorld[bossSequenceIndex] || 0) + 1;
    bossSequenceIndex++;
    ui.bossHud.classList.add('show');
    updateBossHud();
    showPowerupToast('تحذير: ' + world.bossName);
    spawnRing(0, 1, -100, 18, 1.1);
    audio.damage();
  }
}
function handleBossDefeated(result) {
  bossesDefeated++;
  const defeatedWorldIndex = Math.max(0, Math.min(4, Math.floor(Number(result.stageIndex) || 0)));
  bossesDefeatedByWorld[defeatedWorldIndex] = (bossesDefeatedByWorld[defeatedWorldIndex] || 0) + 1;
  bossBonusScore += 750 + result.stageIndex * 250;
  lastBossDefeatDistance = distance;
  ui.bossHud.classList.remove('show');
  spawnBurst(result.x, result.y, result.z, 90, result.color, 1.1, 1.25, 18, { drag: 1.8 });
  spawnRing(result.x, result.y, result.z, 22, 1.05);
  shake = Math.max(shake, 0.48);
  audio.boom(1.4, 1);
  showPowerupToast('تم إسقاط الزعيم! +' + fmt(750 + result.stageIndex * 250) + ' نقطة');
}
function handleBossProjectileHit(t) {
  spawnBurst(ship.x, ship.y, -0.5, 18, 0xFF8068, 0.4, 0.4, 7, { drag: 3 });
  if (gameMode === 'classic') {
    audio.damage();
    endGame(t);
    return;
  }
  const outcome = combat.takeHit();
  if (outcome === 'ignored') return;
  if (outcome === 'shielded') {
    spawnRing(ship.x, ship.y, -1, 8, 0.34);
    audio.shield();
    showPowerupToast('الدرع امتص مقذوف الزعيم');
  } else if (outcome === 'damaged') {
    shake = Math.max(shake, 0.3);
    audio.damage();
    showPowerupToast('أصابك مقذوف الزعيم — متبقٍ ' + combat.hull);
  } else if (outcome === 'fatal') {
    audio.damage();
    endGame(t);
  }
  updateCombatHud();
}

function disposeShipModel(model) {
  if (!model || !model.root) return;
  const geometries = new Set(), materials = new Set(), textures = new Set();
  model.root.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    const values = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    values.forEach(material => {
      materials.add(material);
      Object.keys(material).forEach(key => {
        const value = material[key];
        if (value && value.isTexture) textures.add(value);
      });
    });
  });
  geometries.forEach(value => value.dispose());
  materials.forEach(value => value.dispose());
  textures.forEach(value => value.dispose());
}

function rebuildShipModel(spec, engineColor) {
  const previous = ship;
  if (previous && previous.root) {
    scene.remove(previous.root);
    disposeShipModel(previous);
  }
  ship = createShip(spec, engineColor || shipyard.getSelectedEngineColor());
  scene.add(ship.root);
  if (hangarOpen) ship.root.scale.setScalar(1.5);
  Object.assign(ship, { x: 0, y: 0, roll: 0, pitch: 0, yaw: 0 });
  return ship;
}

function installSelectedShip() {
  currentShipSpec = shipyard.getSelectedShip();
  rebuildShipModel(currentShipSpec, shipyard.getSelectedEngineColor());
  return currentShipSpec;
}

function previewHangarShip(id) {
  const preview = shipyard.getShip(id);
  rebuildShipModel(preview, shipyard.getSelectedEngineColor());
}

let hangarPreviewId = currentShipSpec.id;
function showHangarMessage(message, isError) {
  ui.hangarMessage.textContent = message || '';
  ui.hangarMessage.classList.toggle('error', Boolean(isError));
}

function renderHangar() {
  const data = shipyard.getCatalog();
  ui.hangarBalance.textContent = fmt(data.currency) + ' ✦';
  ui.shipCatalog.innerHTML = '';
  for (const item of data.ships) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'ship-card' + (item.id === hangarPreviewId ? ' previewed' : '') + (item.selected ? ' selected' : '');
    card.setAttribute('aria-pressed', String(item.id === hangarPreviewId));
    const title = document.createElement('strong'); title.textContent = item.name;
    const english = document.createElement('small'); english.textContent = item.english;
    const stateLabel = document.createElement('span');
    stateLabel.className = 'ship-card-state';
    stateLabel.textContent = item.selected ? 'مختارة' : item.unlocked ? 'مفتوحة' : item.price + ' ✦';
    card.append(title, english, stateLabel);
    card.addEventListener('click', () => { hangarPreviewId = item.id; previewHangarShip(item.id); showHangarMessage(''); renderHangar(); });
    ui.shipCatalog.append(card);
  }

  const selected = data.ships.find(item => item.id === hangarPreviewId) || data.ships[0];
  ui.shipDetails.innerHTML = '';
  const heading = document.createElement('div'); heading.className = 'ship-detail-heading';
  const name = document.createElement('strong'); name.textContent = selected.name;
  const code = document.createElement('span'); code.textContent = selected.english;
  heading.append(name, code); ui.shipDetails.append(heading);
  const description = document.createElement('p'); description.textContent = selected.description; ui.shipDetails.append(description);
  const stats = [
    ['المناورة', selected.stats.handling], ['سرعة الإطلاق', selected.stats.fireRate],
    ['قوة السلاح', selected.stats.weaponPower], ['سلامة إضافية', selected.stats.hullBonus]
  ];
  const list = document.createElement('div'); list.className = 'ship-stat-list';
  for (const [label, value] of stats) {
    const row = document.createElement('div'); row.className = 'ship-stat-row';
    const text = document.createElement('span'); text.textContent = label;
    const number = document.createElement('b'); number.textContent = label === 'سلامة إضافية' ? '+' + value : Math.round(value * 100) + '%';
    row.append(text, number); list.append(row);
  }
  ui.shipDetails.append(list);
  const action = ui.shipAction;
  action.disabled = false;
  if (selected.selected) { action.textContent = 'هذه سفينتك الحالية'; action.disabled = true; }
  else if (selected.unlocked) action.textContent = 'اختيار هذه السفينة';
  else action.textContent = 'شراء مقابل ' + fmt(selected.price) + ' ✦';

  ui.enginePalette.innerHTML = '';
  for (const color of data.engineColors) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'engine-swatch' + (color.selected ? ' selected' : '') + (color.unlocked ? '' : ' locked');
    button.style.setProperty('--swatch', color.hex);
    button.setAttribute('aria-label', color.label + (color.unlocked ? '' : ' — ' + color.price + ' عملة'));
    button.title = color.label + (color.unlocked ? '' : ' · ' + color.price + ' ✦');
    button.textContent = color.selected ? '✓' : color.unlocked ? '' : '🔒';
    button.addEventListener('click', () => {
      const result = color.unlocked ? shipyard.selectEngineColor(color.hex) : shipyard.unlockEngineColor(color.hex);
      if (result.ok) {
        previewHangarShip(hangarPreviewId);
        showHangarMessage(color.unlocked ? 'تم تغيير لون المحرك.' : 'تم فتح لون المحرك واختياره.');
      } else showHangarMessage(result.reason === 'insufficient-funds' ? 'عملاتك لا تكفي لهذا اللون.' : 'تعذر تغيير اللون.', true);
      renderHangar();
    });
    ui.enginePalette.append(button);
  }
}

function performHangarAction() {
  const data = shipyard.getCatalog();
  const selected = data.ships.find(item => item.id === hangarPreviewId);
  if (!selected) return;
  if (selected.unlocked) {
    const result = shipyard.select(selected.id);
    if (result.ok) {
      installSelectedShip();
      showHangarMessage('تم اختيار ' + selected.name + ' بنجاح.');
    }
  } else {
    const result = shipyard.purchase(selected.id);
    if (result.ok) {
      const chosen = shipyard.select(selected.id);
      if (chosen.ok) installSelectedShip();
      showHangarMessage('تم شراء ' + selected.name + ' وإضافتها إلى أسطولك.');
    } else showHangarMessage(result.reason === 'insufficient-funds' ? 'رصيدك غير كافٍ لشراء هذه السفينة.' : 'تعذر إتمام الشراء.', true);
  }
  renderHangar();
}

function showHangar() {
  if (state !== 'menu' || hangarOpen) return;
  hangarOpen = true;
  hangarPreviewId = currentShipSpec.id;
  previewHangarShip(hangarPreviewId);
  ship.root.visible = true;
  ship.root.scale.setScalar(1.5);
  ui.menu.classList.remove('show');
  ui.hangarScreen.classList.add('show');
  ui.hangarScreen.setAttribute('aria-hidden', 'false');
  renderHangar();
  ui.closeHangar.focus();
}

function hideHangar() {
  if (!hangarOpen) return;
  hangarOpen = false;
  installSelectedShip();
  ship.root.scale.setScalar(1);
  ship.root.rotation.set(0, 0, 0);
  ui.hangarScreen.classList.remove('show');
  ui.hangarScreen.setAttribute('aria-hidden', 'true');
  ui.menu.classList.add('show');
  ui.hangarMenu.focus();
}

function showSettings() {
  settingsReturnState = state;
  ui.qualitySetting.value = gameSettings.quality;
  ui.volumeSetting.value = String(Math.round(gameSettings.volume * 100));
  ui.volumeValue.textContent = Math.round(gameSettings.volume * 100) + '%';
  ui.sensitivitySetting.value = String(Math.round(gameSettings.sensitivity * 100));
  ui.sensitivityValue.textContent = Math.round(gameSettings.sensitivity * 100) + '%';
  ui.settingsScreen.classList.add('show');
  ui.settingsScreen.setAttribute('aria-hidden', 'false');
  ui.qualitySetting.focus();
}
function hideSettings() {
  ui.settingsScreen.classList.remove('show');
  ui.settingsScreen.setAttribute('aria-hidden', 'true');
  if (settingsReturnState === 'paused') ui.resume.focus();
  else if (settingsReturnState === 'menu') ui.start.focus();
}

const fmt = (n) => Math.floor(n).toLocaleString('en-US');
function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours > 0
    ? String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0') + ':' + String(secs).padStart(2, '0')
    : String(minutes).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
}
ui.qualitySetting.value = gameSettings.quality;
ui.volumeSetting.value = String(Math.round(gameSettings.volume * 100));
ui.volumeValue.textContent = Math.round(gameSettings.volume * 100) + '%';
ui.sensitivitySetting.value = String(Math.round(gameSettings.sensitivity * 100));
ui.sensitivityValue.textContent = Math.round(gameSettings.sensitivity * 100) + '%';
updateModePicker();
updateCombatHud();
const KILL_SCORE = 25;
const score = () => Math.floor(distance) + energy * ORB_SCORE + kills * KILL_SCORE + bossBonusScore;
const activeCount = () => Math.min(AST.count, Math.round((10 + Math.min(24, Math.floor(playTime / 6))) * worldManager.getCurrent().hazard)); // كثافة مختلفة لكل عالم
function pulse(elm) { elm.classList.remove('pulse'); void elm.offsetWidth; elm.classList.add('pulse'); }

function createProgressCard(className, title, description, meta, status) {
  const card = document.createElement('article');
  card.className = className;
  const top = document.createElement('div');
  top.className = className === 'achievement-card unlocked' || className === 'achievement-card locked' ? 'achievement-top' : 'mission-top';
  const heading = document.createElement('strong');
  heading.textContent = title;
  const marker = document.createElement('span');
  marker.className = className.startsWith('mission') ? 'mission-reward' : 'achievement-status';
  marker.textContent = meta;
  top.append(heading, marker);
  const copy = document.createElement('p');
  copy.textContent = description;
  card.append(top, copy);
  if (status) card.append(status);
  return card;
}

function renderProgressScreen() {
  const data = progression.getSnapshot();
  const analytics = data.analytics;
  ui.coinBalance.textContent = fmt(data.currency);
  ui.missionDate.textContent = '— ' + new Date(data.date + 'T00:00:00').toLocaleDateString('ar');

  // Pilot level and cumulative experience.
  ui.pilotLevel.textContent = String(analytics.level.level);
  ui.pilotXp.textContent = fmt(analytics.level.totalXp) + ' XP';
  ui.pilotXpFill.style.width = analytics.level.percent.toFixed(1) + '%';
  ui.pilotXpLabel.textContent = fmt(analytics.level.xpIntoLevel) + ' / ' + fmt(analytics.level.xpForNextLevel) + ' XP للمستوى التالي';

  ui.dailyMissions.innerHTML = '';
  for (const mission of data.dailyMissions) {
    const card = createProgressCard(
      'mission-card' + (mission.completed ? ' completed' : ''),
      mission.title,
      mission.description,
      mission.completed ? 'مكتملة ✓' : '✦ +' + mission.reward,
      null
    );
    const track = document.createElement('div');
    track.className = 'mission-progress';
    const fill = document.createElement('i');
    fill.style.width = Math.min(100, mission.target > 0 ? mission.progress / mission.target * 100 : 0) + '%';
    track.append(fill);
    const count = document.createElement('div');
    count.className = 'mission-count';
    const suffix = mission.metric === 'distance' ? ' m' : '';
    count.textContent = Math.floor(mission.rawProgress).toLocaleString('en-US') + ' / ' + mission.target.toLocaleString('en-US') + suffix;
    card.append(track, count);
    ui.dailyMissions.append(card);
  }

  ui.achievementList.innerHTML = '';
  for (const achievement of data.achievements) {
    const unlocked = achievement.unlocked;
    const card = createProgressCard(
      'achievement-card ' + (unlocked ? 'unlocked' : 'locked'),
      achievement.title,
      achievement.description,
      unlocked ? 'مفتوح ✓' : '✦ ' + achievement.reward,
      null
    );
    ui.achievementList.append(card);
  }

  const stats = [
    ['الرحلات المكتملة', data.stats.totalRuns],
    ['أفضل مسافة', fmt(data.stats.longestRun) + ' م'],
    ['النيازك المدمرة', fmt(data.stats.totalKills)],
    ['الزعماء المهزومون', fmt(data.stats.totalBossesDefeated || 0)],
    ['أعلى عالم وصلت إليه', fmt(data.stats.highestWorld || 1) + ' / 5'],
    ['كرات الطاقة', fmt(data.stats.totalEnergy)],
    ['المسافة الإجمالية', fmt(data.stats.totalDistance) + ' م'],
    ['وقت اللعب', formatDuration(data.stats.totalPlayTime)],
    ['أفضل نتيجة', fmt(data.stats.bestScore)]
  ];
  ui.progressStats.innerHTML = '';
  for (const item of stats) {
    const cell = document.createElement('div');
    cell.className = 'progress-stat';
    const value = document.createElement('b');
    value.textContent = String(item[1]);
    const label = document.createElement('span');
    label.textContent = item[0];
    cell.append(value, label);
    ui.progressStats.append(cell);
  }

  renderModeLeaderboard(analytics);
  renderShipStatistics(analytics.shipStats);
  renderWorldStatistics(analytics.worldStats);
  renderBossStatistics(analytics.worldStats);
  renderRunHistory(analytics.recentRuns);
}

let leaderboardMode = gameMode;
function renderModeLeaderboard(analytics) {
  ui.leaderClassic.classList.toggle('selected', leaderboardMode === 'classic');
  ui.leaderAdventure.classList.toggle('selected', leaderboardMode === 'adventure');
  ui.leaderClassic.setAttribute('aria-pressed', String(leaderboardMode === 'classic'));
  ui.leaderAdventure.setAttribute('aria-pressed', String(leaderboardMode === 'adventure'));
  const records = analytics.leaderboards[leaderboardMode] || [];
  ui.leaderboardList.innerHTML = '';
  if (!records.length) {
    const empty = document.createElement('p');
    empty.className = 'analytics-empty';
    empty.textContent = 'لا توجد نتائج مسجلة لهذا النمط حتى الآن.';
    ui.leaderboardList.append(empty);
    return;
  }
  records.slice(0, 10).forEach((record, index) => {
    const row = document.createElement('article');
    row.className = 'analytics-row leaderboard-row';
    const rank = document.createElement('b');
    rank.className = 'analytics-rank';
    rank.textContent = '#' + (index + 1);
    const detail = document.createElement('div');
    detail.className = 'analytics-detail';
    const title = document.createElement('strong');
    title.textContent = record.shipName;
    const sub = document.createElement('small');
    sub.textContent = record.date + ' · ' + fmt(record.distance) + ' م · ' + fmt(record.kills) + ' نيزك';
    detail.append(title, sub);
    const value = document.createElement('b');
    value.className = 'analytics-value';
    value.textContent = fmt(record.score);
    row.append(rank, detail, value);
    ui.leaderboardList.append(row);
  });
}

function renderShipStatistics(items) {
  ui.shipStatsList.innerHTML = '';
  for (const ship of items) {
    const row = document.createElement('article');
    row.className = 'analytics-row';
    const detail = document.createElement('div');
    detail.className = 'analytics-detail';
    const title = document.createElement('strong');
    title.textContent = ship.name + ' · ' + ship.english;
    const sub = document.createElement('small');
    sub.textContent = fmt(ship.runs) + ' رحلة · ' + fmt(ship.totalDistance) + ' م · ' + fmt(ship.totalKills) + ' نيزك · ' + formatDuration(ship.totalPlayTime);
    detail.append(title, sub);
    const value = document.createElement('b');
    value.className = 'analytics-value';
    value.textContent = fmt(ship.bestScore);
    row.append(detail, value);
    ui.shipStatsList.append(row);
  }
}

function renderWorldStatistics(items) {
  ui.worldStatsList.innerHTML = '';
  for (const world of items) {
    const row = document.createElement('article');
    row.className = 'analytics-row';
    const detail = document.createElement('div');
    detail.className = 'analytics-detail';
    const title = document.createElement('strong');
    title.textContent = world.name;
    const sub = document.createElement('small');
    sub.textContent = fmt(world.reachedRuns) + ' وصول · ' + fmt(world.totalTravelDistance) + ' م مقطوعة · ' + fmt(world.bossesDefeated) + ' زعيم مهزوم';
    detail.append(title, sub);
    const value = document.createElement('b');
    value.className = 'analytics-value';
    value.textContent = fmt(world.bossesAttempted) + ' مواجهة';
    row.append(detail, value);
    ui.worldStatsList.append(row);
  }
}

function renderBossStatistics(items) {
  ui.bossStatsList.innerHTML = '';
  for (const world of items) {
    const row = document.createElement('article');
    row.className = 'analytics-row';
    const detail = document.createElement('div');
    detail.className = 'analytics-detail';
    const title = document.createElement('strong');
    title.textContent = world.boss;
    const sub = document.createElement('small');
    sub.textContent = world.name;
    detail.append(title, sub);
    const value = document.createElement('b');
    value.className = 'analytics-value';
    value.textContent = fmt(world.victories) + ' / ' + fmt(world.attempts);
    row.append(detail, value);
    ui.bossStatsList.append(row);
  }
}

function renderRunHistory(records) {
  ui.runHistoryList.innerHTML = '';
  if (!records.length) {
    const empty = document.createElement('p');
    empty.className = 'analytics-empty';
    empty.textContent = 'سيظهر سجل رحلاتك هنا بعد إكمال أول رحلة.';
    ui.runHistoryList.append(empty);
    return;
  }
  for (const record of records) {
    const row = document.createElement('article');
    row.className = 'analytics-row';
    const detail = document.createElement('div');
    detail.className = 'analytics-detail';
    const title = document.createElement('strong');
    title.textContent = record.mode.toUpperCase() + ' · ' + record.shipName;
    const sub = document.createElement('small');
    sub.textContent = record.date + ' · ' + fmt(record.distance) + ' م · ' + fmt(record.kills) + ' نيزك · ' + record.bossesDefeated + ' زعيم · ' + formatDuration(record.playTime);
    detail.append(title, sub);
    const value = document.createElement('b');
    value.className = 'analytics-value';
    value.textContent = fmt(record.score);
    row.append(detail, value);
    ui.runHistoryList.append(row);
  }
}
function showProgress() {
  leaderboardMode = gameMode;
  renderProgressScreen();
  ui.progressScreen.classList.add('show');
  ui.progressScreen.setAttribute('aria-hidden', 'false');
  ui.closeProgress.focus();
}

function hideProgress() {
  ui.progressScreen.classList.remove('show');
  ui.progressScreen.setAttribute('aria-hidden', 'true');
  ui.progressMenu.focus();
}

function renderRunRewards(result) {
  if (!result) { ui.runRewards.hidden = true; ui.runRewards.textContent = ''; return; }
  const messages = [];
  for (const mission of result.missions) messages.push('اكتملت مهمة «' + mission.title + '» +' + mission.reward + ' ✦');
  for (const achievement of result.achievements) messages.push('إنجاز جديد: «' + achievement.title + '» +' + achievement.reward + ' ✦');
  if (result.bossReward > 0) messages.push('مكافآت الزعماء: +' + result.bossReward + ' ✦');
  if (result.xpEarned > 0) messages.push('خبرة الطيار: +' + result.xpEarned + ' XP');
  if (result.levelUps > 0) messages.push('ارتقيت إلى المستوى ' + result.levelAfter + ' 🎖');
  if (result.currencyEarned > 0) messages.push('إجمالي المكافآت: ' + result.currencyEarned + ' ✦');
  ui.runRewards.hidden = messages.length === 0;
  ui.runRewards.textContent = messages.join(' • ');
}

function commitRunProgress() {
  if (runCommitted) return null;
  runCommitted = true;
  const result = progression.finishRun({
    distance, energy, kills, playTime, score: score(), mode: gameMode,
    shipId: currentShipSpec.id, shipName: currentShipSpec.name,
    bossesDefeated, worldsVisited: worldsReached,
    bossesAttemptedByWorld: bossesAttemptedByWorld.slice(),
    bossesDefeatedByWorld: bossesDefeatedByWorld.slice()
  });
  renderRunRewards(result);
  return result;
}

function collectOrb(o) {
  o.active = false;
  o.g.visible = false;
  energy++;
  ui.energy.textContent = energy;
  pulse(ui.energyBox);
  spawnBurst(o.g.position.x, o.g.position.y, o.g.position.z, 26, 0xFFB070, 0.3, 0.6, 5);
  audio.collect(); shake = Math.max(shake, 0.06);
}

function resetWorld() {
  Object.assign(ship, { x: 0, y: 0, roll: 0, pitch: 0, yaw: 0 });
  ship.root.visible = true;
  clearBursts();
  resetFX();
  worldManager.reset();
  bossFight.reset();
  bossSequenceIndex = 0; bossesDefeated = 0; bossBonusScore = 0; worldsReached = 1; lastBossDefeatDistance = -Infinity;
  bossesAttemptedByWorld.fill(0); bossesDefeatedByWorld.fill(0);
  worldTransitionTimer = 0;
  ui.worldTransition.classList.remove('show');
  ui.worldTransition.setAttribute('aria-hidden', 'true');
  ui.bossHud.classList.remove('show');
  ui.bossHud.setAttribute('aria-hidden', 'true');
  updateWorldHud();
  for (const a of asteroids) { a.active = false; a.mesh.visible = false; }
  for (const o of orbs) { o.active = false; o.g.visible = false; }
  for (const item of powerups) { item.active = false; item.group.visible = false; }
  combat.reset(gameMode, currentShipSpec.stats.hullBonus);
  powerupTimer = 15;
  toastTimer = 0;
  hidePowerupToast();
  distance = 0; energy = 0; playTime = 0; speedMul = 1; shipRate = 3.2; shownDist = -1; orbTimer = 1;
  runCommitted = false;
  renderRunRewards(null);
  ui.dist.textContent = '0';
  ui.energy.textContent = '0';
  kills = 0; ui.kills.textContent = '0';
  updateCombatHud();
}

function showMenu() {
  if (hangarOpen) { hangarOpen = false; ui.hangarScreen.classList.remove('show'); ui.hangarScreen.setAttribute('aria-hidden', 'true'); }
  if (state === 'paused' || state === 'playing') commitRunProgress();
  setState('menu');
  updateModePicker();
  clearInputState();
  ui.paused.classList.remove('show');
  ui.paused.setAttribute('aria-hidden', 'true');
  ui.settingsScreen.classList.remove('show');
  ui.settingsScreen.setAttribute('aria-hidden', 'true');
  ui.progressScreen.classList.remove('show');
  ui.progressScreen.setAttribute('aria-hidden', 'true');
  ui.over.classList.remove('show');
  ui.hud.classList.remove('on');
  ui.pause.classList.remove('on');
  ui.fire.classList.remove('on');
  resetWorld();
  ui.menuBest.hidden = best <= 0;
  ui.menuBestNum.textContent = fmt(best);
  ui.menu.classList.add('show');
  scheduleFrame();
}

function startGame() {
  if (state === 'playing') return;
  clearInputState();
  audio.init();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  resetWorld();
  if (!setState('playing')) return;
  ui.paused.classList.remove('show');
  ui.paused.setAttribute('aria-hidden', 'true');
  ui.settingsScreen.classList.remove('show');
  ui.settingsScreen.setAttribute('aria-hidden', 'true');
  ui.pause.classList.add('on');
  flow = 0.3;
  ui.menu.classList.remove('show');
  ui.over.classList.remove('show');
  ui.hud.classList.add('on');
  ui.fire.classList.add('on');
  for (let i = 0; i < activeCount(); i++) spawnAsteroid(asteroids[i], true);
  spawnOrb(true); spawnOrb(true);
  updateCombatHud();
  showHint();
  scheduleFrame();
}

function endGame(t) {
  if (state !== 'playing' || !setState('over')) return;
  ui.pause.classList.remove('on');
  ui.paused.classList.remove('show');
  ui.paused.setAttribute('aria-hidden', 'true');
  ui.bossHud.classList.remove('show');
  ui.bossHud.setAttribute('aria-hidden', 'true');
  bossFight.reset();
  ui.worldTransition.classList.remove('show');
  ui.worldTransition.setAttribute('aria-hidden', 'true');
  ui.settingsScreen.classList.remove('show');
  ui.settingsScreen.setAttribute('aria-hidden', 'true');
  overAt = t;
  ship.root.visible = false;
  explode();
  const sc = score(), prev = best;
  if (sc > best) {
    best = sc;
    saveProfile();
    try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) {}
  }
  commitRunProgress();
  ui.finalScore.textContent = fmt(sc);
  ui.finalDist.textContent = fmt(distance);
  ui.finalEnergy.textContent = String(energy);
  ui.finalKills.textContent = String(kills);
  ui.best.textContent = fmt(best);
  ui.rec.hidden = !(prev > 0 && sc > prev);
  ui.hud.classList.remove('on');
  ui.fire.classList.remove('on');
  ui.over.classList.add('show');
}

function clearInputState() {
  for (const key in input.keys) input.keys[key] = 0;
  input.fireKey = input.fireBtn = input.fireMouse = 0;
  input.kx = input.ky = 0;
  input.px = input.py = 0;
  ui.fire.classList.remove('down');
}

function pauseGame(reason) {
  if (state !== 'playing' || !setState('paused')) return;
  clearInputState();
  ui.paused.classList.add('show');
  ui.paused.setAttribute('aria-hidden', 'false');
  ui.pause.classList.remove('on');
  ui.fire.classList.remove('on');
  audio.suspend(true);
  if (reason !== 'visibility' && reason !== 'webgl') ui.resume.focus();
  stopAnimationLoop();
}

function resumeGame() {
  if (state !== 'paused' || !setState('playing')) return;
  ui.paused.classList.remove('show');
  ui.paused.setAttribute('aria-hidden', 'true');
  ui.pause.classList.add('on');
  ui.fire.classList.add('on');
  audio.init();
  audio.suspend(false);
  if (errBox && errBox.dataset.kind && errBox.dataset.kind.startsWith('webgl')) errBox.hidden = true;
  showHint();
  scheduleFrame();
}

ui.start.addEventListener('click', startGame);
ui.restart.addEventListener('click', startGame);
ui.overMenu.addEventListener('click', showMenu);
ui.pause.addEventListener('click', () => pauseGame('button'));
ui.resume.addEventListener('click', resumeGame);
ui.pauseRestart.addEventListener('click', startGame);
ui.pauseSettings.addEventListener('click', showSettings);
ui.backToMenu.addEventListener('click', showMenu);
ui.closeSettings.addEventListener('click', hideSettings);
ui.settingsMenu.addEventListener('click', showSettings);
ui.progressMenu.addEventListener('click', showProgress);
ui.leaderClassic.addEventListener('click', () => { leaderboardMode = 'classic'; renderModeLeaderboard(progression.getSnapshot().analytics); });
ui.leaderAdventure.addEventListener('click', () => { leaderboardMode = 'adventure'; renderModeLeaderboard(progression.getSnapshot().analytics); });
ui.hangarMenu.addEventListener('click', showHangar);
ui.closeHangar.addEventListener('click', hideHangar);
ui.shipAction.addEventListener('click', performHangarAction);
ui.closeProgress.addEventListener('click', hideProgress);
ui.modeClassic.addEventListener('click', () => selectGameMode('classic'));
ui.modeAdventure.addEventListener('click', () => selectGameMode('adventure'));
ui.qualitySetting.addEventListener('change', () => {
  gameSettings.quality = window.STARDRIFT.Settings.normalize({ quality: ui.qualitySetting.value }).quality;
  applyQualityMode();
  saveProfile();
});
ui.volumeSetting.addEventListener('input', () => {
  gameSettings.volume = Number(ui.volumeSetting.value) / 100;
  ui.volumeValue.textContent = Math.round(gameSettings.volume * 100) + '%';
  audio.setVolume(gameSettings.volume);
  saveProfile();
});
ui.sensitivitySetting.addEventListener('input', () => {
  gameSettings.sensitivity = Number(ui.sensitivitySetting.value) / 100;
  ui.sensitivityValue.textContent = Math.round(gameSettings.sensitivity * 100) + '%';
  saveProfile();
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (hangarOpen) {
      hideHangar();
    } else if (ui.progressScreen.classList.contains('show')) {
      hideProgress();
    } else if (ui.settingsScreen.classList.contains('show')) {
      hideSettings();
    } else if (state === 'playing') {
      pauseGame('keyboard');
    } else if (state === 'paused') {
      resumeGame();
    }
    e.preventDefault();
    return;
  }
  if (ui.settingsScreen.classList.contains('show') || ui.hangarScreen.classList.contains('show') || state === 'paused') return;
  if (e.code !== 'Space' && e.code !== 'Enter') return;
  if (state === 'menu' || (state === 'over' && clock.elapsedTime - overAt > 0.9)) {
    e.preventDefault();
    startGame();
  }
});

// ---------- الحلقة الرئيسية ----------
if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) CONFIG.speed = 20;

const clock = new THREE.Clock();
showMenu();

function frame() {
  if (canvas.clientWidth !== viewW || canvas.clientHeight !== viewH) resize();
  if (!Number.isFinite(camera.position.x + camera.position.y + camLook.x + camLook.y + ship.x + ship.y)) {
    camera.position.set(0, 2.1, 8); camLook.set(0, 0, -12);          // حماية من قيم تالفة
    Object.assign(ship, { x: 0, y: 0, roll: 0, pitch: 0, yaw: 0 });
  }
  const dt = clamp(clock.getDelta(), 0.0001, 0.05);
  if (state === 'paused') return; // Keep the last rendered frame; avoid spending GPU time behind the pause overlay.
  const t = clock.elapsedTime;
  const playing = state === 'playing';

  flow += ((state === 'over' ? 0.08 : 1) - flow) * damp(2.5, dt);
  if (playing) {
    playTime += dt;
    speedMul = Math.min(2.2, 1 + playTime * 0.012);          // السرعة بتزيد مع الوقت
    shipRate = (3.2 + (speedMul - 1) * 1.2) * currentShipSpec.stats.handling;
    combat.update(dt);
    if (worldTransitionTimer > 0) { worldTransitionTimer = Math.max(0, worldTransitionTimer - dt); if (worldTransitionTimer === 0) { ui.worldTransition.classList.remove('show'); ui.worldTransition.setAttribute('aria-hidden', 'true'); } }
    if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) hidePowerupToast(); }
  }

  updateStars(dt);
  if (state !== 'over') updateShip(dt, t, playing ? getAxis(dt) : { x: 0, y: 0 }, rangeX);
  if (hangarOpen) { ship.root.rotation.y += dt * 0.22; ship.root.rotation.x = -0.12 + Math.sin(t * 0.8) * 0.035; }

  if (playing) {
    distance += CONFIG.speed * speedMul * flow * dt;
    const worldChange = worldManager.update(distance);
    if (worldChange) {
      worldsReached = Math.max(worldsReached, worldChange.index + 1);
      updateWorldHud();
      showWorldTransition(worldChange.to);
    }
    startScheduledBoss();
    const d = Math.floor(distance);
    if (d !== shownDist) { shownDist = d; ui.dist.textContent = fmt(d); }
    orbTimer -= dt;
    if (orbTimer <= 0) { spawnOrb(false); orbTimer = (1.1 + Math.random() * 1.4) / speedMul; }
  }
  if (state !== 'menu') {
    updateAsteroids(dt, bossFight.isActive() ? 7 : activeCount());
    updateOrbs(dt, t);
    updatePowerups(dt, t);
  }
  if (playing) {
    const bossResult = bossFight.update(dt, t, ship.x, ship.y, camera.position.z);
    if (bossResult.playerHits > 0) handleBossProjectileHit(t);
    updateBossHud();
    syncShipPoints();
    collectOrbs();
    collectPowerups();
    const collision = findShipCollision();
    if (collision) {
      if (gameMode === 'classic') endGame(t);
      else handleAdventureCollision(collision, t);
    }
    updateCombatHud();
  }
  fireCd -= dt;
  if (playing && (input.fireKey || input.fireBtn || input.fireMouse) && fireCd <= 0) {
    fire();
    fireCd = (combat.isRapidFire() ? 0.085 : 0.17) / currentShipSpec.stats.fireRate;
  }
  updateBolts(dt);
  updateTrail(dt, state !== 'over');
  updateBursts(dt);
  flash.intensity *= Math.exp(-7 * dt);
  shake *= Math.exp(-4.5 * dt);
  audio.engine(speedMul, playing, t);
  if (playing) updateAdaptiveQuality(dt);

  // النجوم تتحرك حركة بارالاكس عكس السفينة
  const ox = -ship.x * 0.25, oy = -ship.y * 0.25;
  stars.points.position.set(ox, oy, 0);
  stars.lines.position.set(ox, oy, 0);

  // زاوية الرؤية تتسع مع السرعة
  camera.fov += (65 + (speedMul - 1) * 14 - camera.fov) * damp(2, dt);
  camera.updateProjectionMatrix();

  // الكاميرا تمشي ورا السفينة بنعومة وتميل معاها
  const f = CONFIG.camFollow;
  camera.position.x += (ship.x * f - camera.position.x) * damp(3, dt);
  camera.position.y += (ship.y * f + 2.1 - camera.position.y) * damp(3, dt);
  camLook.x += (ship.x * 0.4 - camLook.x) * damp(4, dt);
  camLook.y += (ship.y * 0.4 - camLook.y) * damp(4, dt);
  camera.lookAt(camLook);
  camera.rotateZ(ship.roll * 0.25);
  updateBackdrop(dt);

  let sx = 0, sy = 0;                                             // اهتزاز الكاميرا
  if (shake > 0.01) {
    sx = (Math.random() - 0.5) * shake * 0.7; sy = (Math.random() - 0.5) * shake * 0.7;
    camera.position.x += sx; camera.position.y += sy;
    camera.rotateZ((Math.random() - 0.5) * shake * 0.04);
  }
  renderFX();
  camera.position.x -= sx; camera.position.y -= sy;
}

function animate() {
  animationFrameId = 0;
  if (document.hidden || state === 'paused') return;
  try {
    frame();
    if (errBox && !errBox.hidden && errBox.dataset.kind === 'run') errBox.hidden = true;
  } catch (e) {
    showError('حصل خطأ أثناء التشغيل: ' + (e && e.message ? e.message : e), 'run');
  }
  scheduleFrame();
}
scheduleFrame();
