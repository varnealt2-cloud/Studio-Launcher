// Prompt Studio live figure: MakeHuman (CC0) body that reshapes, re-skins and relights in real time.
// Works served by the helper (files under app/fig) or as one portable HTML (assets inlined in window.__PS_ASSETS).
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const BASE = (typeof import.meta !== "undefined" && import.meta.url && !/^blob:|^data:/.test(import.meta.url)) ? new URL("./fig/", import.meta.url).href : "app/fig/";
const blobCache = {};
function asset(name) {
  const inl = globalThis.__PS_ASSETS && globalThis.__PS_ASSETS[name];
  if (!inl) return BASE + name;
  if (blobCache[name]) return blobCache[name];
  const [head, b64] = inl.split(","); const mime = head.slice(5).split(";")[0]; const bin = atob(b64); const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return (blobCache[name] = URL.createObjectURL(new Blob([u8], { type: mime })));
}

/* final skin colours (sRGB) the textures are tinted to; the skin textures are evened to SKIN_BASE */
const SKIN = { "very fair": [246, 222, 206], fair: [238, 204, 184], light: [228, 188, 164], "light olive": [214, 174, 140], olive: [198, 156, 120], tanned: [192, 142, 108], "light brown": [164, 116, 86], brown: [128, 88, 64], "dark brown": [96, 66, 50], "deep dark": [66, 45, 36] };
const SKIN_BASE = [226, 184, 162];
const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const HAIR = { black: "#121010", "dark brown": "#2c1d14", "espresso brown": "#22160f", "chestnut brown": "#5a3320", "light brown": "#7c5636", "dark blonde": "#9a7546", "honey blonde": "#c39a5c", "platinum blonde": "#ebdfc8", "strawberry blonde": "#c98a5a", auburn: "#7a2f1c", "copper red": "#a3471f", ginger: "#b85a26", grey: "#8a8682", silver: "#cfcdca", "pastel pink": "#e8a6b4", "dyed blue": "#3a5ea8" };
const EYES = { brown: "brown", "dark brown": "brown", hazel: "brownlight", green: "green", blue: "blue", grey: "grey", "blue-green": "bluegreen" };
/* ethnicity -> [african, asian] shape weights (MakeHuman's own ethnic body/face targets) */
const RACE = { white: [0, 0], latina: [0.15, 0.12], latino: [0.15, 0.12], black: [1, 0], "east asian": [0, 1], "southeast asian": [0.12, 0.75], "south asian": [0.3, 0.25], "middle eastern": [0.1, 0.08], "mixed-race": [0.45, 0.15] };
const HAIR_X = [[/platinum|white|bleach/, "platinum blonde"], [/strawberry/, "strawberry blonde"], [/honey|golden|blond/, "honey blonde"], [/auburn/, "auburn"], [/ginger|orange/, "ginger"], [/red|copper/, "copper red"], [/pink|rose/, "pastel pink"], [/blue|teal/, "dyed blue"], [/silver/, "silver"], [/grey|gray|salt/, "grey"], [/black|raven|jet/, "black"], [/espresso|chocolate/, "espresso brown"], [/chestnut|brunette|brown/, "chestnut brown"], [/dark/, "dark brown"]];
const SKIN_X = [[/porcelain|pale|ivory|snow/, "very fair"], [/ebony|deep|very dark|black/, "deep dark"], [/dark/, "dark brown"], [/caramel|bronze|tan|golden|sun/, "tanned"], [/olive/, "olive"], [/brown|mocha|chocolate/, "brown"], [/fair|light|white/, "fair"]];
const LOOK_X = [[/mixed|biracial|multiracial/, "mixed-race"], [/africa|nigeria|kenya|ghana|ethiop|somal|black|jamaica|haiti/, "black"], [/japan|china|chinese|korea|taiwan|mongol|east asian/, "east asian"], [/filipin|thai|vietnam|indones|malay|southeast/, "southeast asian"], [/india|pakistan|bangla|sri lank|nepal|south asian|desi/, "south asian"], [/arab|persia|iran|turk|leban|egypt|morocc|middle east|armenia|kurd/, "middle eastern"], [/latin|brazil|mexic|colomb|hispan|puerto|cuba|venezuel/, "latina"]];
const EYES_X = [[/hazel|amber|honey/, "hazel"], [/green/, "green"], [/grey|gray|silver/, "grey"], [/blue/, "blue"], [/brown|dark|black/, "brown"]];
/* exact key, else the longest key inside the text, else the first matching word rule */
function fz(table, v, rules, dflt) {
  const t = String(v || "").toLowerCase().trim(); if (!t) return dflt; if (table[t] !== undefined) return t;
  const k = Object.keys(table).sort((a, b) => b.length - a.length).find(k => t.includes(k)); if (k) return k;
  const r = (rules || []).find(([re]) => re.test(t)); return r ? r[1] : dflt;
}
const RIGS = {
  window_left: { key: [-3, 2.4, 1.6], kc: "#f4f7ff", ki: 3.2, fill: 0.18, rim: 0.6, env: 0.45 },
  window_right: { key: [3, 2.4, 1.6], kc: "#f4f7ff", ki: 3.2, fill: 0.18, rim: 0.6, env: 0.45 },
  overcast: { key: [-3, 2.6, 1.2], kc: "#e6ecf5", ki: 2.0, fill: 0.35, rim: 0.3, env: 0.6 },
  ceiling: { key: [0.2, 6, 0.6], kc: "#ffe8c4", ki: 3.2, fill: 0.28, rim: 0.2, env: 0.3 },
  lamp_right: { key: [2.4, 1.5, 1.2], kc: "#ffb468", ki: 3.6, fill: 0.04, rim: 0.15, env: 0.1 },
  lamp_left: { key: [-2.4, 1.5, 1.2], kc: "#ffb468", ki: 3.6, fill: 0.04, rim: 0.15, env: 0.1 },
  flash: { key: [0.15, 1.3, 3], kc: "#ffffff", ki: 4.2, fill: 0.02, rim: 0.05, env: 0.06 },
  vanity: { key: [0.2, 2.4, 2.6], kc: "#ffd9a8", ki: 3.0, fill: 0.2, rim: 0.2, env: 0.25 },
  sun: { key: [0.4, 6, 0.8], kc: "#fff4e0", ki: 5.0, fill: 0.25, rim: 0.4, env: 0.55 },
  low_sun: { key: [-3.5, 1.0, 0.8], kc: "#ffbd7a", ki: 4.0, fill: 0.15, rim: 0.5, env: 0.35 },
  backlit: { key: [0.5, 1.7, -3], kc: "#ffd29a", ki: 5.0, fill: 0.35, rim: 0, env: 0.4 },
  shade: { key: [-1, 4, 2], kc: "#e9eef4", ki: 1.2, fill: 0.55, rim: 0.4, env: 0.8 },
  tv: { key: [-2.6, 1.3, 1.4], kc: "#7f9dff", ki: 2.4, fill: 0.02, rim: 0.05, env: 0.05 },
  neon: { key: [-2.6, 1.8, 1.2], kc: "#ff4fa0", ki: 3.0, fill: 0.03, rim: 0.4, env: 0.06 },
  candle: { key: [2.0, 1.2, 1.4], kc: "#ff9a3c", ki: 2.6, fill: 0.03, rim: 0.05, env: 0.05 },
  studio: { key: [-1.7, 4.4, 2.8], kc: "#fff3e8", ki: 3.0, fill: 0.22, rim: 1.4, env: 0.45 },
  turntable: { key: [-1.5, 3.4, 3.0], kc: "#ffffff", ki: 2.2, fill: 0.55, rim: 0.9, env: 0.75 },
};

export async function mountFigure(host, opts = {}) {
  const phone = matchMedia("(max-width: 860px), (pointer: coarse)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, phone ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.append(renderer.domElement); renderer.domElement.style.cssText = "width:100%;height:100%;display:block;outline:none;touch-action:none";
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 0.05, 50);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false; controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.minPolarAngle = Math.PI * 0.26; controls.maxPolarAngle = Math.PI * 0.62; controls.minDistance = 1.0; controls.maxDistance = 9;
  const auto = opts.autoRotate !== false; controls.autoRotate = auto; controls.autoRotateSpeed = 0.55;
  let resume = 0; renderer.domElement.addEventListener("pointerdown", () => { held = true; wake(); clearTimeout(resume); resume = setTimeout(() => { held = false; wake(); }, 9000); });
  renderer.domElement.addEventListener("wheel", () => wake(), { passive: true }); controls.addEventListener("change", () => { busy = Math.max(busy, 30); });

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45; scene.environmentRotation.y = 0.6;
  const key = new THREE.DirectionalLight("#fff6ee", 2.6); key.castShadow = true;
  key.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048); key.shadow.bias = -0.0002; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
  Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 1.6, bottom: -1.6, near: 0.5, far: 14 });
  const rim = new THREE.DirectionalLight("#dfe8ff", 1.0); const fill = new THREE.HemisphereLight("#f2f0ee", "#3b3633", 0.3);
  scene.add(key, key.target, rim, fill);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(2.2, 64), new THREE.ShadowMaterial({ opacity: 0.32 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  // size-check box for 3D objects: the object's real size next to the person
  const boxGrp = new THREE.Group(); boxGrp.visible = false; scene.add(boxGrp);
  const boxMat = new THREE.MeshPhysicalMaterial({ color: "#e8a15a", transparent: true, opacity: 0.16, roughness: 0.6, depthWrite: false });
  const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), boxMat); boxMesh.castShadow = true;
  const boxEdge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: "#e8a15a" }));
  boxGrp.add(boxMesh, boxEdge); const boxCur = new THREE.Vector3(0.001, 0.001, 0.001), boxGoal = new THREE.Vector3(0.001, 0.001, 0.001);

  const tl = new THREE.TextureLoader(); const texCache = {};
  const tex = (n, srgb = true) => { if (texCache[n]) return texCache[n]; const t = tl.load(asset(n)); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return (texCache[n] = t); };
  const detail = tex("skin_detail_n.webp", false); detail.wrapS = detail.wrapT = THREE.RepeatWrapping; detail.repeat.set(26, 26);
  const skinTint = { value: new THREE.Vector3(1.0, 0.62, 0.52) }, tintT = new THREE.Vector3(1.0, 0.62, 0.52), sheenT = new THREE.Color("#ff8f7a");
  const skinMat = new THREE.MeshPhysicalMaterial({ map: tex("skin.jpg"), normalMap: detail, normalScale: new THREE.Vector2(0.22, 0.22), roughness: 0.52, specularIntensity: 0.45, ior: 1.4, sheen: 0.35, sheenRoughness: 0.55, sheenColor: new THREE.Color("#ff8f7a"), clearcoat: 0.04, clearcoatRoughness: 0.5 });
  skinMat.onBeforeCompile = sh => { sh.uniforms.uTint = skinTint; sh.fragmentShader = "uniform vec3 uTint;\n" + sh.fragmentShader.replace("vec3 irradiance = dotNL * directLight.color;", "float wrapNL = saturate((dot(geometryNormal, directLight.direction) + 0.35) / 1.35); vec3 irradiance = mix(vec3(dotNL), vec3(wrapNL) * uTint, 0.42) * directLight.color;"); };
  const clothMat = new THREE.MeshPhysicalMaterial({ color: "#17171a", vertexColors: true, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.82, sheen: 1, sheenRoughness: 0.75, sheenColor: new THREE.Color("#5a5a66"), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
  const eyeMats = {}; const eyeMat = c => eyeMats[c] || (eyeMats[c] = new THREE.MeshPhysicalMaterial({ map: tex(`eye_${c}.webp`), transparent: true, alphaToCoverage: true, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1 }));
  const browMat = new THREE.MeshStandardMaterial({ map: tex("brows.webp"), color: "#2a1c14", transparent: true, alphaTest: 0.15, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4 });
  const lashMat = new THREE.MeshStandardMaterial({ map: tex("lashes.webp"), color: "#111", transparent: true, alphaTest: 0.2, depthWrite: false, side: THREE.DoubleSide, roughness: 0.8 });
  const hairMats = {}; const hairMat = n => hairMats[n] || (hairMats[n] = new THREE.MeshPhysicalMaterial({ map: tex(`hair_${n}.webp`), alphaTest: 0.38, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.62, sheen: 0.25, sheenRoughness: 0.4, specularIntensity: 0.25, envMapIntensity: 0.5 }));

  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(asset("figure.glb"));
  const root = gltf.scene; const parts = {}; root.traverse(o => { if (o.isMesh) parts[o.name.replace(/\.\d+$/, "").replace(/_\d+$/, "")] = o; });
  const fig = new THREE.Group(); fig.add(root); scene.add(fig);
  const all = Object.values(parts);
  for (const m of all) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; }
  parts.Body.material = skinMat;
  for (const n of ["Bra", "Briefs", "Underwear"]) if (parts[n]) parts[n].material = clothMat;
  if (parts.Brows) { parts.Brows.material = browMat; parts.Brows.castShadow = false; }
  if (parts.Lashes) { parts.Lashes.material = lashMat; parts.Lashes.castShadow = false; }
  for (const n of ["long", "pony", "bob", "short"]) { const p = parts["Hair_" + n]; if (p) { p.material = hairMat(n); p.receiveShadow = false; } }

  const TGT = {};
  const morph = (name, v) => { TGT[name] = v; };
  const applyMorph = k => { for (const m of all) { const d = m.morphTargetDictionary; if (!d) continue; for (const name in TGT) { const i = d[name]; if (i == null) continue; const c = m.morphTargetInfluences[i]; m.morphTargetInfluences[i] = k >= 1 ? TGT[name] : c + (TGT[name] - c) * k; } } };
  const extent = () => {
    const B = parts.Body, p = B.geometry.attributes.position, dict = B.morphTargetDictionary, mp = B.geometry.morphAttributes.position;
    const inf = Object.keys(dict).sort((a, b) => dict[a] - dict[b]).map(k => TGT[k] || 0); let top = -1e9, bot = 1e9;
    for (let i = 0; i < p.count; i += 3) { let y = p.getY(i); for (let k = 0; k < inf.length; k++) if (inf[k]) y += mp[k].getY(i) * inf[k]; if (y > top) top = y; if (y < bot) bot = y; }
    return [bot * B.scale.y + B.position.y, top * B.scale.y + B.position.y];       // meshopt quantization puts a scale/offset on the node
  };

  const tmpC = new THREE.Color(), tmpV = new THREE.Vector3();
  const col = { skin: new THREE.Color(1, 1, 1), hair: new THREE.Color("#2c1d14"), skinT: new THREE.Color(1, 1, 1), hairT: new THREE.Color("#2c1d14") };
  let lastSig = "", ext = [0, 1], busy = 120, lastAct = performance.now(), held = false;
  const wake = (n = 120) => { busy = Math.max(busy, n); lastAct = performance.now(); };
  let state = {}, tgtScale = 1, tgtY = 0, eased = false, framed = false, lightT = RIGS.studio, boxT = null, reframe = 0, retarget = 0;
  const goalT = new THREE.Vector3(0, 0.85, 0); let goalD = 5;
  const api = {
    set(s) {
      state = Object.assign(state, s); const S = state, cl = (v, a, b) => Math.max(a, Math.min(b, v)); const man = S.type === "man";
      const hcm = S.heightCm || (man ? 180 : 165), kg = S.weightKg || (man ? 80 : 60), bmi = kg / ((hcm / 100) ** 2), b0 = man ? 23.5 : 21.5;
      const w = bmi >= b0 ? cl((bmi - b0) / 11, 0, 1.4) : -cl((b0 - bmi) / 4.5, 0, 1);
      morph("weight_up", Math.max(0, w)); morph("weight_down", Math.max(0, -w));
      const bd = String(S.build || "").toLowerCase(), bw = re => re.test(bd);
      const mu = man ? ({ slim: -0.3, average: 0, athletic: 0.6, muscular: 1, "broad, with a dad bod": 0.1, heavyset: -0.2 }[bd] ?? (bw(/bodybuild|ripped|jacked|muscul|buff|swole/) ? 1 : bw(/athlet|toned|fit|lean/) ? 0.6 : bw(/skinny|thin|slim|lanky/) ? -0.3 : bw(/fat|heavy|chubby|obese|dad/) ? -0.2 : 0.2))
        : ({ slim: -0.35, "slim-thick": -0.1, "athletic, toned": 0.55, average: 0, curvy: -0.05, thick: 0.05, chubby: -0.2, "plus-size": -0.1, muscular: 1 }[bd] ?? (bw(/bodybuild|ripped|muscul|buff/) ? 1 : bw(/athlet|toned|fit/) ? 0.55 : bw(/skinny|thin|slim|petite/) ? -0.35 : bw(/chubby|plus|fat|bbw/) ? -0.2 : 0));
      morph("muscle_up", Math.max(0, mu)); morph("muscle_down", Math.max(0, -mu));
      const hh = cl((hcm - (man ? 177 : 163)) / 15, -1, 1); morph("height_up", Math.max(0, hh)); morph("height_down", Math.max(0, -hh));
      morph("male", man ? 1 : 0);
      const race = RACE[fz(RACE, S.look, LOOK_X, "white")] || [0, 0]; morph("race_african", race[0]); morph("race_asian", race[1]);
      if (man) { for (const k of ["cup_up", "cup_down", "sag", "lift", "waist_in", "waist_out", "hips_in", "hips_out", "hips_wide", "hourglass", "butt_up", "butt_down", "thigh_in", "thigh_out", "belly_round"]) morph(k, 0); morph("belly_soft", /dad|heavy/.test(S.build || "") ? 0.8 : 0); }
      else {
        const cc = S.cc || 450; const cup = cc >= 450 ? cl((cc - 450) / 1050, 0, 2.2) : -cl((450 - cc) / 330, 0, 1); morph("cup_up", Math.max(0, cup)); morph("cup_down", Math.max(0, -cup));
        const shp = S.breastShape || ""; morph("sag", /heavy|hanging/.test(shp) ? 0.9 : /natural/.test(shp) ? 0.35 : 0); morph("lift", /perky|implants/.test(shp) ? 0.8 : 0);
        const wa = S.waistIn ? cl((S.waistIn - 28.5) / 7, -1.2, 1.4) : ({ "very narrow": -1, narrow: -0.55, average: 0, soft: 0.35, wide: 0.8 }[S.waist] ?? 0); morph("waist_in", Math.max(0, -wa)); morph("waist_out", Math.max(0, wa));
        const hp = cl(((S.hips || 40) - 38) / 10, -1, 2.2); morph("hips_in", Math.max(0, -hp)); morph("hips_out", Math.min(1, Math.max(0, hp))); morph("hips_wide", Math.max(0, hp - 0.6) * 0.6);
        morph("hourglass", cl((S.hourglass || 0) / 3.2, 0, 1.25));
        const bs = String(S.buttShape || "").toLowerCase(); const bt = { flat: -0.8, "small, round": -0.3, round: 0.2, "bubble-shaped": 0.8, "heart-shaped": 0.6, "wide, heavy": 1, "shelf-like, sticking out": 1.4 }[bs] ?? (/huge|massive|enormous|shelf|gigantic/.test(bs) ? 1.4 : /big|large|bubble|thick|juicy|fat|plump/.test(bs) ? 0.9 : /small|tiny|flat|petite/.test(bs) ? -0.5 : 0.2); morph("butt_up", Math.max(0, bt)); morph("butt_down", Math.max(0, -bt));
        const ts = String(S.thighs || "").toLowerCase(); const th = { slim: -0.6, toned: -0.2, soft: 0.2, thick: 0.7, "very thick": 1.2 }[ts] ?? (/huge|very thick|massive/.test(ts) ? 1.2 : /thick|big|full|meaty/.test(ts) ? 0.7 : /slim|thin|skinny/.test(ts) ? -0.6 : 0); morph("thigh_in", Math.max(0, -th)); morph("thigh_out", Math.max(0, th));
        const be = S.belly || ""; morph("belly_soft", /soft|fold/.test(be) ? 0.7 : /toned|flat/.test(be) ? 0 : 0.2); morph("belly_round", /round/.test(be) ? 0.8 : 0);
      }
      const sig = JSON.stringify(TGT); if (sig !== lastSig) { lastSig = sig; ext = extent(); } const [bot, top] = ext; const sc = (hcm / 100) / (top - bot); tgtScale = sc; tgtY = -bot * sc; wake();
      if (!eased) { fig.scale.setScalar(sc); fig.position.y = -bot * sc; applyMorph(1); eased = true; }
      const sk = SKIN[fz(SKIN, S.skin, SKIN_X, "fair")] || SKIN.fair; col.skinT.setRGB(lin(sk[0]) / lin(SKIN_BASE[0]), lin(sk[1]) / lin(SKIN_BASE[1]), lin(sk[2]) / lin(SKIN_BASE[2]));
      const dark = Math.max(0, Math.min(1, 1 - (sk[0] + sk[1] + sk[2]) / (SKIN_BASE[0] + SKIN_BASE[1] + SKIN_BASE[2]))) / 0.72;
      tintT.set(1.0, 0.62 + 0.18 * dark, 0.52 + 0.2 * dark); sheenT.set("#ff8f7a").lerp(tmpC.set("#b9a49a"), Math.min(1, dark)); col.hairT.set(HAIR[fz(HAIR, S.hairColor, HAIR_X, "dark brown")] || "#2c1d14");
      const skinTex = tex(man ? "skin_m.jpg" : "skin.jpg"); if (skinMat.map !== skinTex) { skinMat.map = skinTex; skinMat.needsUpdate = true; }
      if (parts.Bra) parts.Bra.visible = !man;
      const style = man ? (/buzz|shaved/.test(S.mHair || "") ? "none" : /long/.test(S.mHair || "") ? "pony" : "short") : /buzz|pixie/.test(S.hairLen || "") ? "short" : /chin|shoulder/.test(S.hairLen || "") ? "bob" : /ponytail|bun|braid/.test(S.hairStyle || "") ? "pony" : "long";
      for (const n of ["long", "pony", "bob", "short"]) if (parts["Hair_" + n]) parts["Hair_" + n].visible = n === style && S.hairLen !== "buzzed";
      if (parts.Eyes) parts.Eyes.material = eyeMat(EYES[fz(EYES, S.eyes, EYES_X, "brown")] || "brown");
      const nb = S.box && S.box.h ? { h: +S.box.h, w: +S.box.w || 0.5, d: +S.box.d || 0.5 } : null;
      if (JSON.stringify(nb) !== JSON.stringify(boxT)) { boxT = nb; reframe = 60; }
      if (boxT) { boxGrp.visible = true; boxGoal.set(boxT.w, boxT.h, boxT.d); } else boxGoal.set(0.001, 0.001, 0.001);
      lightT = RIGS[S.light] || RIGS.studio; frame();
    },
    resize, dispose() { cancelAnimationFrame(raf); renderer.dispose(); host.innerHTML = ""; },
    parts, renderer, scene, camera, controls,
  };
  const kpos = new THREE.Vector3(-1.7, 4.4, 2.8), kcol = new THREE.Color("#fff3e8"); key.target.position.set(0, 0.85, 0);
  function stepLight(k) {
    const r = lightT; kpos.lerp(tmpV.set(r.key[0], r.key[1], r.key[2]), k); key.position.copy(kpos); kcol.lerp(tmpC.set(r.kc), k); key.color.copy(kcol);
    key.intensity += (r.ki - key.intensity) * k; rim.intensity += (r.rim - rim.intensity) * k; fill.intensity += (r.fill - fill.intensity) * k; scene.environmentIntensity += (r.env - scene.environmentIntensity) * k;
    rim.position.set(-r.key[0] * 0.6 + 1.5, 2.2, -2.6);
  }
  function frame() {
    const h = (state.heightCm || 165) / 100, t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    let d = (h * 0.74) / t * Math.max(1, 0.55 / camera.aspect), cx = 0, cz = 0, H = h;
    if (boxT) {
      const W = 0.9 + boxT.w, z0 = Math.min(-0.2, 0.4 - boxT.d), Z = 0.4 - z0; H = Math.max(h, boxT.h); cx = (0.3 + boxT.w) / 2; cz = (z0 + 0.4) / 2;
      const half = Math.min(Math.atan(t), Math.atan(t * camera.aspect)); d = 0.5 * Math.hypot(W, H, Z) / Math.sin(half) * 1.02;
    }
    goalT.set(cx, H * 0.5, cz); goalD = d; retarget = 50; controls.maxDistance = Math.max(9, d * 1.8);
    const R = Math.max(2.2, (boxT ? 0.9 + Math.max(boxT.w, boxT.d) : 0) * 0.8); ground.scale.setScalar(R / 2.2);
    Object.assign(key.shadow.camera, { left: -Math.max(1.4, R), right: Math.max(1.4, R), top: Math.max(1.6, H * 0.9), bottom: -Math.max(1.6, H * 0.9), far: Math.max(14, H * 4) }); key.shadow.camera.updateProjectionMatrix();
    key.target.position.set(cx, Math.min(0.85, H * 0.5), 0);
    if (!framed) { controls.target.copy(goalT); camera.position.set(cx + Math.sin(0.35) * d, H * 0.54, cz + Math.cos(0.35) * d); framed = true; reframe = 0; }
  }
  function resize() { const w = host.clientWidth || 300, h = host.clientHeight || 400; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); if (eased) { frame(); wake(); } }
  new ResizeObserver(resize).observe(host); resize();
  let raf = 0, visible = true; new IntersectionObserver(e => { visible = e[0].isIntersecting; }).observe(host);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches; let first = true;
  const loop = () => {
    raf = requestAnimationFrame(loop); if (!visible || document.hidden) return;
    controls.autoRotate = auto && !held && performance.now() - lastAct < 45000;
    if (!first && !controls.autoRotate && busy <= 0 && retarget <= 0 && reframe <= 0) return;   // nothing moving: skip drawing
    busy--;
    const k = reduce || first ? 1 : 0.14;
    applyMorph(k); fig.scale.setScalar(fig.scale.x + (tgtScale - fig.scale.x) * k); fig.position.y += (tgtY - fig.position.y) * k;
    col.skin.lerp(col.skinT, k); skinMat.color.copy(col.skin); skinTint.value.lerp(tintT, k); skinMat.sheenColor.lerp(sheenT, k); col.hair.lerp(col.hairT, k);
    for (const m of Object.values(hairMats)) { m.color.copy(col.hair); m.sheenColor.copy(col.hair).lerp(tmpC.set("#ffffff"), 0.35); } browMat.color.copy(col.hair).multiplyScalar(0.75);
    boxCur.lerp(boxGoal, k); boxGrp.scale.copy(boxCur); boxGrp.position.set(0.6 + boxCur.x / 2, boxCur.y / 2, 0.4 - boxCur.z / 2); if (!boxT && boxCur.y < 0.01) boxGrp.visible = false;
    if (retarget > 0 || reframe > 0) {
      const kk = reduce ? 1 : 0.09; const dir = tmpV.copy(camera.position).sub(controls.target); const dist = dir.length();
      if (retarget > 0) { retarget--; controls.target.lerp(goalT, kk); }
      const nd = reframe > 0 ? (reframe--, dist + (goalD - dist) * kk) : dist; camera.position.copy(controls.target).add(dir.multiplyScalar(nd / dist));
    }
    stepLight(reduce || first ? 1 : 0.08); first = false; controls.update(); renderer.render(scene, camera);
  };
  api.set(opts.state || {}); loop();
  return api;
}
