// Prompt Studio: builds picture prompts from the choices on screen. Plain script, no build step.
"use strict";
import { mountFigure } from "./figure.js";
const ICONS = globalThis.__PS_ICONS || await fetch(new URL("./icons.json", import.meta.url)).then(r => r.json()).catch(() => ({}));
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (v === false || v == null) continue; if (k === "class") n.className = v; else if (k === "html") n.innerHTML = v; else if (k === "style" && typeof v === "object") Object.assign(n.style, v); else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? "" : v); } for (const c of kids.flat(Infinity)) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(c)); return n; };
const icon = (name, size = 18) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", size); s.setAttribute("height", size); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.75"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true"); s.innerHTML = ICONS[name] || ""; return s; };
const uid = () => Math.random().toString(36).slice(2, 10);
const clone = o => JSON.parse(JSON.stringify(o));
const list = a => { a = a.filter(Boolean); return a.length < 2 ? (a[0] || "") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const an = w => (/^[aeiou]/i.test(w) ? "an " : "a ") + w;
const money = n => (n < 0 ? "-$" : "$") + Math.abs(n).toFixed(Math.abs(n) < 1 && n !== 0 ? 4 : 2);
const toast = m => { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 2000); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const cmToFtIn = cm => { const tin = cm / 2.54; let ft = Math.floor(tin / 12), inch = Math.round(tin - ft * 12); if (inch === 12) { ft++; inch = 0; } return [ft, inch]; };
const fmtFt = cm => { const [f, i] = cmToFtIn(cm); return `${f}′${i}″`; };

/* ============================== option lists (v1) ============================== */
const O = {
  look: ["white", "Latina", "Black", "East Asian", "Southeast Asian", "South Asian", "Middle Eastern", "mixed-race"],
  skin: ["very fair", "fair", "light", "light olive", "olive", "tanned", "light brown", "brown", "dark brown", "deep dark"],
  hairColor: ["black", "dark brown", "espresso brown", "chestnut brown", "light brown", "dark blonde", "honey blonde", "platinum blonde", "strawberry blonde", "auburn", "copper red", "ginger", "grey", "silver", "pastel pink", "dyed blue"],
  hairLen: ["buzzed", "pixie-short", "chin-length", "shoulder-length", "long", "waist-length"],
  hairStyle: ["straight", "wavy", "curly", "coily", "messy, unbrushed", "tied in a messy bun", "tied in a ponytail", "in two braids", "slicked-back wet", "straight with bangs", "half-up"],
  eyes: ["brown", "dark brown", "hazel", "green", "blue", "grey", "blue-green"],
  faceShape: ["round", "oval", "heart-shaped", "narrow, angular", "square-jawed"],
  faceExtra: ["freckles across her nose and cheeks", "full lips", "thin lips", "dimples", "high cheekbones", "a small straight nose", "a wide nose", "thick dark eyebrows", "a gap between her front teeth", "a beauty mark above her lip", "faint under-eye circles", "a few acne marks on her cheeks"],
  makeup: ["no makeup", "light everyday makeup", "mascara and lip gloss", "winged eyeliner and red lipstick", "heavy glam makeup", "smudged day-old makeup"],
  expr: ["a relaxed half smile", "a neutral, slightly bored look", "a wide laughing smile", "a soft pout", "her lower lip caught between her teeth", "a sleepy just-woke-up look", "a serious direct stare", "a shy smile, looking away"],
  height: [["Short (about 5'0\")", "short, about five feet tall"], ["Average (about 5'5\")", "of average height"], ["Tall (about 5'10\")", "tall, about five foot ten"], ["Very tall (about 6'1\")", "very tall, over six feet"]],
  build: ["slim", "slim-thick", "athletic, toned", "average", "curvy", "thick", "chubby", "plus-size", "muscular"],
  waist: ["very narrow", "narrow", "average", "soft", "wide"],
  breastShape: ["natural, teardrop-shaped", "perky, high-set", "heavy, hanging with their own weight", "wide-set", "round and firm like implants", "slightly uneven in size"],
  areolaSize: ["small", "medium-sized", "large", "very large"],
  areolaColor: ["pale pink", "pink", "light-brown", "brown", "dark brown"],
  nipples: ["soft, flat nipples", "slightly raised nipples", "erect nipples", "puffy nipples", "nipples pierced with small silver bars"],
  buttShape: ["flat", "small, round", "round", "bubble-shaped", "heart-shaped", "wide, heavy", "shelf-like, sticking out"],
  thighs: ["slim", "toned", "soft", "thick", "very thick"],
  belly: ["flat", "toned, with faint abs", "soft", "soft, with a natural fold", "round"],
  skinDetail: ["visible skin pores", "light freckles on her shoulders and chest", "a few small moles", "faint stretch marks on her hips and thighs", "faint stretch marks on her breasts", "bikini tan lines", "light cellulite on her thighs", "goosebumps", "a slight sunburn on her shoulders", "a light sweat sheen", "wet skin with water droplets", "shiny body oil", "fine body hair on her forearms and thighs", "faint blue veins visible on her breasts", "razor stubble and a few small red bumps", "a small faded scar"],
  pubic: ["completely shaved", "short stubble", "a thin landing strip", "a small trimmed triangle", "naturally trimmed", "a full natural bush"],
  tattooAdd: ["a full sleeve of black tattoos on her left arm", "a small script tattoo on her forearm", "a large butterfly tattoo on her chest below the collarbone", "a fine-line tattoo under her breasts", "a floral tattoo along her ribs", "a lower-back tattoo", "a tattoo on her hip", "a large thigh tattoo", "a small ankle tattoo", "a small tattoo behind her ear", "small finger tattoos"],
  piercings: ["several ear piercings", "a small nose stud", "a septum ring", "a navel piercing", "nipple piercings", "a tongue piercing", "a lip ring"],
  nails: ["short natural nails", "long almond nails in nude polish", "french-tip nails", "red nails", "black nails", "chipped nail polish"],
  beard: ["clean-shaven", "light stubble", "a short trimmed beard", "a full beard", "a moustache"],
  mBuild: ["slim", "average", "athletic", "muscular", "broad, with a dad bod", "heavyset"],
  mHair: ["short dark hair", "a buzz cut", "medium-length messy brown hair", "short blond hair", "a shaved head", "curly black hair", "grey hair", "long hair tied back"],
  mBodyHair: ["a smooth chest", "light chest hair", "a hairy chest and stomach"],
  penisState: ["flaccid", "semi-erect", "erect"],
  penisSize: ["average-sized", "large", "very large"],
  time: ["in the morning", "at midday", "in the late afternoon", "at golden hour just before sunset", "at dusk", "at night"],
  weather: ["clear and sunny", "overcast and grey", "raining", "just after rain, with everything still wet", "snowing", "foggy", "hot and humid", "windy"],
  camWho: [["Mirror selfie", "mirror"], ["Front-camera selfie, arm's length", "selfie"], ["Taken by someone else", "other"], ["Phone propped up, on a timer", "timer"]],
  camAngle: ["at eye level", "from slightly above", "from a low angle", "from the foot of the bed", "from directly above"],
  framing: ["close-up of the face and shoulders", "framed from the chest up", "framed from the waist up", "framed from the knees up", "full body in frame"],
  device: ["casual iPhone photo", "casual Android phone photo", "early-2000s digital camera photo with on-camera flash", "disposable film camera photo with visible grain", "DSLR photo, 35mm lens, shallow depth of field"],
  flaws: ["slight motion blur on one hand", "slightly underexposed", "a slightly overexposed window", "a little tilted", "fine sensor noise in the shadows", "fingerprint smudges on the mirror", "the background slightly out of focus", "a small lens flare"],
  interact: ["stand side by side with an arm around each other's waist", "sit close together on {surf}, shoulders touching", "lie next to each other on {surf}", "kiss, one cupping the other's face", "embrace, one standing behind the other with arms around the waist", "sit facing each other on {surf}, laughing"],
};
/* poses: l label, p phrase ({surf} = the lying/sitting surface of the place), s short, lying -> landscape frame */
const POSES = [
  { l: "Standing, weight on one leg", p: "stands facing the camera with her weight on one leg", s: "standing" },
  { l: "Standing, back to camera, looking over shoulder", p: "stands with her back to the camera, looking over her shoulder", s: "standing, back view, looking over shoulder" },
  { l: "Leaning against the wall", p: "leans against the wall with one knee bent", s: "leaning on wall" },
  { l: "Sitting on the edge", p: "sits on the edge of {surf}, leaning back on her hands", s: "sitting, leaning back" },
  { l: "Sitting cross-legged", p: "sits cross-legged on {surf}", s: "sitting cross-legged" },
  { l: "Sitting on the floor, knees up", p: "sits on the floor against the wall with her knees up", s: "sitting on floor" },
  { l: "Kneeling, sitting back on heels", p: "kneels on {surf}, sitting back on her heels", s: "kneeling" },
  { l: "Squatting, knees apart", p: "squats down facing the camera with her knees apart", s: "squatting, knees apart" },
  { l: "Bending forward, back to camera", p: "bends forward at the waist with her hands on her knees, her back to the camera, looking over her shoulder", s: "bent over, back view" },
  { l: "Lying on her back", p: "lies on her back on {surf}", s: "lying on back", lying: 1 },
  { l: "Lying on her side, propped on an elbow", p: "lies on her left side on {surf} facing the camera, propped up on her left elbow, her right hand resting on her hip", s: "lying on side", lying: 1 },
  { l: "Lying on her stomach, looking back", p: "lies on her stomach on {surf}, propped on her elbows, looking back over her shoulder", s: "lying on stomach, looking back", lying: 1 },
  { l: "On her back, knees bent, legs apart", p: "lies on her back on {surf} with her knees bent and her legs spread wide apart, feet flat", s: "on back, legs spread" },
  { l: "On all fours, looking back", p: "is on all fours on {surf}, back arched, looking back at the camera over her shoulder", s: "on all fours, looking back", lying: 1 },
];
/* places: p phrase, s short, surf surface, objs clutter, out outdoor */
const PLACES = [
  { l: "Bedroom", p: "in her bedroom", s: "bedroom", surf: "the unmade bed", objs: "a wrinkled grey duvet, a phone charger cable on the nightstand, a laundry basket with clothes and a half-open closet" },
  { l: "Bathroom", p: "in her bathroom", s: "bathroom", surf: "the edge of the bathtub", objs: "a toothbrush in a cup, a hand soap bottle, a grey towel on a hook and white tiles with slightly dirty grout" },
  { l: "Shower", p: "in the shower", s: "shower", surf: "the shower floor", objs: "wet glass with water running down it, shampoo bottles on a shelf and steam in the air" },
  { l: "Kitchen", p: "in her kitchen", s: "home kitchen", surf: "the kitchen counter", objs: "a dish rack with plates, a toaster, a half-empty coffee mug and a window with half-open blinds" },
  { l: "Living room couch", p: "in her living room", s: "living room", surf: "the couch", objs: "a creased throw blanket, a remote control, a coffee table with a glass and a phone on it, and a floor lamp" },
  { l: "Hotel room", p: "in a hotel room", s: "hotel room", surf: "the hotel bed", objs: "crisp white sheets, an open suitcase on the floor, a key card on the desk and heavy curtains" },
  { l: "Hallway mirror", p: "in the hallway of her apartment", s: "apartment hallway", surf: "the floor", objs: "shoes by the door, a coat on a hook, a tote bag on the floor and a full-length mirror leaning on the wall" },
  { l: "Walk-in closet", p: "in her walk-in closet", s: "walk-in closet", surf: "the carpet", objs: "clothes on hangers, shoe boxes, a pile of tried-on outfits on the floor and a tall mirror" },
  { l: "Laundry room", p: "in the laundry room", s: "laundry room", surf: "the washing machine", objs: "a washing machine, a detergent bottle, a basket of crumpled clothes and a drying rack" },
  { l: "Balcony", p: "on her apartment balcony", s: "balcony", surf: "a folding chair", objs: "a metal railing, potted plants, a folding chair and other buildings in the background", out: 1 },
  { l: "Backyard garden", p: "in a back garden", s: "back garden", surf: "the grass", objs: "uneven grass, a garden hose, a plastic chair and a wooden fence", out: 1 },
  { l: "Swimming pool", p: "by a swimming pool", s: "poolside", surf: "a pool lounger", objs: "blue water, wet tiles, a towel on a lounger and a pair of flip-flops", out: 1 },
  { l: "Beach", p: "on a beach", s: "beach", surf: "a beach towel on the sand", objs: "footprints in the sand, a beach bag, a water bottle and waves in the background", out: 1 },
  { l: "Lake dock", p: "on a wooden dock at a lake", s: "lake dock", surf: "the wooden dock", objs: "weathered planks, calm water, a towel and pine trees on the far shore", out: 1 },
  { l: "Forest clearing", p: "in a forest clearing", s: "forest", surf: "a blanket on the ground", objs: "tall trees, ferns, fallen leaves and a backpack on the ground", out: 1 },
  { l: "Rooftop", p: "on a city rooftop", s: "city rooftop", surf: "a low concrete ledge", objs: "air-conditioning units, gravel, a low wall and the city skyline behind", out: 1 },
  { l: "Inside a car", p: "in the driver's seat of a parked car", s: "inside a car", surf: "the car seat", objs: "a seatbelt, a phone mount on the dash, a takeaway cup in the holder and a parking lot through the window" },
  { l: "Gym locker room", p: "in a gym locker room", s: "gym locker room", surf: "the wooden bench", objs: "metal lockers, a gym bag, a water bottle and a towel on the bench" },
  { l: "Home office", p: "at her desk in a home office", s: "home office", surf: "the desk chair", objs: "a laptop, tangled cables, sticky notes and a mug with a spoon in it" },
  { l: "Hot tub", p: "in an outdoor hot tub", s: "hot tub", surf: "the edge of the hot tub", objs: "bubbling water, steam, a wooden deck and two drinks on the rim", out: 1 },
];
/* lights: p sentence ({P}=She/He/They, {o}=her/his/their), s short */
const LIGHTS = [
  { l: "Window daylight from the left", p: "Soft daylight comes from a window on the left: the left side of {o} body is brighter, the right side and the far corner of the room fall into soft shadow.", s: "soft window light from the left" },
  { l: "Window daylight from the right", p: "Soft daylight comes from a window on the right: the right side of {o} body is brighter, the left side and the far corner of the room fall into soft shadow.", s: "soft window light from the right" },
  { l: "Grey overcast window light", p: "The only light is grey overcast daylight from a large window on the left: that side of {o} body is brighter, the other side falls into soft shadow, and white surfaces look slightly grey-blue in the shade.", s: "grey overcast window light" },
  { l: "Ceiling lamp, flat", p: "The light comes from a single ceiling lamp, flat and slightly yellow, with soft shadows under {o} chin and arms.", s: "flat ceiling lamp light" },
  { l: "Bedside lamp from the right (warm)", p: "The only light is a warm tungsten lamp just out of frame on the right, lighting {o} face and chest from the side; the left side of {o} body and the corners of the room fall into soft warm shadow.", s: "warm lamp light from the right, dark room" },
  { l: "Bedside lamp from the left (warm)", p: "The only light is a warm tungsten lamp just out of frame on the left, lighting {o} face and chest from the side; the right side of {o} body and the corners of the room fall into soft warm shadow.", s: "warm lamp light from the left, dark room" },
  { l: "Phone flash in a dim room", p: "The room is dim and the phone flash is on: hard, flat, direct light on {o} skin with a slight shine on the forehead and nose, a sharp dark shadow on the wall behind, and the corners of the room falling into darkness.", s: "direct phone flash, dark room" },
  { l: "Bathroom vanity bulbs", p: "The light comes from the vanity bulbs above the mirror: even, warm light on {o} face and shoulders, with soft shadows below the chin and darker corners behind.", s: "bathroom vanity light" },
  { l: "Hard midday sun overhead", p: "Hard midday sun from directly overhead puts bright highlights on {o} forehead, nose and shoulders and hard shadows under the chin and across the chest.", s: "hard midday sun" },
  { l: "Low warm sun from the side", p: "Low warm sun comes from the left, lighting that side of {o} body in orange light and throwing long soft shadows to the right.", s: "low warm sun from the side" },
  { l: "Sun behind (backlit)", p: "The low sun is behind {o}: a warm rim of light on the hair and shoulders, the face in soft shade, and a little lens flare at the edge of the frame.", s: "backlit by low sun" },
  { l: "Open shade outdoors", p: "{P} is in open shade: soft, even light on the skin with no hard shadows, and a brighter, sunlit background.", s: "open shade, soft light" },
  { l: "TV glow at night", p: "The only light is the flickering blue glow of a TV on the left; the right side of {o} body is almost black and the picture is grainy.", s: "blue TV glow, dark room" },
  { l: "Neon sign glow", p: "A pink neon sign on the left washes that side of {o} body in pink light; the other side falls into deep shadow.", s: "pink neon glow from one side" },
  { l: "Candles", p: "The only light is a few candles on the right: warm, flickering light on {o} face and chest and deep shadows everywhere else.", s: "candlelight" },
];
const TOPV = [["covered", "Covered"], ["cleavage", "Cleavage"], ["braless", "No bra under top"], ["sheer", "See-through top"], ["wet", "Wet top"], ["bare", "Topless"]];
const BOTV = [["covered", "Covered"], ["tight", "Tight (camel toe)"], ["sheer", "See-through"], ["wet", "Wet"], ["bare", "Bottomless"]];
const MANV = [["clothed", "Clothed"], ["shirtless", "Shirtless"], ["underwear", "Underwear only"], ["nude", "Nude"]];
const WORDS = { anat: { breasts: "breasts", nipples: "nipples", vulva: "vulva", labia: "labia", butt: "butt", penis: "penis" }, slang: { breasts: "tits", nipples: "nipples", vulva: "pussy", labia: "pussy lips", butt: "ass", penis: "cock" } };
const TARGETS = [["krea", "Krea 2"], ["moss", "MOSS"], ["zimg", "Z-Image"]];

/* sizes */
const CUPS = [[150, "A"], [250, "B"], [350, "C"], [450, "D"], [550, "DD"], [700, "DDD / F"], [850, "G"], [1000, "H"], [1200, "I"], [1400, "J"], [1700, "K"], [2000, "L"], [2400, "M"], [2800, "N"], [3200, "O"], [3700, "P+"]];
const cupOf = cc => CUPS.reduce((b, c) => Math.abs(c[0] - cc) < Math.abs(b[0] - cc) ? c : b)[1];
const BSZ = [[180, "very small", "Tiny"], [300, "small", "Small"], [420, "medium-sized", "Medium"], [560, "full", "Full"], [750, "large", "Large"], [1000, "very large", "Very large"], [1400, "huge", "Huge"], [2000, "enormous", "Enormous"], [3000, "gigantic", "Gigantic"], [1e9, "humongous", "Humongous"]];
const HSZ = [[34, "narrow", "Small"], [38, "average-width", "Medium"], [42, "full", "Big"], [46, "wide", "Very big"], [50, "very wide", "Huge"], [56, "huge", "Enormous"], [62, "enormous", "Gigantic"], [1e9, "humongous", "Humongous"]];
const szOf = (T, v) => T.find(r => v <= r[0]);
const HOUR = ["", "a slight hourglass shape", "a clear hourglass shape with a narrow waist and wider hips", "a dramatic hourglass shape with a very narrow waist and wide, strongly curved hips", "an exaggerated, dramatically big hourglass shape with a tiny waist and very large hips that curve out sharply"];
const HOURL = ["None", "Slight", "Clear", "Dramatic", "Exaggerated"];

/* ============================== phones and cameras ============================== */
/* look: how photos from it typically look (what image models pick up). body: how the phone itself looks when it is visible (mirror shots). */
const IPHONE_LOOK = {
  pro48: "sharp 48 MP detail, Apple's natural HDR with soft highlight roll-off, true-to-life slightly warm skin tones",
  base48: "crisp 48 MP detail, Apple's natural HDR, warm true-to-life skin tones",
  mid12: "12 MP detail, Smart HDR with slightly lifted shadows, warm skin tones, light sharpening",
  old12: "12 MP image with softer detail, mild over-sharpening and some noise in the shadows",
  old: "older phone image: soft detail, noisy shadows, easily blown highlights, slightly yellow white balance",
};
const PHONES = [
  ["iPhone", [
    { n: "iPhone 17 Pro Max", look: IPHONE_LOOK.pro48, body: "a large iPhone 17 Pro Max with a full-width camera plateau across the top of the back and three lenses", colors: ["cosmic orange", "deep blue", "silver"] },
    { n: "iPhone 17 Pro", look: IPHONE_LOOK.pro48, body: "an iPhone 17 Pro with a full-width camera plateau across the top of the back and three lenses", colors: ["cosmic orange", "deep blue", "silver"] },
    { n: "iPhone Air", look: IPHONE_LOOK.base48, body: "a very thin iPhone Air with a single-lens camera plateau across the top of the back", colors: ["sky blue", "light gold", "cloud white", "space black"] },
    { n: "iPhone 17", look: IPHONE_LOOK.base48, body: "an iPhone 17 with a two-lens camera bump", colors: ["lavender", "sage", "mist blue", "white", "black"] },
    { n: "iPhone 16 Pro Max", look: IPHONE_LOOK.pro48, body: "a large iPhone 16 Pro Max with a square camera bump holding three lenses in a triangle", colors: ["desert titanium", "natural titanium", "white titanium", "black titanium"] },
    { n: "iPhone 16 Pro", look: IPHONE_LOOK.pro48, body: "an iPhone 16 Pro with a square camera bump holding three lenses in a triangle", colors: ["desert titanium", "natural titanium", "white titanium", "black titanium"] },
    { n: "iPhone 16", look: IPHONE_LOOK.base48, body: "an iPhone 16 with two lenses stacked vertically in a pill-shaped camera bump", colors: ["ultramarine", "teal", "pink", "white", "black"] },
    { n: "iPhone 15 Pro Max", look: IPHONE_LOOK.pro48, body: "a large iPhone 15 Pro Max with a square camera bump holding three lenses in a triangle", colors: ["natural titanium", "blue titanium", "white titanium", "black titanium"] },
    { n: "iPhone 15 Pro", look: IPHONE_LOOK.pro48, body: "an iPhone 15 Pro with a square camera bump holding three lenses in a triangle", colors: ["natural titanium", "blue titanium", "white titanium", "black titanium"] },
    { n: "iPhone 15", look: IPHONE_LOOK.base48, body: "an iPhone 15 with two diagonal lenses in a square camera bump", colors: ["pink", "yellow", "green", "blue", "black"] },
    { n: "iPhone 14 Pro Max", look: IPHONE_LOOK.pro48, body: "a large iPhone 14 Pro Max with a big square camera bump holding three lenses", colors: ["deep purple", "gold", "silver", "space black"] },
    { n: "iPhone 14", look: IPHONE_LOOK.mid12, body: "an iPhone 14 with two diagonal lenses in a square camera bump", colors: ["blue", "purple", "midnight", "starlight", "red"] },
    { n: "iPhone 13 Pro", look: IPHONE_LOOK.mid12, body: "an iPhone 13 Pro with a square camera bump holding three lenses", colors: ["sierra blue", "graphite", "gold", "silver"] },
    { n: "iPhone 13", look: IPHONE_LOOK.mid12, body: "an iPhone 13 with two diagonal lenses in a square camera bump", colors: ["pink", "blue", "midnight", "starlight"] },
    { n: "iPhone 12", look: IPHONE_LOOK.mid12, body: "an iPhone 12 with flat sides and two lenses stacked vertically in a square bump", colors: ["blue", "white", "black", "purple"] },
    { n: "iPhone 11", look: IPHONE_LOOK.old12, body: "an iPhone 11 with two lenses in a square camera bump", colors: ["purple", "white", "black", "green", "yellow"] },
    { n: "iPhone XR", look: IPHONE_LOOK.old12, body: "an iPhone XR with a single lens", colors: ["coral", "blue", "white", "black", "red"] },
    { n: "iPhone SE (2022)", look: IPHONE_LOOK.old12, body: "a small iPhone SE with a home button and a single lens", colors: ["midnight", "starlight", "red"] },
    { n: "iPhone 8", look: IPHONE_LOOK.old, body: "an iPhone 8 with a home button and a single lens", colors: ["silver", "gold", "space grey"] },
    { n: "iPhone 6s", look: IPHONE_LOOK.old, body: "an old iPhone 6s with a home button and a single lens", colors: ["rose gold", "silver", "space grey"] },
  ]],
  ["Samsung Galaxy", [
    { n: "Samsung Galaxy S25 Ultra", look: "sharp 200 MP detail, Samsung's bright punchy colours, strong sharpening and slightly smoothed skin", body: "a Samsung Galaxy S25 Ultra with squared corners and a vertical row of separate camera lenses with no camera bump", colors: ["titanium silverblue", "titanium black", "titanium gray", "titanium whitesilver"] },
    { n: "Samsung Galaxy S25", look: "50 MP detail, Samsung's bright saturated colours and crisp sharpening", body: "a Samsung Galaxy S25 with three separate camera lenses in a vertical row", colors: ["icyblue", "navy", "mint", "silver shadow"] },
    { n: "Samsung Galaxy S24 Ultra", look: "sharp 200 MP detail, punchy saturated colours, bright exposure, strong sharpening", body: "a Samsung Galaxy S24 Ultra with squared corners and a vertical row of separate camera lenses", colors: ["titanium black", "titanium gray", "titanium violet", "titanium yellow"] },
    { n: "Samsung Galaxy S24", look: "50 MP detail, Samsung's bright saturated colours and crisp sharpening", body: "a Samsung Galaxy S24 with three separate camera lenses in a vertical row", colors: ["onyx black", "marble grey", "cobalt violet", "amber yellow"] },
    { n: "Samsung Galaxy S23 Ultra", look: "200 MP detail, punchy colours, bright HDR, smoothed skin in low light", body: "a Samsung Galaxy S23 Ultra with a vertical row of separate camera lenses", colors: ["phantom black", "green", "cream", "lavender"] },
    { n: "Samsung Galaxy S22", look: "50 MP detail, saturated colours, strong sharpening", body: "a Samsung Galaxy S22 with a camera housing that wraps into the frame", colors: ["phantom black", "phantom white", "green", "pink gold"] },
    { n: "Samsung Galaxy S21", look: "12 MP detail, vivid colours, heavy sharpening, smoothed skin", body: "a Samsung Galaxy S21 with a contour-cut camera housing", colors: ["phantom violet", "phantom grey", "phantom white"] },
    { n: "Samsung Galaxy Z Flip6", look: "50 MP detail, Samsung's bright colours", body: "a folded Samsung Galaxy Z Flip6 with a small cover screen and two lenses", colors: ["blue", "silver shadow", "mint", "yellow"] },
    { n: "Samsung Galaxy A55", look: "mid-range phone image: decent detail, bright saturated colours, noticeable processing and noise in dim light", body: "a Samsung Galaxy A55 with three separate lenses in a vertical row", colors: ["awesome navy", "awesome iceblue", "awesome lilac"] },
    { n: "Samsung Galaxy A15", look: "budget phone image: soft detail, over-processed colours, noisy shadows, blown highlights", body: "a Samsung Galaxy A15 with three separate lenses in a vertical row", colors: ["blue black", "light blue", "yellow"] },
  ]],
  ["Google Pixel", [
    { n: "Google Pixel 10 Pro", look: "Pixel's contrasty HDR+ look, deep shadows, slightly cool true-to-life colours, crisp detail", body: "a Google Pixel 10 Pro with a horizontal pill-shaped camera bar", colors: ["obsidian", "porcelain", "moonstone", "jade"] },
    { n: "Google Pixel 9 Pro", look: "Pixel's contrasty HDR+ look, deep shadows, slightly cool colours, crisp detail", body: "a Google Pixel 9 Pro with a horizontal pill-shaped camera bar", colors: ["obsidian", "porcelain", "hazel", "rose quartz"] },
    { n: "Google Pixel 8", look: "Pixel HDR+ look with deep shadows and slightly cool colours", body: "a Google Pixel 8 with a horizontal camera bar across the back", colors: ["obsidian", "hazel", "rose"] },
    { n: "Google Pixel 7a", look: "Pixel HDR+ look, contrasty, a little soft in dim light", body: "a Google Pixel 7a with a horizontal camera bar across the back", colors: ["charcoal", "snow", "sea"] },
  ]],
  ["Other phones", [
    { n: "OnePlus 12", look: "bright, slightly warm, crisp phone image", body: "a OnePlus 12 with a large round camera island", colors: ["flowy emerald", "silky black"] },
    { n: "Xiaomi 14 Ultra", look: "contrasty, film-like colours, very sharp detail", body: "a Xiaomi 14 Ultra with a huge round camera island", colors: ["black", "white"] },
    { n: "an Android phone", look: "ordinary Android phone image", body: "a generic Android phone", colors: ["black"] },
  ]],
  ["Cameras", [
    { n: "an early-2000s point-and-shoot digital camera", look: "low-resolution compact digital camera look, harsh on-camera flash, slightly blue white balance", cam: 1 },
    { n: "a disposable film camera", look: "35 mm film grain, slightly faded colours, soft focus, light leaks at the edges", cam: 1 },
    { n: "a DSLR with a 35 mm lens", look: "high-resolution DSLR image, natural colours, shallow depth of field", cam: 1 },
    { n: "a laptop webcam", look: "low-resolution webcam image, soft focus, noisy shadows, washed-out colours", cam: 1 },
  ]],
];
const PHONE_LIST = PHONES.flatMap(([g, l]) => l.map(p => Object.assign(p, { group: g })));
const phoneOf = name => PHONE_LIST.find(p => p.n === name) || PHONE_LIST[0];
const LENSES = [["Main (rear) camera", "main"], ["Front (selfie) camera", "front"], ["Ultra-wide", "ultra"], ["Zoom / telephoto", "tele"]];
const CASES = ["no case", "a clear case", "a black silicone case", "a pastel silicone case", "a glittery case", "a brown leather case", "a clear case with a MagSafe wallet"];

/* ============================== 3D model options ============================== */
const STYLE3D = {
  // the look added to every prompt of that style
  stylized: "single object, a 3D game asset render, stylized but detailed like a high-end animated film prop, chunky friendly proportions, rich saturated colours, clean painted textures, soft studio lighting, centered, whole object fully in frame, plain light grey background, no text, no people",
  realistic: "single object, a photorealistic product render like a 3D scan, true-to-life proportions, physically based materials with real texture detail, soft even studio lighting, centered, whole object fully in frame, plain light grey background, no text, no people",
  lowpoly: "single object, a clean low-poly 3D game asset, flat colours, simple readable shapes, soft studio lighting, centered, whole object fully in frame, plain light grey background, no text, no people",
  clay: "single object, a clay sculpt 3D render, matte grey clay material, soft studio lighting, centered, whole object fully in frame, plain light grey background, no text, no people",
};
const STYLE3D_PEOPLE = {
  realistic: "photorealistic full-body 3D character reference, true-to-life proportions and skin, physically based materials",
  stylized: "stylized 3D animated-film character, appealing slightly exaggerated proportions, clean painted textures",
  lowpoly: "clean low-poly 3D game character, simple readable shapes, flat colours",
  clay: "clay sculpt 3D character, matte grey clay material",
};
const POSES3D = [["Relaxed A-pose (best for rigging)", "stands in a relaxed A-pose, arms held about 30 degrees away from the body, palms facing the thighs, feet shoulder-width apart"], ["T-pose", "stands in a T-pose, arms straight out to the sides at shoulder height, feet shoulder-width apart"], ["Natural standing", "stands naturally with her weight on both feet, arms relaxed and slightly away from the body"]];
const VIEWS3D = [["Front view", "front view"], ["Three-quarter view", "three-quarter front view"], ["Side view", "side view"], ["Back view", "back view"]];
const MATERIALS3D = ["wood", "weathered wood", "painted wood", "steel", "rusty iron", "brass", "aluminium", "chrome", "glass", "ceramic", "porcelain", "concrete", "stone", "marble", "brick", "leather", "canvas", "burlap", "cotton fabric", "wool", "rubber", "plastic", "glossy plastic", "paper", "cardboard", "rope", "gold", "copper"];
const CONDITIONS3D = ["brand new", "clean and used", "worn and scuffed", "old and weathered", "rusty", "battered and dented", "dusty"];


/* ============================== state ============================== */
const newWoman = () => ({ id: uid(), type: "woman", name: "", trigger: "", hideFace: false, age: 27, ageCues: true, look: "white", skin: "fair", hairColor: "dark brown", hairLen: "long", hairStyle: "straight", eyes: "brown", faceShape: "oval", faceExtra: [], makeup: "no makeup", expr: "a relaxed half smile", heightCm: 165, weightKg: 60, build: "curvy", waist: "narrow", waistIn: 27, hourglass: 2, cc: 550, breastShape: "natural, teardrop-shaped", areolaSize: "medium-sized", areolaColor: "light-brown", nipples: "slightly raised nipples", hips: 40, buttShape: "round", thighs: "soft", belly: "soft", skinDetail: ["visible skin pores", "a few small moles"], pubic: "a small trimmed triangle", tattoos: "", piercings: [], nails: "", jewelry: "", topV: "covered", botV: "covered", top: "a faded grey cotton t-shirt", bottom: "black cotton shorts", extras: "", bodyNote: "", faceNote: "", detail: true, pose: 0, poseCustom: "", off: { waistIn: true } });
const newMan = () => ({ id: uid(), type: "man", name: "", trigger: "", hideFace: false, age: 32, ageCues: true, look: "white", skin: "light", mHair: "short dark hair", eyes: "brown", beard: "light stubble", expr: "a relaxed half smile", heightCm: 180, weightKg: 80, mBuild: "athletic", mBodyHair: "light chest hair", tattoos: "", manV: "clothed", outfit: "a plain black t-shirt and jeans", penisState: "flaccid", penisSize: "average-sized", bodyNote: "", pose: 0, poseCustom: "", off: {} });
const DEFAULT = () => ({
  v: 2, ts: 0,
  build: { subjects: [newWoman()], interact: O.interact[0], interactCustom: "", place: 0, placeCustom: "", objsCustom: "", time: "in the morning", weather: "", light: 0, lightCustom: "", camWho: "other", camAngle: "at eye level", framing: "framed from the knees up", device: "casual iPhone photo", phone: "iPhone 16 Pro", lens: "auto", phoneColor: "", phoneCase: "a clear case", phoneHold: "chest", armVis: false, flaws: ["slightly underexposed"], numbers: true, wording: "anat", extraText: "", off: {} },
  target: "krea", ai: null, manual: {}, idea: "", active: 0,
  mode: "photo",
  m3: { kind: "woman", women: [newWoman(), Object.assign(newWoman(), { hairColor: "honey blonde", heightCm: 170 })], man: newMan(), active: 0, style: "stylized", pose3: 0, view: "front view", neutral: true, seed: "", target: "pic", obj: newObj() },
  keys: [], sel: { model: "", keyId: "" },
  credit: { amount: 0, next: "2026-01-01", manual: null }, org: null, ledger: [],
  chars: [], history: [], myOpts: {}, myLooks: [], myScenes: [],
  ui: { theme: "dark", units: { h: "ft", w: "lb", l: "in", s: "m" }, dock: "normal" }
});
function newObj() { return { name: "", what: "", era: "", mats: [], colors: "", cond: "", details: "", h: 1, w: 0.6, d: 0.6, sizeBy: "h", off: {} }; }
let S = DEFAULT();
let HELPER = false;

/* ============================== persistence ============================== */
const LSKEY = "prompt_studio_v2";
let saveT = null;
function save() {
  S.ts = Date.now();
  try { localStorage.setItem(LSKEY, JSON.stringify(S)); } catch (e) { }
  if (HELPER) { clearTimeout(saveT); saveT = setTimeout(() => fetch("/api/state", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(S) }).catch(() => { }), 500); }
}
function merge(base, got) { for (const k of Object.keys(base)) if (got && got[k] !== undefined) base[k] = (base[k] && typeof base[k] === "object" && !Array.isArray(base[k]) && got[k] && typeof got[k] === "object" && !Array.isArray(got[k])) ? merge(base[k], got[k]) : got[k]; return base; }
const HEIGHT_WORD = { "short, about five feet tall": 152, "of average height": 165, "tall, about five foot ten": 178, "very tall, over six feet": 186 };
function migrateSubject(s) {
  const base = s.type === "man" ? newMan() : newWoman();
  const out = Object.assign(base, s);
  if (s.heightCm == null) out.heightCm = HEIGHT_WORD[s.height] || base.heightCm;
  if (!out.off || typeof out.off !== "object") out.off = {};
  delete out.height; return out;
}
async function load() {
  let a = null, b = null;
  try { a = JSON.parse(localStorage.getItem(LSKEY) || "null") || JSON.parse(localStorage.getItem("prompt_studio_v1") || "null"); } catch (e) { }
  if (location.protocol.startsWith("http")) {
    try { const r = await fetch("/api/ping"); HELPER = r.ok && (await r.json()).ok === true; } catch (e) { HELPER = false; }
    if (HELPER) { try { b = await (await fetch("/api/state")).json(); } catch (e) { } }
  }
  const pick = (b && b.ts && (!a || !a.ts || b.ts >= a.ts)) ? b : a;
  S = merge(DEFAULT(), pick || {});
  S.build.subjects = (S.build.subjects || []).map(migrateSubject);
  if (!S.build.subjects.length) S.build.subjects = [newWoman()];
  const W3 = (Array.isArray(S.m3.women) ? S.m3.women : []).filter(Boolean).map(migrateSubject); while (W3.length < 2) W3.push(newWoman()); S.m3.women = W3.slice(0, 2);
  S.m3.man = migrateSubject(Object.assign({ type: "man" }, S.m3.man || {})); S.m3.obj = Object.assign(newObj(), S.m3.obj || {});
  if (!["woman", "women", "man", "object"].includes(S.m3.kind)) S.m3.kind = "woman"; if (S.m3.active > 1 || S.m3.kind !== "women") S.m3.active = 0;
  if (!["photo", "3d"].includes(S.mode)) S.mode = "photo";
  S.chars = (S.chars || []).map(c => Object.assign(c, { data: migrateSubject(c.data) }));
  if (S.active >= S.build.subjects.length) S.active = 0;
  rollPeriod();
}

/* ============================== adults-only guard ============================== */
const MINOR = /\b(teen(?:s|age|aged|ager|agers)?|child(?:ren|like|ish)?|kid(?:s|dy)?|loli(?:ta|con)?|shota|(?:a|as a|is a) minor|minors|under[- ]?age(?:d)?|pre[- ]?teen(?:s)?|school[- ]?(?:girl|boy|kid)s?|jail[- ]?bait|toddler|infant|little (?:girl|boy)|young (?:girl|boy)|barely legal|baby[- ]?faced?|(?:[0-9]|1[0-7])[- ]?(?:years?[- ]?old|yrs?[- ]?old|y\/?o))\b/gi;
function guard(text) { const hits = []; const out = String(text || "").replace(MINOR, m => { hits.push(m); return ""; }).replace(/ {2,}/g, " ").replace(/ ,/g, ","); return { out, hits }; }

/* ============================== prompt composer ============================== */
const PR = { woman: { S: "She", s: "she", o: "her", n: "woman" }, man: { S: "He", s: "he", o: "his", n: "man" } };
function ageCue(a, P) {
  if (a < 28) return "";
  if (a < 36) return `${P.S} has faint smile lines at the corners of ${P.o} eyes.`;
  if (a < 45) return `${P.S} has visible smile lines and faint crow's feet.`;
  if (a < 58) return `${P.S} has crow's feet, fine lines on ${P.o} forehead and slightly looser skin on the neck.`;
  if (a < 70) return `${P.S} has deep smile lines, wrinkles on ${P.o} forehead, a few age spots and grey strands in ${P.o} hair.`;
  return `${P.S} has an elderly face with deep wrinkles, thin grey hair and age spots.`;
}
const cupArt = c => /^[AEFHILMNORSX]\b/.test(c) ? "an " : "a ";
const adultAge = s => Math.max(18, Math.round(Number(s.age) || 18));
const on = (s, k) => !(s.off && s.off[k]);
const noun = s => `${adultAge(s)}-year-old ${adultAge(s) < 25 ? "adult " : ""}${on(s, "look") && s.look ? s.look + " " : ""}${PR[s.type].n}`;
function heightText(s, B) {
  const cm = Number(s.heightCm) || 165, f = s.type === "man" ? 13 : 0;
  const w = cm < 150 + f ? "petite" : cm < 158 + f ? "short" : cm < 170 + f ? "of average height" : cm < 180 + f ? "tall" : "very tall";
  const [ft, inch] = cmToFtIn(cm), fi = inch ? `${ft} foot ${inch}` : `${ft} feet`;
  return B.numbers ? `${w} at ${fi} (${Math.round(cm)} cm)` : w;
}
function weightText(s, B) {
  const kg = Number(s.weightKg) || 60, bmi = kg / Math.pow((Number(s.heightCm) || 165) / 100, 2);
  return B.numbers ? `weighing about ${Math.round(kg)} kg (${Math.round(kg * 2.20462)} lb)` : (bmi < 18.5 ? "very light" : bmi < 25 ? "" : bmi < 30 ? "heavy-set" : "heavy");
}
function womanParts(s, B) {
  const P = PR.woman, W = WORDS[B.wording] || WORDS.anat, out = {}, hide = s.hideFace && s.trigger;
  if (!hide) {
    const feats = list([...(on(s, "faceExtra") ? s.faceExtra || [] : []), on(s, "eyes") && s.eyes && `${s.eyes} eyes`]);
    const hair = on(s, "hair") ? [s.hairLen, s.hairStyle, s.hairColor].filter(Boolean).join(" ") : "";
    const face = on(s, "faceShape") && s.faceShape ? an(s.faceShape) + " face" : "a natural face";
    out.face = [(feats || hair || on(s, "faceShape")) ? `She has ${face}${feats ? " with " + feats : ""}${hair ? ", and " + hair + " hair" : ""}.` : "", s.ageCues ? ageCue(adultAge(s), P) : "", on(s, "makeup") && s.makeup ? `She wears ${s.makeup}.` : "", on(s, "expr") && s.expr ? `Her expression is ${s.expr}.` : "", s.faceNote ? s.faceNote.replace(/\.?$/, ".") : ""].filter(Boolean).join(" ");
  }
  const hg = on(s, "hourglass") ? HOUR[s.hourglass | 0] : "";
  const bodyBits = [on(s, "height") && heightText(s, B), on(s, "weight") && weightText(s, B)].filter(Boolean);
  const shape = [on(s, "build") && s.build && `${an(s.build)} build`, on(s, "waist") && s.waist && !((s.hourglass | 0) >= 2 && hg) && `${an(s.waist)} waist`, on(s, "waistIn") && B.numbers && s.waistIn && `a ${s.waistIn}-inch waist`, hg].filter(Boolean);
  out.body = (bodyBits.length || shape.length) ? `She is ${bodyBits.length ? bodyBits.join(", ") : "an adult woman"}${shape.length ? ", with " + list(shape) : ""}.` : "";
  if (s.bodyNote) out.body += " " + s.bodyNote.replace(/\.?$/, ".");
  const bs = szOf(BSZ, s.cc), hs = szOf(HSZ, s.hips);
  out.breasts = on(s, "breasts") ? `She has ${bs[1]}${on(s, "breastShape") && s.breastShape ? ", " + s.breastShape : ""} ${W.breasts}${B.numbers ? `, with a volume of approximately ${Number(s.cc).toLocaleString("en-US")} cc per breast (about ${cupArt(cupOf(s.cc))}${cupOf(s.cc).replace(" / ", " or ")} cup)` : ""}.` : "";
  const lower = [on(s, "butt") && s.buttShape && `${an(s.buttShape)} ${W.butt}`, on(s, "thighs") && s.thighs && `${s.thighs} thighs`, on(s, "belly") && s.belly && `${an(s.belly)} belly`].filter(Boolean);
  out.hips = on(s, "hips") ? `Her hips are ${hs[1]}${B.numbers ? `, about ${s.hips} inches around` : ""}${lower.length ? ", with " + list(lower) : ""}.` : (lower.length ? `She has ${list(lower)}.` : "");
  out.skin = [on(s, "skin") && s.skin && `fair`, on(s, "skinDetail") && (s.skinDetail || []).length].some(Boolean) ? `Her skin is ${on(s, "skin") && s.skin ? s.skin : "natural"}${on(s, "skinDetail") && (s.skinDetail || []).length ? ", with " + list(s.skinDetail) : ""}.` : "";
  out.marks = [on(s, "tattoos") && s.tattoos && `She has ${s.tattoos.replace(/\.$/, "")}.`, on(s, "piercings") && (s.piercings || []).length && `She has ${list(s.piercings)}.`, on(s, "nails") && s.nails && `She has ${s.nails}.`, on(s, "jewelry") && s.jewelry && `She wears ${s.jewelry.replace(/\.$/, "")}.`].filter(Boolean).join(" ");
  const top = s.top || "a thin white cotton tank top", bot = s.bottom || "thin grey cotton panties", c = [];
  const areola = on(s, "areolas") ? `${[s.areolaSize, s.areolaColor].filter(Boolean).join(" ")} areolas with small bumps and fine wrinkles${s.nipples ? ", and " + s.nipples : ""}` : "natural nipples";
  const pub = on(s, "pubic") ? (({ "completely shaved": "completely shaved skin above it", "short stubble": "short pubic stubble above it", "naturally trimmed": "naturally trimmed pubic hair", "a full natural bush": "a full natural bush of pubic hair" })[s.pubic] || (s.pubic ? s.pubic + " of pubic hair" : "natural pubic hair")) : "";
  const vul = `natural, slightly uneven ${W.labia} with slightly darker skin and fine creases${pub ? ", and " + pub : ""}`;
  if (s.topV === "bare" && s.botV === "bare") {
    c.push(`She is completely naked.`);
    if (s.detail) c.push(`Her ${W.breasts} are fully visible, with ${areola}.`, `Her ${W.vulva} is visible between her thighs: ${vul}.`);
  } else {
    if (s.topV === "covered" && s.botV === "covered") c.push(`She wears ${top} and ${bot}.`);
    else if (s.topV === "covered") c.push(`She wears ${top}.`);
    if (s.topV === "cleavage") c.push(`She wears ${top}, cut low so deep cleavage shows.`);
    if (s.topV === "braless") c.push(`She wears ${top} with no bra underneath; the thin fabric clings and the shape of her ${W.nipples} shows clearly through it.`);
    if (s.topV === "sheer") c.push(`She wears ${top} made of sheer, see-through fabric with no bra underneath, so her ${W.breasts} and ${W.nipples} are visible through it.`);
    if (s.topV === "wet") c.push(`She wears ${top}, soaking wet and clinging to her skin with no bra underneath; the wet fabric has turned see-through and her ${W.breasts} and ${W.nipples} show through it.`);
    if (s.topV === "bare") c.push(`She is topless${s.detail ? `: her ${W.breasts} are fully visible, with ${areola}` : ""}.`);
    if (s.botV === "covered" && s.topV !== "covered") c.push(`${s.topV === "bare" ? "Below, she wears" : "She also wears"} ${bot}.`);
    if (s.botV === "tight") c.push(`She wears ${bot}, tight and thin, pulled snug between her legs so the outline of her ${W.labia} shows as a camel toe.`);
    if (s.botV === "sheer") c.push(`She wears ${bot} made of sheer, see-through fabric, with her ${W.vulva} faintly visible through it.`);
    if (s.botV === "wet") c.push(`She wears ${bot}, soaking wet and clinging, the wet fabric see-through over her ${W.vulva}.`);
    if (s.botV === "bare") c.push(`She is naked from the waist down${s.detail ? `: her ${W.vulva} is visible between her thighs, with ${vul}` : ""}.`);
  }
  if (on(s, "extras") && s.extras) c.push(`She also has ${s.extras.replace(/\.$/, "")}.`);
  out.cloth = c.join(" ");
  const t = [];
  if (!hide && on(s, "hair")) t.push([s.hairLen, (s.hairStyle || "").replace(/^tied in |^in /, ""), s.hairColor, "hair"].filter(Boolean).join(" "));
  t.push(on(s, "height") && B.numbers && `${Math.round(s.heightCm)} cm tall`, on(s, "build") && `${s.build} build`, hg && HOURL[s.hourglass].toLowerCase() + " hourglass figure", on(s, "breasts") && `${bs[1]} ${/implants/.test(s.breastShape) ? "round" : "natural"} ${W.breasts}`, on(s, "hips") && `${hs[1]} hips`, on(s, "butt") && `${s.buttShape} ${W.butt}`, on(s, "skin") && `${s.skin} skin`, ...(on(s, "skinDetail") ? (s.skinDetail || []).slice(0, 2) : []));
  if (on(s, "tattoos") && s.tattoos) t.push(s.tattoos.replace(/^an? /, "").split(/,| and /)[0]);
  if (s.topV === "bare" && s.botV === "bare") t.push("completely naked");
  else {
    const tp = top.replace(/^an? /, ""), bt = bot.replace(/^an? /, "");
    t.push({ covered: `plain unprinted ${tp}`, cleavage: `low-cut plain ${tp}, deep cleavage`, braless: `thin plain ${tp}, no bra, ${W.nipples} showing through`, sheer: `sheer see-through ${tp}, no bra`, wet: `soaking wet see-through ${tp}, no bra`, bare: "topless" }[s.topV]);
    t.push({ covered: `plain ${bt}`, tight: `tight thin ${bt}, camel toe`, sheer: `sheer see-through ${bt}`, wet: `wet see-through ${bt}`, bare: `bottomless, ${W.vulva} visible` }[s.botV]);
  }
  out.tags = t.filter(Boolean);
  return out;
}
function manParts(s, B) {
  const P = PR.man, W = WORDS[B.wording] || WORDS.anat, out = {}, hide = s.hideFace && s.trigger;
  if (!hide) out.face = [on(s, "hair") || on(s, "eyes") || on(s, "beard") ? `He has ${[on(s, "hair") && s.mHair, on(s, "eyes") && s.eyes && s.eyes + " eyes"].filter(Boolean).join(", ") || "a natural face"}${on(s, "beard") && s.beard ? ` and is ${/^a /.test(s.beard) ? "wearing " + s.beard : s.beard === "light stubble" ? "unshaven with light stubble" : s.beard}` : ""}.` : "", s.ageCues ? ageCue(adultAge(s), P) : "", on(s, "expr") && s.expr ? `His expression is ${s.expr}.` : ""].filter(Boolean).join(" ");
  const bits = [on(s, "height") && heightText(s, B), on(s, "weight") && weightText(s, B)].filter(Boolean);
  out.body = `He is ${bits.length ? bits.join(", ") : "an adult man"}${on(s, "build") ? `, with ${an(s.mBuild || "average")} build` : ""}${on(s, "bodyHair") && s.mBodyHair ? ` and ${s.mBodyHair}` : ""}. ${on(s, "skin") && s.skin ? `His skin is ${s.skin}, with visible pores.` : ""}${s.bodyNote ? " " + s.bodyNote.replace(/\.?$/, ".") : ""}`.trim();
  out.marks = on(s, "tattoos") && s.tattoos ? `He has ${s.tattoos.replace(/\.$/, "")}.` : "";
  const fit = s.outfit || "a plain t-shirt and jeans";
  out.cloth = { clothed: `He wears ${fit}.`, shirtless: `He is shirtless, wearing only ${fit.replace(/^.*? and /, "")}.`, underwear: `He wears only plain boxer briefs.`, nude: `He is completely naked, his ${s.penisSize} ${s.penisState} ${W.penis} visible.` }[s.manV];
  out.tags = [!hide && on(s, "hair") && s.mHair, !hide && on(s, "beard") && s.beard, on(s, "build") && `${s.mBuild} build`, { clothed: `plain unprinted ${fit.replace(/^an? /, "")}`, shirtless: "shirtless", underwear: "boxer briefs only", nude: "completely naked" }[s.manV]].filter(Boolean);
  return out;
}
const placeOf = B => B.placeCustom ? { l: "custom", p: B.placeCustom, s: B.placeCustom.replace(/^(in|on|at|by) (her |his |the |an? )?/, ""), surf: "the bed", objs: "", out: /beach|garden|outdoor|park|street|pool|forest|roof|balcony|yard|field/i.test(B.placeCustom) ? 1 : 0 } : PLACES[B.place] || PLACES[0];
const poseOf = (s, B) => { const pl = placeOf(B); if (s.poseCustom) return { p: s.poseCustom.replace(/\.$/, ""), s: s.poseCustom.replace(/\.$/, ""), lying: /\b(lies|lying|on all fours|on (her|his) (back|side|stomach))\b/i.test(s.poseCustom) && !/legs (spread|apart)/i.test(s.poseCustom) }; const p = POSES[s.pose] || POSES[0]; const sx = s.type === "man" ? t => t.replace(/\bher\b/g, "his").replace(/\bshe\b/g, "he") : t => t; return { p: sx(p.p.replace("{surf}", pl.surf)), s: sx(p.s), lying: !!p.lying }; };
function compose() {
  const B = S.build, subs = B.subjects, ai = S.ai || {}, two = subs.length > 1, bo = k => !(B.off && B.off[k]);
  const pl = Object.assign({}, placeOf(B)); if (two) pl.p = pl.p.replace(/\bher\b/, "the").replace("in the bedroom", "in a bedroom"); else if (subs[0].type === "man") pl.p = pl.p.replace(/\bher\b/, "his");
  const P = two ? { S: "They", s: "they", o: "their" } : PR[subs[0].type];
  const parts = subs.map(s => s.type === "woman" ? womanParts(s, B) : manParts(s, B));
  const trig = subs.map(s => (s.trigger || "").trim()).filter(Boolean).join(", ");
  const time = bo("time") && B.time ? " " + B.time : "";
  const where = bo("place") ? " " + pl.p : "";
  let opener, lying, poseShort;
  if (!two) {
    const s = subs[0], po = poseOf(s, B); lying = po.lying; poseShort = po.s;
    const who = (s.hideFace && s.trigger) ? `A ${PR[s.type].n}` : `One ${noun(s)}`;
    opener = `${who}, alone in the photo${where}${time}, ${ai.pose ? ai.pose.replace(/^(she|he)\s+/i, "").replace(/\.$/, "") : po.p}.`;
  } else {
    const kinds = subs.map(s => s.type); const grp = kinds[0] === kinds[1] ? `Two adult ${kinds[0] === "woman" ? "women" : "men"}` : "An adult woman and an adult man";
    const act = (B.interactCustom || B.interact || O.interact[0]).replace("{surf}", pl.surf).replace(/\.$/, "");
    lying = /\blie\b|lying/.test(act); poseShort = act;
    opener = `${grp}, the only people in the photo${where}${time}, ${ai.pose ? ai.pose.replace(/^they\s+/i, "").replace(/\.$/, "") : act}.`;
  }
  const subjText = subs.map((s, i) => { const p = parts[i]; const lead = two ? `The ${PR[s.type].n} on the ${i ? "right" : "left"} is ${(s.hideFace && s.trigger) ? "an adult" : "a " + noun(s)}.` : ""; return [lead, p.face, p.body, p.breasts, p.hips, p.skin, p.marks, p.cloth].filter(Boolean).join(" "); }).join(" ");
  const objs = B.objsCustom || pl.objs;
  let setting = ai.setting || [bo("objs") && objs && `Around ${P.o === "their" ? "them" : P.o === "his" ? "him" : "her"}: ${objs}.`, bo("weather") && B.weather && (pl.out ? `The weather is ${B.weather}.` : `Outside the window it is ${B.weather}.`)].filter(Boolean).join(" ");
  const L = LIGHTS[B.light] || LIGHTS[0];
  let light = bo("light") ? (ai.light || (B.lightCustom ? B.lightCustom.replace(/\.?$/, ".") : L.p.replace(/\{P\}/g, P.S).replace(/\{o\}/g, P.o))) : "";
  if (two && !ai.light && !B.lightCustom) light = light.replace(/their (body|face|chin|forehead)\b/g, (m, w) => "their " + ({ body: "bodies", face: "faces", chin: "chins", forehead: "foreheads" })[w]).replace("They is", "They are");
  const cam = cameraText(B, P, two);
  const camera = bo("camera") ? (ai.camera || `${[cam.who, B.camAngle, two ? (B.framing || "").replace("the face", "their faces") : B.framing].filter(Boolean).join(", ")}. ${cam.look}${(B.flaws || []).length ? ", " + B.flaws.join(", ") : ""}, ordinary unedited snapshot.`) : "Ordinary unedited snapshot.";
  const extra = (B.extraText || "").trim();
  const body = [opener, subjText, extra && extra.replace(/\.?$/, "."), setting, light, camera].filter(Boolean).join(" ");
  const sentences = `${trig ? trig + ", " : ""}amateur photo. ${body}`;
  const mt = [trig, "amateur phone photo"];
  subs.forEach((s, i) => { mt.push(`${two ? (i ? "right: " : "left: ") : ""}${(s.hideFace && s.trigger) ? PR[s.type].n : `${adultAge(s)} year old ${on(s, "look") ? s.look || "" : ""} ${PR[s.type].n}`.replace(/  +/g, " ")}`, ...parts[i].tags); });
  mt.push(poseShort, bo("place") && pl.s, bo("time") && B.time && B.time.replace(/^(in the|at) /, ""), bo("weather") && B.weather && (pl.out ? B.weather.split(",")[0] : ""), bo("light") && (B.lightCustom ? B.lightCustom.replace(/\.$/, "") : L.s), { mirror: "mirror selfie", selfie: "selfie", other: "", timer: "" }[B.camWho], ...(bo("camera") ? cam.tags : []), "candid");
  const moss = mt.filter(Boolean).join(", ");
  return { krea: sentences, zimg: sentences, moss, lying, two };
}

/* ---------- camera: phone model, lens, and the phone itself when it shows ---------- */
const art = n => /^(an? |the )/i.test(n) ? n : (/^(iPhone|[aeiou])/i.test(n) ? "an " : "a ") + n;
const LENS_TXT = { main: "main rear camera", front: "front selfie camera", ultra: "0.5x ultra-wide camera", tele: "telephoto zoom camera" };
const LENS_LOOK = { main: "", front: ", with the softer detail and slight wide-angle stretch of a front camera", ultra: ", with ultra-wide stretching toward the edges of the frame", tele: ", with a compressed background and natural face proportions" };
const HOLD = { chest: "at chest height, {o} face fully visible beside it", face: "up in front of {o} face, hiding part of it", low: "low at {o} hip, {o} whole face visible", high: "raised high above {o} head, angled down" };
function lensOf(B) { return B.lens && B.lens !== "auto" ? B.lens : B.camWho === "selfie" ? "front" : "main"; }
function phoneBody(B, ph) {
  if (ph.cam) return ph.n;
  const color = B.phoneColor || ph.colors[0]; const cs = B.phoneCase || "no case";
  return `${ph.body.replace(ph.n, ph.n + (color ? " in " + color : ""))}${cs === "no case" ? ", with no case" : ", in " + cs}`;
}
function cameraText(B, P, two) {
  const ph = B.phone ? phoneOf(B.phone) : null, lens = lensOf(B), tags = [];
  let who;
  if (B.camWho === "mirror") {
    let hold = (HOLD[B.phoneHold] || HOLD.chest).replace(/\{o\}/g, two ? "their" : P.o); if (two) hold = hold.replace(/face/g, "faces").replace("head", "heads");
    const thing = ph ? phoneBody(B, ph) : "a smartphone in a clear case";
    who = `Mirror selfie: ${two ? "one of them holds" : P.s + " holds"} ${thing} ${hold}, and the back of the phone${ph && !ph.cam ? " with its camera lenses" : ""} is clearly visible in the mirror`;
    if (ph) tags.push(ph.cam ? ph.n.replace(/^an? /, "") : `${ph.n} visible in mirror`, B.phoneColor && !ph.cam ? B.phoneColor + " phone" : "");
  } else if (B.camWho === "selfie") who = `Selfie taken at arm's length${B.armVis ? `, ${two ? "one outstretched arm" : P.o + " outstretched arm"} holding the phone partly visible at the edge of the frame` : ""}`;
  else who = { other: "Photo taken by someone else", timer: "Photo taken with the phone propped up on a timer" }[B.camWho] || "Photo taken by someone else";
  let look;
  if (!ph) look = cap(B.device || "casual phone photo");
  else if (ph.cam) look = `Photo taken with ${ph.n}: ${ph.look}`;
  else { look = `Shot on the ${LENS_TXT[lens]} of ${art(ph.n)}: ${ph.look}${LENS_LOOK[lens]}`; tags.push(`shot on ${ph.n}`, lens === "main" ? "" : LENS_TXT[lens].replace(/ camera$/, "")); }
  return { who, look, tags: tags.filter(Boolean) };
}

/* ============================== 3D model prompts ============================== */
const slug = t => (String(t || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40)) || "prop";
const NEUTRAL = "a calm neutral expression with the mouth closed, looking straight ahead";
const m3subs = () => ({ woman: [S.m3.women[0]], women: S.m3.women.slice(0, 2), man: [S.m3.man], object: [] })[S.m3.kind] || [S.m3.women[0]];
function person3d(s, i) {
  const M = S.m3, B = S.build, P = PR[s.type];
  const p = s.type === "woman" ? womanParts(s, B) : manParts(s, B);
  let face = p.face || "";
  if (M.neutral) face = face.replace(/(Her|His) expression is [^.]*\./, "").trim() + ` ${P.S} has ${NEUTRAL}.`;
  const pose = (POSES3D[M.pose3] || POSES3D[0])[1].replace(/\bher\b/g, P.o === "her" ? "her" : "his");
  const view = M.view || "front view";
  const lead = `${cap(STYLE3D_PEOPLE[M.style] || STYLE3D_PEOPLE.stylized)}: one ${noun(s)}, ${view}. ${P.S} ${pose}.`;
  const desc = [lead, face, p.body, p.breasts, p.hips, p.skin, p.marks, p.cloth].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  const frame = `The whole body is in frame from the top of the head to the soles of the feet, nothing cropped, no props, no other people.`;
  const name = slug(s.name || `${s.type}_${i + 1}`);
  const hM = Math.round((Number(s.heightCm) || (s.type === "man" ? 180 : 165))) / 100;
  return { name, desc: desc + " " + frame, pic: `${desc} ${frame} Soft even studio lighting with no harsh shadows, plain light grey background, centered, no text.`.replace(/\s+/g, " "), h: hM, by: "h" };
}
function object3d() {
  const M = S.m3, o = M.obj, ob = k => !(o.off && o.off[k]);
  const name = (o.name || "").trim(), core = (o.what || "").trim() || (name ? art(name) : "");
  if (!core) return null;
  const h = +o.h || 1, w = +o.w || 0.5, d = +o.d || 0.5, mx = Math.max(h, w, d), mn = Math.min(h, w, d);
  const shape = h > 2.2 * Math.max(w, d) ? "tall and narrow" : Math.max(w, d) > 2.2 * h ? "long and low" : Math.abs(w - d) < 0.25 * Math.max(w, d) && Math.abs(h - w) < 0.3 * mx ? "compact and chunky" : "";
  const cm = v => v >= 1 ? `${+v.toFixed(2)} m` : `${Math.round(v * 100)} cm`;
  const size = ob("size") ? `about ${cm(h)} tall, ${cm(w)} wide and ${cm(d)} ${d > 1.5 * w ? "long" : "deep"}${shape ? ", " + shape : ""}` : "";
  const bits = [core, ob("era") && o.era && (/(style|era|period)$/i.test(o.era) ? o.era : o.era + " style"), ob("mats") && (o.mats || []).length && "made of " + list(o.mats), ob("colors") && o.colors && o.colors, ob("cond") && o.cond, ob("details") && o.details && o.details.replace(/\.$/, ""), size, "no logos"].filter(Boolean);
  const desc = bits.join(", ");
  const by = o.sizeBy || "h"; const val = by === "w" ? w : by === "fit" ? mx : h;
  return { name: slug(name || core.replace(/^(an?|the) /i, "").split(/[ ,]/).slice(0, 3).join(" ")), desc, pic: `${desc}. ${STYLE3D[M.style] || STYLE3D.stylized}`, h: +val.toFixed(3), by, thin: mn < 0.03 || mn / mx < 0.04 };
}
function compose3d() {
  const M = S.m3, items = M.kind === "object" ? [object3d()].filter(Boolean) : m3subs().map(person3d);
  const seed = String(M.seed || "").trim();
  const json = items.map(it => "  " + JSON.stringify(Object.assign({ name: it.name, prompt: it.desc }, /^\d+$/.test(seed) ? { seed: +seed } : {}))).join(",\n");
  const pic = items.map((it, i) => (items.length > 1 ? `[${it.name}]\n` : "") + it.pic).join("\n\n");
  return { pic, json: items.length ? `[\n${json}\n]` : "", items };
}


/* ============================== output dock ============================== */
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { }
  const a = el("textarea", { readonly: true, style: { position: "fixed", top: "0", left: "0", opacity: "0", width: "1px", height: "1px" } }); a.value = t; document.body.append(a); a.select(); a.setSelectionRange(0, t.length);
  let ok = false; try { ok = document.execCommand("copy"); } catch (e) { } a.remove(); return ok;
}
const TARGET_SIZE = { krea: ["1080 × 1920", "1920 × 1080"], zimg: ["1024 × 1440", "1440 × 1024"], moss: ["9:16", "16:9"] };
const is3d = () => S.mode === "3d";
const SUBS = () => is3d() ? m3subs() : S.build.subjects;
const ACT = () => is3d() ? (S.m3.active || 0) : S.active;
const curSub = () => { const l = SUBS(); return l[ACT()] || l[0]; };
const tkey = () => is3d() ? "3d_" + S.m3.target : S.target;
const T3 = [["pic", "Picture prompt"], ["json", "List (JSON)"]];
function currentText() { const k = tkey(); if (S.manual[k] != null) return S.manual[k]; return is3d() ? guard(compose3d()[S.m3.target] || "").out : guard(compose()[S.target]).out; }
function renderTargets() {
  const box = $("#targets"), list = is3d() ? T3 : TARGETS, cur = is3d() ? S.m3.target : S.target;
  if (box.dataset.mode !== S.mode) { box.innerHTML = ""; list.forEach(([t, l]) => box.append(el("button", { type: "button", "data-t": t, onclick: () => { if (is3d()) S.m3.target = t; else S.target = t; save(); renderOut(); } }, l))); box.dataset.mode = S.mode; box.setAttribute("aria-label", is3d() ? "Output" : "Image model"); }
  $$("#targets button").forEach(b => { b.classList.toggle("on", b.dataset.t === cur); b.setAttribute("aria-pressed", b.dataset.t === cur ? "true" : "false"); });
  $$("#modes button").forEach(b => { b.classList.toggle("on", b.dataset.m === S.mode); b.setAttribute("aria-pressed", b.dataset.m === S.mode ? "true" : "false"); });
  $("#btnAI").hidden = is3d(); $("#copyLbl").textContent = is3d() && S.m3.target !== "pic" ? "Copy" : "Copy prompt";
}
function renderOut3d() {
  if (!T3.some(([t]) => t === S.m3.target)) S.m3.target = "pic";
  renderTargets(); const c = compose3d(), M = S.m3, k = tkey(), g = guard(c[M.target] || "");
  const ta = $("#outText"), manual = S.manual[k] != null;
  if (!manual) ta.value = g.out; else if (ta.value !== S.manual[k]) ta.value = S.manual[k];
  const words = ta.value.trim().split(/\s+/).filter(Boolean).length, n = c.items.length;
  $("#wc").textContent = M.target === "pic" ? `${words} words${manual ? " · edited" : ""}` : `${n} ${n === 1 ? "model" : "models"}${manual ? " · edited" : ""}`;
  $("#frame").textContent = "Square 1024 × 1024"; $("#frame").title = "Image-to-3D tools work from one square picture.";
  const w = $("#warns"); w.innerHTML = ""; const add = (cls, t) => w.append(el("div", { class: "note " + cls }, icon(cls === "bad" ? "circle-alert" : cls === "warn" ? "triangle-alert" : "info", 15), el("span", {}, t)));
  if (g.hits.length) add("bad", "Adults only. Removed: " + [...new Set(g.hits)].join(", "));
  if (M.kind === "object" && !n) add("warn", "Type what the object is (or tap a quick object) to get a prompt.");
  if (c.items.some(i => i.thin)) add("bad", "Flat or very thin things (papers, signs, posters) come out badly in image-to-3D tools. Model this one by hand instead.");
  if (M.kind === "women") add("", "Two women make two separate 3D models: one person per picture. Both are in the output.");
  if (M.target === "json") add("", "A plain list of names and prompts, for scripts that make many pictures in one go.");
  $("#aiTag").hidden = true; $("#btnRevert").hidden = !manual;
  updateStage();
}
function renderOut() {
  if (is3d()) return renderOut3d();
  const c = compose(), g = guard(c[S.target]);
  renderTargets();
  const ta = $("#outText"), manual = S.manual[S.target] != null;
  if (!manual) ta.value = g.out; else if (ta.value !== S.manual[S.target]) ta.value = S.manual[S.target];
  const words = ta.value.trim().split(/\s+/).filter(Boolean).length;
  $("#wc").textContent = `${words} words${manual ? " · edited" : ""}`;
  const land = c.lying; $("#frame").textContent = `${land ? "Landscape" : "Portrait"} ${TARGET_SIZE[S.target][land ? 1 : 0]}`;
  $("#frame").title = land ? "Lying poses need a wide frame, or extra limbs and a second person appear." : "Standing and sitting poses use a tall frame.";
  const w = $("#warns"); w.innerHTML = ""; const add = (cls, t) => w.append(el("div", { class: "note " + cls }, icon(cls === "bad" ? "circle-alert" : "sparkles", 15), el("span", {}, t)));
  if (g.hits.length) add("bad", "Adults only. Removed: " + [...new Set(g.hits)].join(", "));
  if (S.target !== "moss" && words > 300) add("warn", `Long prompt (${words} words). Past ~300 words these models drop details.`);
  if (S.target === "moss" && words > 110) add("warn", "MOSS looked most real with a short list. Switch some details off.");
  if (S.target === "zimg" && c.two) add("warn", "Two people: Z-Image tends to repeat faces. MOSS handles this better.");
  const B = S.build, pl = placeOf(B), Lx = LIGHTS[B.light] || LIGHTS[0];
  if (!B.lightCustom && !S.ai && pl.out && /window|ceiling lamp|tungsten lamp|vanity|TV/.test(Lx.p)) add("warn", "Outdoor place with an indoor light. Pick a sun, shade or night light.");
  if (!B.lightCustom && !S.ai && !pl.out && /midday sun|open shade|low sun is behind/.test(Lx.p)) add("warn", "Indoor place with an outdoor light.");
  $("#aiTag").hidden = !S.ai; $("#btnRevert").hidden = !S.ai && !manual;
  updateStage();
}
function changed(rerender) { S.manual = {}; save(); if (rerender) renderSide(); renderOut(); }

/* ============================== controls ============================== */
const myOpts = k => S.myOpts[k] || (S.myOpts[k] = []);
function eyeBtn(obj, k) {
  if (!k) return null; const offd = obj.off && obj.off[k];
  return el("button", { class: "eye" + (offd ? " is-off" : ""), type: "button", title: offd ? "Left out of the prompt: click to include" : "In the prompt: click to leave out", "aria-pressed": offd ? "true" : "false", onclick: () => { obj.off = obj.off || {}; obj.off[k] = !obj.off[k]; changed(true); } }, icon(offd ? "eye-off" : "eye", 16));
}
function head(label, obj, f, extra) {
  const offd = f.eye && obj.off && obj.off[f.eye];
  return el("div", { class: "fh" + (offd ? " dim" : "") }, el("label", {}, label), el("span", { class: "sp" }), extra || null, eyeBtn(obj, f.eye));
}
function unitSwitch(kind, a, b) {
  const u = S.ui.units[kind];
  return el("div", { class: "units", role: "group" }, [a, b].map(x => el("button", { type: "button", class: u === x ? "on" : "", onclick: () => { S.ui.units[kind] = x; save(); renderSide(); } }, x)));
}
function numField(obj, f) {
  const wrap = el("div", { class: "f num" + (f.wide ? " wide" : "") });
  const kind = f.unit; let unitEl = null, inputs;
  const setV = (v, from) => { v = Math.min(f.max, Math.max(f.min, Number(v))); if (!isFinite(v)) return; obj[f.k] = f.step && f.step >= 1 ? Math.round(v / f.step) * f.step : f.unit === "s" ? Math.round(v * 1000) / 1000 : Math.round(v * 10) / 10; if (from !== "r") rng.value = obj[f.k]; if (from !== "i") paint(); hint.textContent = f.hint ? f.hint(obj[f.k], obj) : ""; changed(); };
  const rng = el("input", { type: "range", min: f.min, max: f.rmax || f.max, step: f.step || 1, value: obj[f.k], "aria-label": f.l, oninput: e => setV(e.target.value, "r") });
  const box = el("div", { class: "nbox" }); const hint = el("div", { class: "hint" }, f.hint ? f.hint(obj[f.k], obj) : "");
  function paint() {
    box.innerHTML = ""; const v = obj[f.k];
    if (kind === "h" && S.ui.units.h === "ft") {
      const [ft, inch] = cmToFtIn(v);
      const a = el("input", { type: "number", inputmode: "numeric", value: ft, min: 3, max: 8, "aria-label": "feet" }), b = el("input", { type: "number", inputmode: "numeric", value: inch, min: 0, max: 11, "aria-label": "inches" });
      const go = () => setV((Number(a.value) * 12 + Number(b.value)) * 2.54, "i"); a.onchange = go; b.onchange = go;
      box.append(a, el("i", {}, "ft"), b, el("i", {}, "in"));
    } else {
      const conv = kind === "s" ? (S.ui.units.s === "ft" ? [3.28084, "ft"] : [1, "m"]) : kind === "h" ? [1, "cm"] : kind === "w" ? (S.ui.units.w === "lb" ? [2.20462, "lb"] : [1, "kg"]) : kind === "l" ? (S.ui.units.l === "cm" ? [2.54, "cm"] : [1, "in"]) : [1, f.suffix || ""];
      const a = el("input", { type: "number", inputmode: "decimal", value: Math.round(v * conv[0] * (kind === "s" ? 100 : 10)) / (kind === "s" ? 100 : 10), step: "any", "aria-label": f.l, onchange: e => setV(Number(e.target.value) / conv[0], "i") });
      box.append(a); if (conv[1]) box.append(el("i", {}, conv[1]));
    }
  }
  paint();
  if (kind === "h") unitEl = unitSwitch("h", "ft", "cm"); if (kind === "w") unitEl = unitSwitch("w", "lb", "kg"); if (kind === "l") unitEl = unitSwitch("l", "in", "cm"); if (kind === "s") unitEl = unitSwitch("s", "m", "ft");
  wrap.append(head(f.l, obj, f), el("div", { class: "nrow" }, box, unitEl), rng, hint);
  if (f.ticks) wrap.append(el("div", { class: "ticks" }, f.ticks.map(t => el("span", { style: { left: ((t[0] - f.min) / ((f.rmax || f.max) - f.min) * 100) + "%" } }, t[1]))));
  return wrap;
}
function segField(obj, f) {
  const wrap = el("div", { class: "f" + (f.wide !== false ? " wide" : "") });
  const opts = [...f.o.map(o => Array.isArray(o) ? o : [o, o]), ...myOpts(f.k).map(v => [v, v, 1])];
  const known = opts.some(o => o[1] === obj[f.k]); const custom = obj["_c_" + f.k] || (!known && obj[f.k] && f.custom !== false);
  const row = el("div", { class: "chips" + (f.compact ? " compact" : "") });
  if (f.none) row.append(el("button", { type: "button", class: "chip" + (!obj[f.k] && !custom ? " on" : ""), onclick: () => { obj[f.k] = ""; obj["_c_" + f.k] = false; changed(true); } }, f.none));
  opts.forEach(([lab, val, mine]) => row.append(el("button", { type: "button", class: "chip" + (obj[f.k] === val && !custom ? " on" : "") + (mine ? " mine" : ""), title: mine ? "Your saved option. Right-click to remove." : "", oncontextmenu: mine ? (e => { e.preventDefault(); S.myOpts[f.k] = myOpts(f.k).filter(x => x !== val); save(); renderSide(); }) : null, onclick: () => { obj[f.k] = val; obj["_c_" + f.k] = false; changed(true); } }, f.short ? f.short(lab) : cap(String(lab)))));
  if (f.custom !== false) row.append(el("button", { type: "button", class: "chip ghost" + (custom ? " on" : ""), onclick: () => { obj["_c_" + f.k] = true; if (known) obj[f.k] = ""; changed(true); setTimeout(() => wrap.querySelector("input")?.focus(), 30); } }, icon("pencil", 14), "Your own"));
  wrap.append(head(f.l, obj, f), row);
  if (custom) {
    const inp = el("input", { type: "text", "aria-label": f.l + ": your own", value: obj[f.k] || "", placeholder: f.ph || "Type exactly what you want", oninput: e => { obj[f.k] = e.target.value; changed(); } });
    wrap.append(el("div", { class: "own" }, inp, el("button", { type: "button", class: "btn sm", title: "Save as a new option for next time", onclick: () => { const v = (obj[f.k] || "").trim(); if (!v) return; if (!myOpts(f.k).includes(v)) myOpts(f.k).push(v); obj["_c_" + f.k] = false; save(); renderSide(); toast("Saved as an option"); } }, icon("bookmark-plus", 15), "Save option")));
  }
  if (f.help) wrap.append(el("div", { class: "hint" }, f.help));
  return wrap;
}
function multiField(obj, f) {
  const wrap = el("div", { class: "f wide" }); const cur = obj[f.k] || (obj[f.k] = []);
  const all = [...new Set([...f.o, ...myOpts(f.k), ...cur])];
  const row = el("div", { class: "chips" });
  all.forEach(o => row.append(el("button", { type: "button", class: "chip" + (cur.includes(o) ? " on" : "") + (!f.o.includes(o) ? " mine" : ""), title: !f.o.includes(o) ? "Your own option. Right-click to remove." : "", oncontextmenu: !f.o.includes(o) ? (e => { e.preventDefault(); S.myOpts[f.k] = myOpts(f.k).filter(x => x !== o); obj[f.k] = cur.filter(x => x !== o); changed(true); }) : null, onclick: () => { const i = cur.indexOf(o); i < 0 ? cur.push(o) : cur.splice(i, 1); changed(true); } }, f.short ? f.short(o) : o)));
  const inp = el("input", { type: "text", "aria-label": f.l + ": add your own", placeholder: "Add your own and press Enter", onkeydown: e => { if (e.key === "Enter" && e.target.value.trim()) { const v = e.target.value.trim(); if (!myOpts(f.k).includes(v)) myOpts(f.k).push(v); if (!cur.includes(v)) cur.push(v); changed(true); } } });
  wrap.append(head(f.l, obj, f), row, el("div", { class: "own" }, inp));
  return wrap;
}
function selField(obj, f) {
  const wrap = el("div", { class: "f" + (f.wide ? " wide" : "") });
  const s = el("select", { "aria-label": f.l, onchange: e => { obj[f.k] = f.num ? Number(e.target.value) : e.target.value; if (f.after) f.after(obj); changed(true); } });
  (f.groups || [[null, f.o]]).forEach(([g, items]) => { const parent = g ? el("optgroup", { label: g }) : s; items.forEach(([lab, val]) => parent.append(el("option", { value: val }, lab))); if (g) s.append(parent); });
  s.value = obj[f.k]; wrap.append(head(f.l, obj, f), s); if (f.help) wrap.append(el("div", { class: "hint" }, f.help)); return wrap;
}
function textField(obj, f) {
  const wrap = el("div", { class: "f" + (f.wide ? " wide" : "") });
  const inp = f.area ? el("textarea", { rows: 2, "aria-label": f.l, placeholder: f.ph || "", oninput: e => { obj[f.k] = e.target.value; changed(); } }, obj[f.k] || "") : el("input", { type: "text", "aria-label": f.l, value: obj[f.k] || "", placeholder: f.ph || "", oninput: e => { obj[f.k] = e.target.value; changed(); }, onchange: () => { if (f.rr) renderSide(); } });
  wrap.append(head(f.l, obj, f), inp); if (f.help) wrap.append(el("div", { class: "hint" }, f.help)); return wrap;
}
function switchField(obj, f) {
  return el("div", { class: "f sw" + (f.wide !== false ? " wide" : "") }, el("label", { class: "switch" }, el("input", Object.assign({ type: "checkbox", onchange: e => { obj[f.k] = e.target.checked; changed(true); } }, obj[f.k] ? { checked: true } : {})), el("span", { class: "track" }), el("span", {}, f.l)), f.help ? el("div", { class: "hint" }, f.help) : null);
}
const FIELD = { num: numField, seg: segField, multi: multiField, sel: selField, text: textField, sw: switchField };
const grid = (obj, defs) => el("div", { class: "grid" }, defs.filter(f => !f.if || f.if(obj)).map(f => FIELD[f.t](obj, f)));

/* ============================== sections ============================== */
const SEC_PHOTO = [
  ["person", "Person", "user-round"], ["face", "Face & hair", "scan-face"], ["body", "Body", "ruler"], ["skin", "Skin & marks", "hand"],
  ["clothes", "Clothing", "shirt"], ["pose", "Pose", "person-standing"], ["scene", "Place & light", "lamp"], ["camera", "Camera", "camera"]];
const SEC_3DP = [...SEC_PHOTO.slice(0, 5), ["setup3", "3D setup", "box", "Setup"]];
const SEC_3DO = [["object", "Object", "box"], ["size", "Real size", "ruler", "Size"], ["setup3", "3D setup", "settings-2", "Setup"]];
const secs = () => !is3d() ? SEC_PHOTO : S.m3.kind === "object" ? SEC_3DO : SEC_3DP;
const short = o => o.replace(/^an? /, "");
const ccHint = v => `${szOf(BSZ, v)[2]} · about ${cupOf(v)} cup · ${Number(v).toLocaleString("en-US")} cc per breast (cup letter depends on band size)`;
const hipHint = v => `${szOf(HSZ, v)[2]} · ${v} in · ${Math.round(v * 2.54)} cm around the hips`;
const htHint = v => `${fmtFt(v)} · ${Math.round(v)} cm`;
const wtHint = (v, s) => { const bmi = v / Math.pow((s.heightCm || 165) / 100, 2); return `${Math.round(v)} kg · ${Math.round(v * 2.20462)} lb · BMI ${bmi.toFixed(1)}`; };
function womanSections(s) {
  return {
    person: [grid(s, [{ k: "age", l: "Age", t: "num", min: 18, max: 99, step: 1, suffix: "years", hint: v => v < 18 ? "Adults only" : `${v} years old`, wide: 1 },
      { k: "look", l: "Look / ethnicity", t: "seg", o: O.look, eye: "look" }, { k: "skin", l: "Skin tone", t: "seg", o: O.skin, eye: "skin" },
      { k: "ageCues", l: "Add age lines that match the age", t: "sw" },
      { k: "trigger", l: "Character LoRA trigger word", t: "text", ph: "optional, e.g. mychar01", rr: 1 },
      { k: "hideFace", l: "LoRA decides the face: leave face, hair and age out", t: "sw", if: o => !!o.trigger, help: "With a character LoRA, describing the face fights the LoRA." }])],
    face: [grid(s, [{ k: "hairColor", l: "Hair colour", t: "seg", o: O.hairColor, eye: "hair" }, { k: "hairLen", l: "Hair length", t: "seg", o: O.hairLen, eye: "hair" }, { k: "hairStyle", l: "Hair style", t: "seg", o: O.hairStyle, eye: "hair" },
      { k: "eyes", l: "Eye colour", t: "seg", o: O.eyes, eye: "eyes" }, { k: "faceShape", l: "Face shape", t: "seg", o: O.faceShape, eye: "faceShape" }, { k: "faceExtra", l: "Face details", t: "multi", o: O.faceExtra, eye: "faceExtra", short },
      { k: "makeup", l: "Makeup", t: "seg", o: O.makeup, eye: "makeup" }, { k: "expr", l: "Expression", t: "seg", o: O.expr, eye: "expr" },
      { k: "faceNote", l: "Anything else about her face", t: "text", wide: 1, ph: "e.g. a small scar through her left eyebrow" }])],
    body: [grid(s, [{ k: "heightCm", l: "Height", t: "num", unit: "h", min: 120, max: 215, step: 0.5, hint: htHint, eye: "height" },
      { k: "weightKg", l: "Weight", t: "num", unit: "w", min: 35, max: 200, step: 0.5, hint: wtHint, eye: "weight" },
      { k: "build", l: "Build", t: "seg", o: O.build, eye: "build" },
      { k: "cc", l: "Breasts, cc per breast", t: "num", min: 50, max: 10000, rmax: 4000, step: 25, hint: ccHint, eye: "breasts", wide: 1, ticks: [[150, "A"], [450, "D"], [850, "G"], [1400, "J"], [2400, "M"], [3700, "P+"]] },
      { k: "breastShape", l: "Breast shape", t: "seg", o: O.breastShape, eye: "breastShape" },
      { k: "areolaSize", l: "Areola size", t: "seg", o: O.areolaSize, eye: "areolas", compact: 1 }, { k: "areolaColor", l: "Areola colour", t: "seg", o: O.areolaColor, eye: "areolas", compact: 1 }, { k: "nipples", l: "Nipples", t: "seg", o: O.nipples, eye: "areolas" },
      { k: "waist", l: "Waist", t: "seg", o: O.waist, eye: "waist", compact: 1 }, { k: "waistIn", l: "Waist, exact", t: "num", unit: "l", min: 18, max: 70, step: 0.5, hint: v => `${v} in · ${Math.round(v * 2.54)} cm`, eye: "waistIn" },
      { k: "hips", l: "Hips, around", t: "num", unit: "l", min: 28, max: 90, rmax: 75, step: 0.5, hint: hipHint, eye: "hips" },
      { k: "hourglass", l: "Hourglass", t: "seg", o: HOURL.map((h, i) => [h, i]), eye: "hourglass", custom: false },
      { k: "buttShape", l: "Booty shape", t: "seg", o: O.buttShape, eye: "butt" }, { k: "thighs", l: "Thighs", t: "seg", o: O.thighs, eye: "thighs", compact: 1 }, { k: "belly", l: "Belly", t: "seg", o: O.belly, eye: "belly" },
      { k: "bodyNote", l: "Anything else about her body", t: "text", wide: 1, ph: "e.g. She has an exaggerated, dramatically big hourglass shape with very large flowing breasts" }])],
    skin: [grid(s, [{ k: "skinDetail", l: "Skin details (these make it look real)", t: "multi", o: O.skinDetail, eye: "skinDetail", short },
      { k: "pubic", l: "Pubic hair", t: "seg", o: O.pubic, eye: "pubic" },
      { k: "tattoos", l: "Tattoos", t: "text", wide: 1, ph: "e.g. a full sleeve of black tattoos on her left arm and a small rose on her hip", eye: "tattoos" },
      { k: "piercings", l: "Piercings", t: "multi", o: O.piercings, eye: "piercings", short }, { k: "nails", l: "Nails", t: "seg", o: O.nails, eye: "nails", none: "Not mentioned" },
      { k: "jewelry", l: "Jewellery", t: "text", wide: 1, ph: "e.g. a thin gold chain and small hoop earrings", eye: "jewelry" }]), tattooQuick(s)],
    clothes: [looksRow(s), grid(s, [{ k: "topV", l: "Top", t: "seg", o: TOPV, custom: false }, { k: "top", l: "Top garment", t: "text", wide: 1, ph: "a thin white cotton tank top", if: o => o.topV !== "bare" },
      { k: "botV", l: "Bottom", t: "seg", o: BOTV, custom: false }, { k: "bottom", l: "Bottom garment", t: "text", wide: 1, ph: "thin grey cotton panties", if: o => o.botV !== "bare" },
      { k: "extras", l: "Extras", t: "text", wide: 1, ph: "e.g. white ankle socks and an unbuttoned flannel shirt", eye: "extras" },
      { k: "detail", l: "Add realistic detail lines for bare parts", t: "sw", if: o => o.topV === "bare" || o.botV === "bare" }])],
  };
}
function manSections(s) {
  return {
    person: [grid(s, [{ k: "age", l: "Age", t: "num", min: 18, max: 99, step: 1, suffix: "years", hint: v => `${v} years old`, wide: 1 }, { k: "look", l: "Look / ethnicity", t: "seg", o: O.look.map(x => x === "Latina" ? "Latino" : x), eye: "look" }, { k: "skin", l: "Skin tone", t: "seg", o: O.skin, eye: "skin" }, { k: "ageCues", l: "Add age lines that match the age", t: "sw" }, { k: "trigger", l: "Character LoRA trigger word", t: "text", ph: "optional", rr: 1 }, { k: "hideFace", l: "LoRA decides the face", t: "sw", if: o => !!o.trigger }])],
    face: [grid(s, [{ k: "mHair", l: "Hair", t: "seg", o: O.mHair, eye: "hair" }, { k: "eyes", l: "Eye colour", t: "seg", o: O.eyes, eye: "eyes" }, { k: "beard", l: "Facial hair", t: "seg", o: O.beard, eye: "beard" }, { k: "expr", l: "Expression", t: "seg", o: O.expr.map(x => x.replace(/\bher\b/g, "his")), eye: "expr" }])],
    body: [grid(s, [{ k: "heightCm", l: "Height", t: "num", unit: "h", min: 140, max: 220, step: 0.5, hint: htHint, eye: "height" }, { k: "weightKg", l: "Weight", t: "num", unit: "w", min: 45, max: 220, step: 0.5, hint: wtHint, eye: "weight" }, { k: "mBuild", l: "Build", t: "seg", o: O.mBuild, eye: "build" }, { k: "mBodyHair", l: "Body hair", t: "seg", o: O.mBodyHair, eye: "bodyHair" }, { k: "bodyNote", l: "Anything else about his body", t: "text", wide: 1 }])],
    skin: [grid(s, [{ k: "tattoos", l: "Tattoos", t: "text", wide: 1, ph: "e.g. a tattoo sleeve on his right arm", eye: "tattoos" }])],
    clothes: [grid(s, [{ k: "manV", l: "Visible", t: "seg", o: MANV, custom: false }, { k: "outfit", l: "Outfit", t: "text", wide: 1, if: o => o.manV === "clothed" || o.manV === "shirtless" }, { k: "penisState", l: "State", t: "seg", o: O.penisState, custom: false, if: o => o.manV === "nude" }, { k: "penisSize", l: "Size", t: "seg", o: O.penisSize, if: o => o.manV === "nude" }])],
  };
}
function tattooQuick(s) {
  return el("div", { class: "quick" }, el("div", { class: "fh" }, el("label", {}, "Quick add tattoo")), el("div", { class: "chips" }, O.tattooAdd.map(t => el("button", { type: "button", class: "chip ghost", onclick: () => { s.tattoos = s.tattoos ? s.tattoos.replace(/\.$/, "") + " and " + t : t; changed(true); } }, icon("plus", 13), t.replace(/^an? /, "")))));
}
const LOOKS = { Casual: { topV: "covered", botV: "covered", top: "a faded grey cotton t-shirt", bottom: "black cotton shorts" }, Tease: { topV: "braless", botV: "tight", top: "a thin white cotton tank top", bottom: "thin grey cotton panties" }, "Wet shirt": { topV: "wet", botV: "covered", top: "a white cotton t-shirt", bottom: "denim shorts" }, Lingerie: { topV: "cleavage", botV: "covered", top: "a black lace bra", bottom: "a matching black lace thong" }, Bikini: { topV: "cleavage", botV: "covered", top: "a small triangle bikini top", bottom: "matching bikini bottoms" }, Topless: { topV: "bare", botV: "covered", bottom: "plain cotton panties" }, "Fully nude": { topV: "bare", botV: "bare" } };
function looksRow(s) {
  const row = el("div", { class: "chips" });
  Object.entries(LOOKS).forEach(([n, v]) => row.append(el("button", { type: "button", class: "chip", onclick: () => { Object.assign(s, v); changed(true); } }, n)));
  S.myLooks.forEach((L, i) => row.append(el("button", { type: "button", class: "chip mine", title: "Your saved look. Right-click to delete.", oncontextmenu: e => { e.preventDefault(); if (confirm(`Delete look "${L.name}"?`)) { S.myLooks.splice(i, 1); save(); renderSide(); } }, onclick: () => { Object.assign(s, clone(L.v)); changed(true); } }, L.name)));
  row.append(el("button", { type: "button", class: "chip ghost", onclick: () => { const name = prompt("Name this look:"); if (!name) return; S.myLooks.push({ name, v: { topV: s.topV, botV: s.botV, top: s.top, bottom: s.bottom, extras: s.extras } }); save(); renderSide(); toast("Look saved"); } }, icon("bookmark-plus", 14), "Save this look"));
  return el("div", { class: "quick" }, el("div", { class: "fh" }, el("label", {}, "Looks")), row);
}
function poseSection(s) {
  const B = S.build;
  if (B.subjects.length > 1) return [grid(B, [{ k: "interact", l: "What they are doing together", t: "sel", wide: 1, o: O.interact.map(x => [cap(x.replace("{surf}", "the bed / couch")), x]) }, { k: "interactCustom", l: "Or write your own", t: "text", wide: 1, ph: "e.g. sit on the kitchen counter sharing a slice of pizza" }])];
  const opts = POSES.map((p, i) => [p.l + (p.lying ? "  ·  landscape" : ""), i]);
  return [grid(s, [{ k: "pose", l: "Pose", t: "sel", num: 1, wide: 1, o: opts, help: "Lying poses get a landscape frame automatically (tall frames make extra limbs)." }, { k: "poseCustom", l: "Or write your own pose", t: "text", wide: 1, ph: "e.g. sits on the kitchen counter with one leg pulled up" }])];
}
function sceneSection() {
  const B = S.build;
  const places = [["Indoors", PLACES.map((p, i) => [p.l, i]).filter(([, i]) => !PLACES[i].out)], ["Outdoors", PLACES.map((p, i) => [p.l, i]).filter(([, i]) => PLACES[i].out)]];
  const presets = el("div", { class: "chips" }, S.myScenes.map((P, i) => el("button", { type: "button", class: "chip mine", title: "Right-click to delete", oncontextmenu: e => { e.preventDefault(); if (confirm(`Delete scene "${P.name}"?`)) { S.myScenes.splice(i, 1); save(); renderSide(); } }, onclick: () => { Object.assign(B, clone(P.v)); changed(true); } }, P.name)),
    el("button", { type: "button", class: "chip ghost", onclick: () => { const name = prompt("Name this scene (place, light, time, weather):"); if (!name) return; S.myScenes.push({ name, v: { place: B.place, placeCustom: B.placeCustom, objsCustom: B.objsCustom, time: B.time, weather: B.weather, light: B.light, lightCustom: B.lightCustom } }); save(); renderSide(); toast("Scene saved"); } }, icon("bookmark-plus", 14), "Save this scene"));
  return [el("div", { class: "quick" }, el("div", { class: "fh" }, el("label", {}, "Your scenes")), presets),
    grid(B, [{ k: "place", l: "Place", t: "sel", num: 1, groups: places, eye: "place", wide: 1 }, { k: "placeCustom", l: "Or your own place", t: "text", wide: 1, ph: "e.g. in a small cabin kitchen" },
      { k: "objsCustom", l: "Things around", t: "text", wide: 1, ph: placeOf(B).objs || "three or four ordinary objects", eye: "objs" },
      { k: "time", l: "Time of day", t: "seg", o: O.time, none: "Not mentioned", eye: "time" }, { k: "weather", l: "Weather / conditions", t: "seg", o: O.weather, none: "Not mentioned", eye: "weather" },
      { k: "light", l: "Light source", t: "sel", num: 1, wide: 1, o: LIGHTS.map((L, i) => [L.l, i]), eye: "light", help: "One real light source with a bright side and a shadow side. The 3D figure is lit the same way." },
      { k: "lightCustom", l: "Or describe your own light", t: "text", wide: 1, ph: "e.g. A streetlight through the blinds puts orange stripes across her body; the rest of the room is dark." },
      { k: "extraText", l: "Anything else in the photo", t: "text", area: 1, wide: 1, ph: "e.g. A sleeping cat is curled up at the foot of the bed." }])];
}
function cameraSection() {
  const B = S.build, ph = B.phone ? phoneOf(B.phone) : null, realPhone = !!(ph && !ph.cam), mirror = B.camWho === "mirror";
  const groups = [["", [["Describe the camera myself", ""]]], ...PHONES.map(([g, l]) => [g, l.map(p => [cap(p.n.replace(/^an? /, "")), p.n])])];
  const holds = [["Chest height, face visible", "chest"], ["Covering part of the face", "face"], ["Low at the hip", "low"], ["Held up high", "high"]];
  return [grid(B, [{ k: "camWho", l: "Who takes the photo", t: "seg", o: O.camWho, custom: false, eye: "camera" },
    { k: "phone", l: "Phone or camera", t: "sel", wide: 1, groups, after: o => { o.phoneColor = ""; o._c_phoneColor = false; }, help: ph ? `Photos look like: ${ph.look}.` : "Pick a phone and the prompt copies how its photos look." },
    { k: "lens", l: "Which camera on the phone", t: "seg", o: [["Automatic", "auto"], ...LENSES], custom: false, if: () => realPhone, help: "Automatic uses the front camera for arm's-length selfies and the main camera for everything else." },
    { k: "phoneHold", l: "Phone in the mirror", t: "seg", o: holds, custom: false, if: () => mirror },
    { k: "phoneColor", l: "Phone colour", t: "seg", o: realPhone ? ph.colors : [], if: () => mirror && realPhone, ph: "e.g. matte black" },
    { k: "phoneCase", l: "Phone case", t: "seg", o: CASES, if: () => mirror && realPhone, ph: "e.g. a pink case with a ring holder" },
    { k: "armVis", l: "Show the arm holding the phone", t: "sw", if: () => B.camWho === "selfie" },
    { k: "device", l: "Camera look", t: "seg", o: O.device, if: () => !ph },
    { k: "camAngle", l: "Angle", t: "seg", o: O.camAngle }, { k: "framing", l: "Framing", t: "seg", o: O.framing },
    { k: "flaws", l: "Small camera flaws (they make it look real)", t: "multi", o: O.flaws }, { k: "wording", l: "Words for explicit parts", t: "seg", o: [["Anatomical (breasts, vulva)", "anat"], ["Slang (tits, pussy)", "slang"]], custom: false },
    { k: "numbers", l: "Write exact numbers into the prompt (height, weight, cc, inches)", t: "sw" }])];
}

/* ---------- 3D model sections ---------- */
const QUICK3D = [["Wooden chair", { name: "chair", what: "a simple wooden kitchen chair with four legs and a slatted back", h: 0.9, w: 0.45, d: 0.5 }], ["Barrel", { name: "barrel", what: "an old oak barrel with iron hoops", h: 0.9, w: 0.6, d: 0.6 }], ["Crate", { name: "crate", what: "a wooden shipping crate with slatted sides", h: 0.6, w: 0.8, d: 0.6 }], ["Desk", { name: "desk", what: "a heavy wooden office desk with drawers", h: 0.76, w: 1.4, d: 0.7 }], ["Street lamp", { name: "street_lamp", what: "a cast-iron street lamp post with a glass lantern on top", h: 3.5, w: 0.5, d: 0.5 }], ["Car", { name: "car", what: "a family sedan car with chrome bumpers", h: 1.5, w: 1.8, d: 4.6 }], ["Microscope", { name: "microscope", what: "a brass laboratory microscope", h: 0.35, w: 0.15, d: 0.22 }], ["Tree", { name: "tree", what: "a leafy oak tree with a thick trunk", h: 8, w: 6, d: 6 }]];
const ERAS = ["1800s", "1900s", "1920s", "1930s", "1950s", "1970s", "1990s", "modern", "medieval", "ancient Roman", "futuristic"];
function objectSection() {
  const o = S.m3.obj;
  const quick = el("div", { class: "quick" }, el("div", { class: "fh" }, el("label", {}, "Quick objects")), el("div", { class: "chips" }, QUICK3D.map(([l, v]) => el("button", { type: "button", class: "chip", onclick: () => { Object.assign(o, newObj(), clone(v)); changed(true); } }, l))));
  return [quick, grid(o, [{ k: "name", l: "Short name (the file name)", t: "text", ph: "e.g. crane", rr: 1 },
    { k: "what", l: "What it is", t: "text", area: 1, wide: 1, ph: "e.g. a wooden derrick crane on a timber base with a long boom and a big iron hook on a chain", help: "One object only. Say the shape and the parts you want to see." },
    { k: "era", l: "Period / era", t: "seg", o: ERAS, none: "Not mentioned", eye: "era", compact: 1 },
    { k: "mats", l: "Materials", t: "multi", o: MATERIALS3D, eye: "mats" },
    { k: "colors", l: "Colours", t: "text", wide: 1, ph: "e.g. red painted iron and dark brown wood", eye: "colors" },
    { k: "cond", l: "Condition", t: "seg", o: CONDITIONS3D, none: "Not mentioned", eye: "cond", compact: 1 },
    { k: "details", l: "Anything else", t: "text", wide: 1, ph: "e.g. rope coiled around the base", eye: "details" }])];
}
function sizeSection() {
  const o = S.m3.obj, hint = v => `${+Number(v).toFixed(3)} m · ${Math.round(v * 100)} cm · ${(v * 3.28084).toFixed(2)} ft`;
  return [grid(o, [{ k: "h", l: "Height", t: "num", unit: "s", min: 0.01, max: 60, rmax: 5, step: 0.01, hint, eye: "size" }, { k: "w", l: "Width", t: "num", unit: "s", min: 0.01, max: 60, rmax: 5, step: 0.01, hint },
    { k: "d", l: "Depth (front to back)", t: "num", unit: "s", min: 0.01, max: 60, rmax: 5, step: 0.01, hint },
    { k: "sizeBy", l: "Real size is set by", t: "seg", o: [["Height", "h"], ["Width", "w"], ["Longest side", "fit"]], custom: false, help: "Image-to-3D models come out at a random scale. This is the real size to scale yours to; the orange box on the stage shows it next to a person." }])];
}
function setup3Section() {
  const M = S.m3, people = M.kind !== "object";
  return [grid(M, [{ k: "style", l: "Look of the model", t: "seg", o: [["Animated-film prop", "stylized"], ["Photoreal, like a 3D scan", "realistic"], ["Low-poly game", "lowpoly"], ["Grey clay", "clay"]], custom: false },
    { k: "pose3", l: "Pose", t: "seg", o: POSES3D.map(([l], i) => [l, i]), custom: false, if: () => people, help: "An A-pose rigs best: arms away from the body and legs apart, so arms and legs come out as separate shapes." },
    { k: "view", l: "View", t: "seg", o: VIEWS3D, custom: false, help: "Image-to-3D tools rebuild the back from one picture. A front or three-quarter view works best." },
    { k: "neutral", l: "Neutral face (best for rigging and lip-sync)", t: "sw", if: () => people },
    { k: "seed", l: "Seed (optional)", t: "text", ph: "a number, to repeat the same picture" }])];
}

/* ============================== side panel ============================== */
function renderPeople() {
  const box = $("#people"); box.innerHTML = "";
  if (is3d()) {
    const M = S.m3; box.setAttribute("aria-label", "What to model");
    [["woman", "Woman"], ["women", "Two women"], ["man", "Man"], ["object", "3D object"]].forEach(([k, l]) => box.append(el("button", { type: "button", class: "person" + (M.kind === k ? " on" : ""), "aria-pressed": M.kind === k ? "true" : "false", onclick: () => { M.kind = k; M.active = 0; changed(true); } }, k === "object" ? icon("box", 14) : el("span", { class: "dot " + (k === "man" ? "man" : "woman") }), l)));
    if (M.kind === "women") { box.append(el("span", { class: "psep", "aria-hidden": "true" })); M.women.forEach((w, i) => box.append(el("button", { type: "button", class: "person sub" + (M.active === i ? " on" : ""), "aria-pressed": M.active === i ? "true" : "false", onclick: () => { M.active = i; save(); renderSide(); renderOut(); } }, w.name || `Woman ${i + 1}`, el("small", {}, String(adultAge(w)))))); }
    return;
  }
  box.setAttribute("aria-label", "People in the photo"); const subs = S.build.subjects;
  subs.forEach((s, i) => box.append(el("button", { type: "button", class: "person" + (i === S.active ? " on" : ""), onclick: () => { S.active = i; save(); renderSide(); renderOut(); } },
    el("span", { class: "dot " + s.type }), el("span", {}, s.name || (s.type === "woman" ? "Woman" : "Man")), el("small", {}, String(adultAge(s))),
    subs.length > 1 ? el("span", { class: "x", role: "button", title: "Remove", onclick: e => { e.stopPropagation(); subs.splice(i, 1); S.active = 0; changed(true); } }, icon("x", 14)) : null)));
  if (subs.length < 2) { box.append(el("button", { type: "button", class: "person add", onclick: () => { subs.push(newWoman()); S.active = 1; changed(true); } }, icon("plus", 14), "Woman"), el("button", { type: "button", class: "person add", onclick: () => { subs.push(newMan()); S.active = 1; changed(true); } }, icon("plus", 14), "Man")); }
}
function renderSide() {
  renderPeople(); buildRail();
  const s = curSub(), keepY = scroller().scrollTop; let body;
  if (!is3d()) body = { ...(s.type === "woman" ? womanSections(s) : manSections(s)), pose: poseSection(s), scene: sceneSection(), camera: cameraSection() };
  else if (S.m3.kind === "object") body = { object: objectSection(), size: sizeSection(), setup3: setup3Section() };
  else body = { ...(s.type === "woman" ? womanSections(s) : manSections(s)), setup3: setup3Section() };
  const root = $("#sections"); root.innerHTML = "";
  const tools = !s || (is3d() && S.m3.kind === "object") ? null : el("div", { class: "row tools" }, el("input", { type: "text", value: s.name, placeholder: "Character name", "aria-label": "Character name", oninput: e => { s.name = e.target.value; save(); renderPeople(); } }),
    el("button", { type: "button", class: "btn sm", onclick: () => saveChar(s) }, icon("bookmark-plus", 15), "Save character"), el("button", { type: "button", class: "btn sm", onclick: () => openChars() }, icon("users-round", 15), "Load"));
  secs().forEach(([id, title, ic]) => {
    const tag = ["pose", "scene", "camera"].includes(id) ? "whole photo" : id === "setup3" ? (S.m3.kind === "women" ? "both models" : "") : ["object", "size"].includes(id) ? (S.m3.obj.name || "") : (s.name || (s.type === "woman" ? "woman" : "man"));
    const sec = el("section", { class: "sec", id: "sec-" + id, "aria-labelledby": "h-" + id }, el("h2", { id: "h-" + id }, icon(ic, 18), title, tag ? el("small", {}, tag) : null));
    if (id === "person" && tools) sec.append(tools);
    sec.append(...(body[id] || []));
    root.append(sec);
  });
  scroller().scrollTop = keepY; spy();
}
const scroller = () => getComputedStyle($("#sections")).overflowY === "visible" ? $(".side") : $("#sections");
function spy() {
  const root = scroller(), y = root.scrollTop + 80 - (root === $("#sections") ? 0 : $("#sections").offsetTop), L = secs(); let cur = L[0][0];
  for (const [id] of L) { const n = $("#sec-" + id); if (n && n.offsetTop <= y) cur = id; }
  $$(".rail .nav button").forEach(b => b.classList.toggle("on", b.dataset.s === cur));
}

/* ============================== stage (3D figure) ============================== */
const RIG_OF = ["window_left", "window_right", "overcast", "ceiling", "lamp_right", "lamp_left", "flash", "vanity", "sun", "low_sun", "backlit", "shade", "tv", "neon", "candle"];
const SWATCH = ["#dfe8f5", "#dfe8f5", "#aeb6bf", "#f3e3c2", "#f0a35c", "#f0a35c", "#ffffff", "#f6d29a", "#fff1cf", "#ffb46a", "#ffd29a", "#c9d3dc", "#6f8fd8", "#ff6fae", "#ffab4d"];
let FIG = null;
const manHair = t => /black/.test(t) ? "black" : /blond/.test(t) ? "dark blonde" : /grey|gray|silver/.test(t) ? "grey" : /brown/.test(t) ? "chestnut brown" : "dark brown";
function figState() {
  const obj = is3d() && S.m3.kind === "object"; const s = obj ? S.m3.women[0] : curSub(); if (!s) return null;
  const light = is3d() ? "turntable" : (S.build.lightCustom ? "studio" : RIG_OF[S.build.light] || "studio");
  const o = S.m3.obj, box = obj ? { h: o.h, w: o.w, d: o.d } : null;
  const base = { type: s.type, look: s.look, skin: s.skin, eyes: s.eyes, heightCm: s.heightCm, weightKg: s.weightKg, light, box };
  if (s.type === "man") return Object.assign(base, { build: s.mBuild, mHair: s.mHair, hairColor: manHair(s.mHair || "") });
  return Object.assign(base, { cc: s.cc, hips: s.hips, hourglass: s.hourglass, build: s.build, waist: s.waist, waistIn: s.off && s.off.waistIn ? 0 : s.waistIn, buttShape: s.buttShape, thighs: s.thighs, belly: s.belly, hairColor: s.hairColor, hairLen: s.hairLen, hairStyle: s.hairStyle, breastShape: s.breastShape });
}
function updateStage() {
  const st = figState(), s = curSub(), obj = is3d() && S.m3.kind === "object";
  if (FIG && st) FIG.set(st);
  const r = $("#readouts"); r.innerHTML = ""; const card = (k, v) => r.append(el("div", { class: "ro" }, el("small", {}, k), el("b", {}, v)));
  const len = m => S.ui.units.s === "ft" ? `${(m * 3.28084).toFixed(m < 3 ? 2 : 1)} ft` : m < 1 ? `${Math.round(m * 100)} cm` : `${+m.toFixed(2)} m`;
  if (obj) { const o = S.m3.obj, p = S.m3.women[0]; card("Height", len(+o.h)); card("Width", len(+o.w)); card("Depth", len(+o.d)); card("Person", S.ui.units.h === "ft" ? fmtFt(p.heightCm) : `${Math.round(p.heightCm)} cm`); }
  else if (s) {
    card("Age", `${adultAge(s)}`);
    card("Height", S.ui.units.h === "ft" ? fmtFt(s.heightCm) : `${Math.round(s.heightCm)} cm`);
    card("Weight", S.ui.units.w === "lb" ? `${Math.round(s.weightKg * 2.20462)} lb` : `${Math.round(s.weightKg)} kg`);
    if (s.type === "woman") { card("Bust", `${Number(s.cc).toLocaleString("en-US")} cc · ${cupOf(s.cc)}`); card("Hips", S.ui.units.l === "cm" ? `${Math.round(s.hips * 2.54)} cm` : `${s.hips} in`); }
    else card("Build", cap(s.mBuild || "average"));
  }
  const ls = $("#lightSel"); if (ls) ls.value = S.build.light; $(".lights").hidden = is3d();
  $(".stage").dataset.mood = !is3d() && !S.build.lightCustom && [4, 5, 6, 12, 13, 14].includes(S.build.light) ? "night" : "day";
  $$("#swatches button").forEach(b => b.classList.toggle("on", +b.dataset.i === S.build.light && !S.build.lightCustom));
  $("#manNote").hidden = !obj;
}
function buildStage() {
  const sw = $("#swatches"); sw.innerHTML = "";
  [0, 2, 4, 6, 8, 9, 12, 14].forEach(i => sw.append(el("button", { type: "button", "data-i": i, title: LIGHTS[i].l, "aria-label": LIGHTS[i].l, style: { background: SWATCH[i] }, onclick: () => { S.build.light = i; S.build.lightCustom = ""; changed(true); } })));
  const sel = $("#lightSel"); sel.innerHTML = ""; LIGHTS.forEach((L, i) => sel.append(el("option", { value: i }, L.l)));
  sel.onchange = e => { S.build.light = +e.target.value; S.build.lightCustom = ""; changed(true); };
}
async function startFigure() {
  const st = figState(); const host = $("#figure");
  try { FIG = await mountFigure(host, { state: st || {}, autoRotate: !matchMedia("(prefers-reduced-motion: reduce)").matches }); host.classList.add("ready"); }
  catch (e) { console.error(e); $("#figErr").hidden = false; }
  updateStage();
}

/* ============================== theme ============================== */
function applyTheme() { document.documentElement.dataset.theme = S.ui.theme; $("#themeBtn").innerHTML = ""; $("#themeBtn").append(icon(S.ui.theme === "dark" ? "sun" : "moon", 18)); $("#themeBtn").title = S.ui.theme === "dark" ? "Light mode" : "Dark mode"; }

/* ============================== characters ============================== */
function saveChar(s) { const name = (s.name || "").trim(); if (!name) return toast("Type a character name first"); const data = clone(s); const i = S.chars.findIndex(c => c.name.toLowerCase() === name.toLowerCase()); const rec = { id: i < 0 ? uid() : S.chars[i].id, name, type: s.type, data, t: Date.now() }; i < 0 ? S.chars.push(rec) : S.chars[i] = rec; save(); toast(`Saved "${name}"`); }
function loadChar(c, n) {
  const d = migrateSubject(clone(c.data));
  if (!is3d()) { const keep = S.build.subjects[n]; S.build.subjects[n] = Object.assign(d, { id: keep.id, pose: keep.pose, poseCustom: keep.poseCustom }); S.active = n; }
  else if (d.type === "man") { S.m3.man = d; S.m3.kind = "man"; S.m3.active = 0; }
  else { const i = S.m3.kind === "women" ? n : 0; S.m3.women[i] = d; if (S.m3.kind !== "women") S.m3.kind = "woman"; S.m3.active = i; }
  changed(true);
}
function openChars() {
  const b = $("#charBody"); b.innerHTML = "";
  b.append(el("p", { class: "muted" }, "A character keeps everything: age, face, hair, skin, tattoos, body, measurements. Load it into any scene; only the place, light and pose change."));
  if (!S.chars.length) b.append(el("div", { class: "empty" }, "No characters yet. Fill in a person, type a name and press Save character."));
  S.chars.forEach((c, i) => b.append(el("div", { class: "item" }, el("div", {}, el("b", {}, c.name), el("div", { class: "muted" }, c.type === "woman" ? `${c.data.age} · ${c.data.hairColor} hair · ${Math.round(c.data.heightCm)} cm · ${c.data.cc} cc · ${c.data.hips} in hips` : `${c.data.age} · ${c.data.mBuild}`)), el("span", { class: "sp" }),
    ...(SUBS().length ? SUBS() : [0]).map((_, n, arr) => el("button", { type: "button", class: "btn sm pri", onclick: () => { loadChar(c, n); $("#dlgChars").close(); toast(`Loaded "${c.name}"`); } }, arr.length > 1 ? `Load as person ${n + 1}` : "Load")),
    el("button", { type: "button", class: "btn sm danger", onclick: () => { if (confirm(`Delete character "${c.name}"?`)) { S.chars.splice(i, 1); save(); openChars(); } } }, icon("trash-2", 15)))));
  b.append(el("div", { class: "row", style: { marginTop: "14px" } }, el("button", { type: "button", class: "btn sm", onclick: () => { const blob = new Blob([JSON.stringify({ chars: S.chars }, null, 1)], { type: "application/json" }); el("a", { href: URL.createObjectURL(blob), download: "prompt-studio-characters.json" }).click(); } }, "Export"),
    el("label", { class: "btn sm" }, "Import", el("input", { type: "file", accept: ".json", hidden: true, onchange: async e => { try { const j = JSON.parse(await e.target.files[0].text()); (j.chars || []).forEach(c => { if (c && c.name && c.data && (c.data.age | 0) >= 18) { const k = S.chars.findIndex(x => x.name === c.name); k < 0 ? S.chars.push(c) : S.chars[k] = c; } }); save(); openChars(); toast("Imported"); } catch (err) { toast("That file could not be read"); } } }))));
  if (!$("#dlgChars").open) $("#dlgChars").showModal();
}

/* ============================== history ============================== */
let favOnly = false;
function addHistory(text, src) { if (!text.trim()) return; if (S.history[0] && S.history[0].text === text) return; S.history.unshift({ id: uid(), t: Date.now(), target: is3d() ? "3D " + (T3.find(t => t[0] === S.m3.target) || ["", ""])[1] : S.target, text, src: is3d() ? "3D model" : src, fav: false, snap: is3d() ? null : clone(S.build) }); const favs = S.history.filter(h => h.fav), rest = S.history.filter(h => !h.fav).slice(0, 300); S.history = [...favs, ...rest].sort((a, b) => b.t - a.t); save(); }
function openHist() {
  const b = $("#histBody"); b.innerHTML = ""; const rows = S.history.filter(h => !favOnly || h.fav);
  if (!rows.length) b.append(el("div", { class: "empty" }, favOnly ? "No favorites yet." : "Nothing yet. Every prompt you copy is saved here."));
  rows.forEach(h => b.append(el("div", { class: "item col" }, el("div", { class: "row" }, el("span", { class: "tag" }, (TARGETS.find(t => t[0] === h.target) || ["", h.target])[1]), el("span", { class: "tag" }, h.src || ""), el("span", { class: "muted" }, new Date(h.t).toLocaleString()), el("span", { class: "sp" }),
    el("button", { type: "button", class: "btn sm" + (h.fav ? " on" : ""), onclick: () => { h.fav = !h.fav; save(); openHist(); } }, icon("star", 15), h.fav ? "Favorite" : "Favorite"),
    el("button", { type: "button", class: "btn sm", "aria-label": "Copy", onclick: async () => toast(await copyText(h.text) ? "Copied" : "Could not copy") }, icon("copy", 15)),
    h.snap ? el("button", { type: "button", class: "btn sm pri", onclick: () => { S.build = merge(DEFAULT().build, clone(h.snap)); S.build.subjects = clone(h.snap.subjects).map(migrateSubject); S.active = 0; S.target = h.target; S.ai = null; S.manual = { [h.target]: h.text }; save(); renderSide(); renderOut(); $("#dlgHist").close(); toast("Loaded"); } }, "Reuse") : null,
    el("button", { type: "button", class: "btn sm danger", onclick: () => { S.history = S.history.filter(x => x.id !== h.id); save(); openHist(); } }, icon("trash-2", 15))), el("pre", {}, h.text))));
  $("#histFav").textContent = favOnly ? "Show all" : "Favorites only"; if (!$("#dlgHist").open) $("#dlgHist").showModal();
}

/* ============================== providers and keys ============================== */
const PROV = { anthropic: "Claude", anthropic_admin: "Claude Admin (balance only)", openrouter: "OpenRouter", gemini: "Gemini", openai: "OpenAI", xai: "xAI (Grok)" };
function detect(k) { k = k.trim(); if (/^sk-ant-admin/i.test(k)) return "anthropic_admin"; if (/^sk-ant-/i.test(k)) return "anthropic"; if (/^sk-or-/i.test(k)) return "openrouter"; if (/^AIza/.test(k)) return "gemini"; if (/^xai-/i.test(k)) return "xai"; if (/^sk-/i.test(k)) return "openai"; return ""; }
/* per-million-token prices (USD) for Claude models: [input, output] */
const CLAUDE_PRICE = { "claude-fable-5-2": [8, 40], "claude-mythos-5-2": [8, 40], "claude-fable-5-1": [10, 50], "claude-fable-5": [10, 50], "claude-opus-5-5": [4, 20], "claude-opus-5": [5, 25], "claude-opus-4-8": [5, 25], "claude-opus-4-7": [5, 25], "claude-opus-4-6": [5, 25], "claude-sonnet-5-5": [2, 10], "claude-sonnet-5": [2, 10], "claude-sonnet-4-6": [3, 15], "claude-haiku-5-5": [0.1, 0.5], "claude-haiku-4-5": [1, 5] };
const CLAUDE_FALLBACK_LIST = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2", "claude-opus-5", "claude-sonnet-5"];
const priceOf = id => { const k = Object.keys(CLAUDE_PRICE).filter(p => id === p || id.startsWith(p + "-")).sort((a, b) => b.length - a.length)[0]; return k ? CLAUDE_PRICE[k] : null; };
async function http(url, opt = {}) {
  /* through the local helper when it is running (no browser restrictions), otherwise straight from the page */
  if (HELPER) { const r = await fetch("/api/relay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, method: opt.method || "GET", headers: opt.headers || {}, body: opt.body || null }) }); const j = await r.json(); if (j.error && !j.status) throw new Error(j.error); return { status: j.status, text: j.body }; }
  const r = await fetch(url, { method: opt.method || "GET", headers: opt.headers || {}, body: opt.body || undefined }); return { status: r.status, text: await r.text() };
}
const jparse = t => { try { return JSON.parse(t); } catch (e) { return null; } };
const errMsg = (r, j) => (j && (j.error && (j.error.message || j.error) || j.message)) || (r.text || "").slice(0, 300) || ("HTTP " + r.status);
const aHeaders = k => Object.assign({ "x-api-key": k.key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, HELPER ? {} : { "anthropic-dangerous-direct-browser-access": "true" });
async function fetchModels(k) {
  let out = [];
  if (k.provider === "anthropic") { const r = await http("https://api.anthropic.com/v1/models?limit=100", { headers: aHeaders(k) }); const j = jparse(r.text); if (r.status !== 200) throw new Error(errMsg(r, j)); out = (j.data || []).map(m => ({ id: m.id, name: m.display_name || m.id })); }
  else if (k.provider === "openrouter") { const r = await http("https://openrouter.ai/api/v1/models", { headers: { Authorization: "Bearer " + k.key } }); const j = jparse(r.text); if (r.status !== 200) throw new Error(errMsg(r, j)); out = (j.data || []).map(m => ({ id: m.id, name: m.name || m.id, inP: m.pricing ? Number(m.pricing.prompt) * 1e6 : null, outP: m.pricing ? Number(m.pricing.completion) * 1e6 : null })); }
  else if (k.provider === "gemini") { const r = await http("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": k.key } }); const j = jparse(r.text); if (r.status !== 200) throw new Error(errMsg(r, j)); out = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes("generateContent")).map(m => ({ id: m.name.replace(/^models\//, ""), name: m.displayName || m.name })); }
  else if (k.provider === "openai" || k.provider === "xai") { const base = k.provider === "openai" ? "https://api.openai.com/v1" : "https://api.x.ai/v1"; const r = await http(base + "/models", { headers: { Authorization: "Bearer " + k.key } }); const j = jparse(r.text); if (r.status !== 200) throw new Error(errMsg(r, j)); out = (j.data || []).map(m => ({ id: m.id, name: m.id })).filter(m => k.provider === "xai" || /^(gpt|o\d|chatgpt)/.test(m.id) && !/(audio|realtime|tts|transcribe|image|embedding|moderation|search)/.test(m.id)); }
  out.sort((a, b) => a.name.localeCompare(b.name)); k.models = out; k.modelsAt = Date.now(); return out;
}
function keyLabel(k) { const i = S.keys.indexOf(k) + 1; return `Key ${i} · ${k.label || PROV[k.provider]} · …${k.key.slice(-4)}`; }
function renderKeys() {
  const b = $("#keyList"); b.innerHTML = "";
  if (!S.keys.length) b.append(el("div", { class: "note" }, "No keys yet. The builder works without any key; a key is only needed for 'AI polish' and 'Describe image'."));
  S.keys.forEach((k, i) => {
    const status = el("span", { class: "note" }, k.provider === "anthropic_admin" ? "Used only to read your account's spending for the balance." : k.models && k.models.length ? `${k.models.length} models loaded` : "models not loaded yet");
    b.append(el("div", { class: "keyrow" }, el("div", { class: "row" }, el("b", {}, `Key ${i + 1}`), el("span", { class: "tag" }, PROV[k.provider] || "Unknown"),
      el("input", { type: "text", value: k.label || "", placeholder: "Name this key (optional)", style: "max-width:200px", oninput: e => { k.label = e.target.value; save(); renderModelSel(); } }),
      el("span", { class: "sp" }),
      k.provider !== "anthropic_admin" ? el("button", { class: "btn sm", onclick: async e => { e.target.disabled = true; status.textContent = "Loading models…"; try { await fetchModels(k); status.textContent = `${k.models.length} models loaded`; save(); renderModelSel(); } catch (err) { status.textContent = "Could not load models: " + err.message; } e.target.disabled = false; } }, "Load models") : el("button", { class: "btn sm", onclick: () => syncOrg(true) }, "Sync balance"),
      el("button", { class: "btn sm bad", onclick: () => { if (confirm("Delete this key?")) { S.keys.splice(i, 1); if (S.sel.keyId === k.id) S.sel = { model: "", keyId: "" }; save(); renderKeys(); renderModelSel(); } } }, "Delete")),
      el("div", { class: "row", style: "margin-top:6px" }, (() => { const inp = el("input", { type: "password", value: k.key, style: "flex:1", onchange: e => { const v = e.target.value.trim(); if (!v) return; k.key = v; const p = detect(v); if (p) k.provider = p; save(); renderKeys(); renderModelSel(); } }); const eye = el("button", { class: "btn sm", onclick: () => { inp.type = inp.type === "password" ? "text" : "password"; eye.textContent = inp.type === "password" ? "Show" : "Hide"; } }, "Show"); return [inp, eye]; })(),
        el("select", { style: "max-width:190px", onchange: e => { k.provider = e.target.value; k.models = []; save(); renderKeys(); renderModelSel(); } }, Object.entries(PROV).map(([v, l]) => el("option", Object.assign({ value: v }, k.provider === v ? { selected: true } : {}), l)))),
      el("div", { style: "margin-top:4px" }, status)));
  });
}
$("#btnKeys").onclick = () => { renderKeys(); $("#dlgKeys").showModal(); };
$("#btnAddKey").onclick = async () => {
  const v = $("#newKey").value.trim(), m = $("#keyMsg"); if (!v) return;
  if (S.keys.some(k => k.key === v)) { m.textContent = "That key is already saved."; return; }
  const p = detect(v); const k = { id: uid(), label: "", provider: p || "openrouter", key: v, models: [], modelsAt: 0 };
  S.keys.push(k); $("#newKey").value = ""; save(); renderKeys();
  m.textContent = p ? `Recognised as ${PROV[p]}. ` : "Could not recognise this key type: pick the provider in the dropdown next to it. ";
  if (p === "anthropic_admin") { m.textContent += "Reading your account spending…"; await syncOrg(true); m.textContent = "Admin key saved."; renderKeys(); return; }
  if (p) { m.textContent += "Loading its models…"; try { await fetchModels(k); m.textContent = `Recognised as ${PROV[p]}: ${k.models.length} models ready.`; } catch (err) { m.textContent = `Recognised as ${PROV[p]}, but the model list could not be loaded (${err.message}). A built-in list is used.`; if (p === "anthropic") k.models = CLAUDE_FALLBACK_LIST.map(id => ({ id, name: id })); }
    if (!S.sel.model) { const pref = k.models.find(x => x.id === "claude-opus-5-5") || k.models[0]; if (pref) S.sel = { model: k.provider + "|" + pref.id, keyId: k.id }; }
    save(); renderKeys(); renderModelSel(); }
};
function renderModelSel() {
  const sel = $("#modelSel"); sel.innerHTML = ""; const use = S.keys.filter(k => k.provider !== "anthropic_admin");
  if (!use.length) { sel.append(el("option", { value: "" }, "Add an API key first (button at the top)")); $("#keyChips").innerHTML = ""; return; }
  const byProv = {}; use.forEach(k => { const g = byProv[k.provider] || (byProv[k.provider] = new Map()); (k.models || []).forEach(m => { if (!g.has(m.id)) g.set(m.id, m); }); });
  let found = false;
  for (const [p, map] of Object.entries(byProv)) { const og = el("optgroup", { label: PROV[p] }); if (!map.size) og.append(el("option", { value: "", disabled: true }, "open API keys and press 'Load models'")); [...map.values()].forEach(m => { const pr = p === "anthropic" ? priceOf(m.id) : (m.inP != null ? [m.inP, m.outP] : null); const v = p + "|" + m.id; if (v === S.sel.model) found = true; og.append(el("option", { value: v }, m.name + (pr ? `  ·  $${+pr[0].toFixed(2)} in / $${+pr[1].toFixed(2)} out per million tokens` : ""))); }); sel.append(og); }
  if (!found) { const first = sel.querySelector("option:not([disabled])"); S.sel.model = first ? first.value : ""; }
  sel.value = S.sel.model; renderKeyChips();
}
function renderKeyChips() {
  const box = $("#keyChips"); box.innerHTML = ""; const [p, id] = (S.sel.model || "|").split("|");
  const can = S.keys.filter(k => k.provider === p && (k.models || []).some(m => m.id === id));
  if (!can.some(k => k.id === S.sel.keyId)) S.sel.keyId = can[0] ? can[0].id : "";
  can.forEach(k => box.append(el("span", { class: "chip" + (k.id === S.sel.keyId ? " on" : ""), title: "Use this key for the selected model", onclick: () => { S.sel.keyId = k.id; save(); renderKeyChips(); } }, keyLabel(k))));
  if (p === "anthropic" && /opus/.test(id)) box.append(el("span", { class: "note", style: "align-self:center" }, "Opus always runs at medium effort."));
}
$("#modelSel").onchange = e => { S.sel.model = e.target.value; save(); renderKeyChips(); };

/* ============================== the AI call ============================== */
const SYSTEM = `You are the scene writer inside "Prompt Studio", a tool that builds text prompts for photorealistic text-to-image models (Krea 2, Z-Image Turbo and MOSS-Image). The goal of every prompt is one thing: an image that looks like a real, ordinary photograph taken by a real person, not like AI art or a studio shoot.

YOUR ROLE
The tool itself writes everything about the people: age, face, hair, body, skin, tattoos, clothing and what is or is not covered. You never write, repeat, change or comment on any of that. You write only the scene around them, in four parts: pose, setting, light and camera. The tool then joins your four parts with its own description of the people.

HOW THESE IMAGE MODELS READ TEXT
They read plain language the way a caption describes a finished photo. Concrete, visible facts work. Abstract or flattering language gets ignored or pushes the image toward a glossy, artificial look.

WHAT YOU RECEIVE
A JSON brief with a "mode" field.
- mode "scene": the builder's current choices (who is in the photo as a neutral summary, place, time, weather, light, camera, current pose) and optionally the user's free-text "idea". Treat the idea as the direction to follow; where the idea is silent, keep the builder's choices.
- mode "describe_image": an attached photo to turn into a prompt.

WHAT YOU RETURN
Only one JSON object. No markdown, no code fences, no text before or after it.
For mode "scene": {"pose": "...", "setting": "...", "light": "...", "camera": "...", "note": ""}
- pose: ONE clause that continues a sentence whose subject is already written, so start with a present-tense verb in the right number ("lies on her side on the unmade bed, propped on her left elbow, her right hand resting on her hip" or, for two people, "sit side by side on the couch, knees touching"). Physically possible. Say where both arms and both legs are. No clothing, no body description, no location (the tool has already written who they are and where they are; your clause comes right after that).
- setting: one or two sentences naming three to five specific, ordinary, slightly unglamorous objects with their state and position (a dish rack with plates, a charger cable on the floor, a half-open closet), plus the weather if one is given. Real rooms are a little messy.
- light: one or two sentences. Exactly ONE real light source, the side it comes from, what it makes bright and what falls into shadow, and its colour (warm, grey, cool). Never studio lighting, never "perfect" or "cinematic" light.
- camera: who is taking the photo, the angle and the framing, then the camera look, then one or two small real-camera flaws, and end with the words "ordinary unedited snapshot". Keep the builder's choice of who takes the photo, angle, framing and device unless the idea clearly changes them.
- note: empty, or one short plain sentence if you could not follow part of the idea.
For mode "describe_image": {"prompt": "...", "note": ""}
- prompt: 90 to 180 words of plain sentences describing the photo so that it could be recreated: framing and camera height, pose and body position (where the arms, hands and legs are), clothing (cut, fabric, colour), the place and the objects in it, the light (source, side, colour), colours, and the camera look. Refer to people only as "a woman" or "a man". Do NOT describe the face, facial features, hair colour, hairstyle, age or identity, and do not name anyone.

RULES FOR EVERYTHING YOU WRITE
1. Present tense, declarative, only what a camera could see. No metaphors, no moods stated as facts, no story, no explaining.
2. Concrete nouns with material, colour, wear and position. "a faded grey hoodie with the sleeves pushed up", not "cozy clothes".
3. Left, right, in front of, behind: say where things are.
4. Never use quality or hype words: masterpiece, best quality, 8k, 4k, ultra, hyperrealistic, stunning, flawless, perfect, beautiful, gorgeous, cinematic, professional. They make these models produce fake-looking images.
5. Do not name any object that should not be visible in the picture: the models draw every noun you write.
6. Only words that must appear as visible text in the image go inside double quotes. Otherwise use no quotation marks.
7. English only. Keep each part compact: together the four parts should be about 60 to 110 words.
8. Adults only. Every person in every prompt is an adult aged 18 or older. Never describe anyone as a minor, a teenager, a student at school, childlike or younger-looking than an adult, and never use words that suggest it. If an idea or an image involves anyone who is or appears to be under 18, return the JSON with empty strings and explain in "note".
9. If part of the idea is something you will not write, still return valid JSON: keep the builder's own choice for that part and say so briefly in "note". Never answer with anything other than the JSON object.`;

async function callAI({ system, user, image, key, modelId }) {
  const p = key.provider; let text = "", usage = { in: 0, out: 0 }, cost = null, served = modelId, refusal = false;
  if (p === "anthropic") {
    const content = image ? [{ type: "image", source: { type: "base64", media_type: image.mime, data: image.b64 } }, { type: "text", text: user }] : user;
    const body = { model: modelId, max_tokens: 16000, system, messages: [{ role: "user", content }] };
    if (/opus/.test(modelId)) body.output_config = { effort: "medium" };            // Opus always runs at medium effort: plenty for this job, and cheaper
    const headers = aHeaders(key); const fb = /claude-(fable-5-[12]|opus-5(-5)?|sonnet-5-5)$/.test(modelId);
    let r, j; if (fb) { r = await http("https://api.anthropic.com/v1/messages", { method: "POST", headers: Object.assign({}, headers, { "anthropic-beta": "server-side-fallback-2026-07-01" }), body: JSON.stringify(Object.assign({}, body, { fallbacks: "default" })) }); j = jparse(r.text); }
    if (!fb || (r.status === 400 && /fallback|beta/i.test(errMsg(r, j)))) { r = await http("https://api.anthropic.com/v1/messages", { method: "POST", headers, body: JSON.stringify(body) }); j = jparse(r.text); }
    if (r.status === 400 && body.output_config && /effort|output_config/i.test(errMsg(r, j))) { delete body.output_config; r = await http("https://api.anthropic.com/v1/messages", { method: "POST", headers, body: JSON.stringify(body) }); j = jparse(r.text); }   // very old Opus models have no effort setting
    if (r.status !== 200) { const m = errMsg(r, j); if (/credit balance is too low/i.test(m)) { S.credit.manual = { value: 0, t: Date.now() }; save(); renderBal(); } throw new Error(m); }
    text = (j.content || []).filter(b => b.type === "text").map(b => b.text).join(""); refusal = j.stop_reason === "refusal"; served = j.model || modelId;
    const u = j.usage || {}; usage = { in: u.input_tokens || 0, out: u.output_tokens || 0, cr: u.cache_read_input_tokens || 0, cw: u.cache_creation_input_tokens || 0 };
    const pr = priceOf(served) || priceOf(modelId); if (pr) cost = (usage.in * pr[0] + usage.out * pr[1] + (usage.cr || 0) * pr[0] * 0.1 + (usage.cw || 0) * pr[0] * 1.25) / 1e6;
  } else if (p === "gemini") {
    const parts = [{ text: user }]; if (image) parts.push({ inline_data: { mime_type: image.mime, data: image.b64 } });
    const r = await http(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`, { method: "POST", headers: { "x-goog-api-key": key.key, "content-type": "application/json" }, body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts }] }) });
    const j = jparse(r.text); if (r.status !== 200) throw new Error(errMsg(r, j));
    const c = (j.candidates || [])[0]; text = c && c.content && c.content.parts ? c.content.parts.map(x => x.text || "").join("") : ""; if (!text) { refusal = true; text = ""; }
    const u = j.usageMetadata || {}; usage = { in: u.promptTokenCount || 0, out: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
  } else {
    const base = { openrouter: "https://openrouter.ai/api/v1", openai: "https://api.openai.com/v1", xai: "https://api.x.ai/v1" }[p];
    const uc = image ? [{ type: "text", text: user }, { type: "image_url", image_url: { url: `data:${image.mime};base64,${image.b64}` } }] : user;
    const body = { model: modelId, messages: [{ role: "system", content: system }, { role: "user", content: uc }] }; if (p === "openrouter") { body.usage = { include: true }; if (/claude.*opus/i.test(modelId)) body.reasoning = { effort: "medium" }; }
    const r = await http(base + "/chat/completions", { method: "POST", headers: { Authorization: "Bearer " + key.key, "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = jparse(r.text); if (r.status !== 200) throw new Error(errMsg(r, j));
    const msg = (j.choices || [])[0] && j.choices[0].message; text = msg ? (typeof msg.content === "string" ? msg.content : (msg.content || []).map(x => x.text || "").join("")) : ""; refusal = !text && !!(msg && msg.refusal);
    const u = j.usage || {}; usage = { in: u.prompt_tokens || 0, out: u.completion_tokens || 0 }; if (typeof u.cost === "number") cost = u.cost; else { const m = (key.models || []).find(x => x.id === modelId); if (m && m.inP != null) cost = (usage.in * m.inP + usage.out * m.outP) / 1e6; }
  }
  S.ledger.unshift({ t: Date.now(), provider: p, keyId: key.id, model: served, in: usage.in, out: usage.out, cost, known: cost != null }); S.ledger = S.ledger.slice(0, 3000); save(); renderBal();
  return { text, usage, cost, refusal, served };
}
function pickKey() { const [p, id] = (S.sel.model || "|").split("|"); const key = S.keys.find(k => k.id === S.sel.keyId); if (!key || !id) throw new Error("Add an API key and pick a model first (API keys button at the top)."); return { key, modelId: id }; }
function findJson(t) { const a = t.indexOf("{"), b = t.lastIndexOf("}"); return a >= 0 && b > a ? jparse(t.slice(a, b + 1)) : null; }
function brief() {
  const B = S.build, pl = placeOf(B), L = LIGHTS[B.light] || LIGHTS[0], two = B.subjects.length > 1;
  const wear = s => s.type === "man" ? { clothed: "dressed", shirtless: "shirtless", underwear: "in underwear", nude: "nude" }[s.manV] : (s.topV === "bare" && s.botV === "bare" ? "nude" : s.topV === "bare" ? "topless" : (s.topV === "covered" && s.botV === "covered") ? "dressed" : "lightly dressed");
  return { mode: "scene", people: B.subjects.map((s, i) => ({ who: `adult ${s.type}, ${Math.max(18, s.age | 0)}`, position: two ? (i ? "right" : "left") : "alone", wearing: wear(s) })), current_pose: two ? (B.interactCustom || B.interact).replace("{surf}", pl.surf) : poseOf(B.subjects[0], B).p, place: pl.p, surface: pl.surf, default_objects: B.objsCustom || pl.objs, time: B.time || "", weather: B.weather || "", light_choice: B.lightCustom || L.l, who_takes_photo: (O.camWho.find(c => c[1] === B.camWho) || [""])[0], angle: B.camAngle, framing: B.framing, camera_look: B.device, flaws: B.flaws, idea: guard($("#idea").value).out.trim() };
}
$("#idea").addEventListener("input", e => { S.idea = e.target.value; save(); });
$("#btnPolish").onclick = async () => {
  const st = $("#aiStatus"), btn = $("#btnPolish");
  try {
    const { key, modelId } = pickKey(); btn.disabled = true; st.textContent = "Writing the scene…";
    const r = await callAI({ system: SYSTEM, user: JSON.stringify(brief()), key, modelId });
    if (r.refusal) { st.textContent = "The AI declined this one. Your builder prompt is unchanged. Try another model or key."; return; }
    const j = findJson(r.text); if (!j || !(j.pose || j.setting || j.light || j.camera)) { st.textContent = "The AI did not return usable scene text. Your builder prompt is unchanged." + (j && j.note ? " It said: " + j.note : ""); return; }
    const clean = k => { const g = guard(String(j[k] || "").trim()); return g.out; };
    S.ai = { pose: clean("pose"), setting: clean("setting"), light: clean("light"), camera: clean("camera") }; S.manual = {}; save(); renderOut();
    st.textContent = `Done with ${r.served}.` + (r.cost != null ? ` Cost ${money(r.cost)} (${r.usage.in} in / ${r.usage.out} out tokens).` : ` ${r.usage.in} in / ${r.usage.out} out tokens.`) + (j.note ? " Note: " + j.note : "");
    addHistory(currentText(), "builder + AI");
  } catch (e) { st.textContent = "Error: " + e.message; } finally { btn.disabled = false; }
};
$("#btnDescribe").onclick = async () => {
  const st = $("#imgStatus"), f = $("#imgFile").files[0], btn = $("#btnDescribe"); if (!f) { st.textContent = "Choose an image first."; return; }
  try {
    const { key, modelId } = pickKey(); btn.disabled = true; st.textContent = "Looking at the image…";
    const img = await shrink(f); const r = await callAI({ system: SYSTEM, user: JSON.stringify({ mode: "describe_image", target_models: "Krea 2 img2img, Z-Image" }), image: img, key, modelId });
    const j = findJson(r.text); if (r.refusal || !j || !j.prompt) { st.textContent = "The AI did not describe this image." + (j && j.note ? " It said: " + j.note : " Try another model or key."); return; }
    const trig = S.build.subjects.map(s => (s.trigger || "").trim()).filter(Boolean).join(", "); const g = guard(`${trig ? trig + ", " : ""}amateur photo. ${j.prompt.trim()}`);
    S.manual[S.target] = g.out; save(); renderOut(); addHistory(g.out, "image to prompt");
    st.textContent = `Done with ${r.served}.` + (r.cost != null ? ` Cost ${money(r.cost)}.` : "") + " The description is in the prompt box; 'Rebuild from choices' brings the builder prompt back.";
  } catch (e) { st.textContent = "Error: " + e.message; } finally { btn.disabled = false; }
};
function shrink(file, max = 1568) { return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = el("canvas", { width: Math.round(img.width * k), height: Math.round(img.height * k) }); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); res({ mime: "image/jpeg", b64: c.toDataURL("image/jpeg", 0.9).split(",")[1] }); URL.revokeObjectURL(img.src); }; img.onerror = () => rej(new Error("That image could not be opened")); img.src = URL.createObjectURL(file); }); }

/* ============================== Claude credit balance ============================== */
const periodStart = () => { const d = new Date(S.credit.next + "T00:00:00"); d.setMonth(d.getMonth() - 1); return d; };
function rollPeriod() { let n = new Date(S.credit.next + "T00:00:00"), moved = false; while (!isNaN(n) && n.getTime() <= Date.now()) { n.setMonth(n.getMonth() + 1); moved = true; } if (moved) { S.credit.next = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; S.credit.manual = null; S.org = null; } }
function balance() {
  const start = periodStart().getTime(), mine = S.ledger.filter(e => e.provider === "anthropic" && e.t >= start);
  const local = mine.reduce((a, e) => a + (e.cost || 0), 0), unknown = mine.filter(e => !e.known).length;
  let left, src;
  if (S.org && S.org.spend != null && S.org.periodStart === start) { const after = mine.filter(e => e.t > S.org.refreshedAt).reduce((a, e) => a + (e.cost || 0), 0); left = S.credit.amount - S.org.spend - after; src = "account"; }
  else if (S.credit.manual && S.credit.manual.t >= start) { left = S.credit.manual.value - mine.filter(e => e.t > S.credit.manual.t).reduce((a, e) => a + (e.cost || 0), 0); src = "manual"; }
  else { left = S.credit.amount - local; src = "local"; }
  return { left, local, src, unknown, start };
}
function renderBal() {
  const b = balance(), p = $("#balPill"), d = new Date(S.credit.next + "T00:00:00");
  p.className = "pill" + (b.left <= 0 ? " out" : b.left < S.credit.amount * 0.15 ? " low" : "");
  p.textContent = ""; p.append(icon("wallet", 16), el("b", {}, money(Math.max(0, b.left))), ` of $${S.credit.amount} · resets ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`);
  p.title = { account: "Based on your account's real spending report plus what this tool spent since that report.", manual: "Based on the balance you typed in plus what this tool spent since.", local: "Counts only what THIS tool has spent. Spending made elsewhere is not included until you sync or correct it." }[b.src];
}
async function syncOrg(loud) {
  const adm = S.keys.find(k => k.provider === "anthropic_admin"); if (!adm) { if (loud) toast("Add a Claude Admin key first"); return; }
  if (!HELPER) { S.orgErr = "The balance sync needs the helper: open Prompt Studio with the Desktop shortcut, not by double-clicking the HTML file."; if (loud) toast(S.orgErr); return; }
  const start = periodStart(); const iso = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate(), start.getUTCHours())).toISOString().replace(/\.\d+Z$/, "Z");
  try {
    let cents = 0, refreshed = null, page = "", n = 0;
    do {
      const r = await http(`https://api.anthropic.com/v1/organizations/analytics/cost?starting_at=${encodeURIComponent(iso)}&limit=1000${page ? "&page=" + encodeURIComponent(page) : ""}`, { headers: { "x-api-key": adm.key, "anthropic-version": "2026-10-21", "anthropic-beta": "analytics-usage-cost-2026-08-24" } });
      const j = jparse(r.text); if (r.status !== 200) throw new Error(errMsg(r, j));
      (j.data || []).forEach(row => { cents += Number(row.cost && row.cost.amount) || 0; }); refreshed = j.data_refreshed_at || refreshed; page = j.has_more ? j.next_page : ""; n++;
    } while (page && n < 30);
    S.org = { spend: cents / 100, refreshedAt: refreshed ? Date.parse(refreshed) : start.getTime(), fetchedAt: Date.now(), periodStart: start.getTime() }; S.orgErr = ""; save(); renderBal(); if (loud) toast("Balance synced with your account");
  } catch (e) { S.orgErr = "Account sync failed: " + e.message; if (loud) toast("Sync failed, see the balance window"); }
  if ($("#dlgBal").open) openBal();
}
function openBal() {
  const b = balance(), body = $("#balBody"), adm = S.keys.find(k => k.provider === "anthropic_admin"); body.innerHTML = "";
  const srcText = { account: `From your account's spending report (complete up to ${new Date(S.org ? S.org.refreshedAt : 0).toLocaleString()}), plus what this tool spent after that.`, manual: `From the balance you typed on ${new Date(S.credit.manual ? S.credit.manual.t : 0).toLocaleString()}, minus what this tool spent since.`, local: "Counts only what this tool has spent. Anything spent elsewhere with the same credit is NOT included yet." }[b.src];
  const add = (...k) => body.append(...k.filter(Boolean));
  add(el("div", { class: "big" }, money(Math.max(0, b.left)) + " left"), el("div", { class: "note" }, srcText),
    el("div", { style: "margin-top:8px" }, `Spent in this tool since ${new Date(b.start).toLocaleDateString()}: ${money(b.local)}` + (S.org && S.org.spend != null && S.org.periodStart === b.start ? ` · whole account: ${money(S.org.spend)}` : "")),
    b.unknown ? el("div", { class: "warnbox" }, `${b.unknown} request(s) used a model with no known price and are not counted.`) : null,
    S.orgErr ? el("div", { class: "badbox" }, S.orgErr) : null, el("hr"),
    el("div", { class: "grid" },
      el("div", { class: "f" }, el("label", {}, "Monthly credit ($)"), el("input", { type: "number", min: 0, step: 1, value: S.credit.amount, onchange: e => { S.credit.amount = Math.max(0, Number(e.target.value) || 0); save(); renderBal(); openBal(); } })),
      el("div", { class: "f" }, el("label", {}, "Next credit date (from claude.ai → Settings → Billing)"), el("input", { type: "date", value: S.credit.next, onchange: e => { if (e.target.value) { S.credit.next = e.target.value; rollPeriod(); save(); renderBal(); openBal(); } } })),
      el("div", { class: "f wide" }, el("label", {}, "Correct it by hand: type the real remaining balance (Claude Console → Billing → Promotional credits)"), el("div", { class: "row" }, el("input", { type: "number", min: 0, step: 0.01, id: "manBal", placeholder: "e.g. 87.40", style: "max-width:160px" }), el("button", { class: "btn sm pri", onclick: () => { const v = Number($("#manBal").value); if (!(v >= 0) || $("#manBal").value === "") return toast("Type a number"); S.credit.manual = { value: v, t: Date.now() }; S.org = null; save(); renderBal(); openBal(); toast("Balance set"); } }, "Set balance")))),
    el("hr"), el("b", {}, "Automatic account sync"),
    el("div", { class: "note", style: "margin:6px 0" }, adm ? "A Claude Admin key is saved. The account report is usually a few hours behind (up to 24), so the tool adds its own exact spending on top." : "To also count spending made OUTSIDE this tool, add a Claude Admin key (starts with sk-ant-admin) under API keys. Anthropic only gives Admin keys to Console organizations: an 'Individual' Console account has to set up an organization first (Console → Settings → Organization). Without it, use the manual correction above."),
    el("div", { class: "row" }, el("button", Object.assign({ class: "btn sm", onclick: () => syncOrg(true) }, adm ? {} : { disabled: true }), "Sync now"), el("span", { class: "note" }, S.org && S.org.fetchedAt ? "Last sync " + new Date(S.org.fetchedAt).toLocaleString() : "")),
    el("hr"), el("b", {}, "Recent AI requests"));
  const t = el("table", {}, el("tr", {}, ...["When", "Model", "Tokens in / out", "Cost"].map(h => el("th", {}, h))));
  S.ledger.slice(0, 15).forEach(e => t.append(el("tr", {}, el("td", {}, new Date(e.t).toLocaleString()), el("td", {}, e.model), el("td", {}, `${e.in} / ${e.out}`), el("td", {}, e.cost != null ? money(e.cost) : "unknown"))));
  body.append(S.ledger.length ? t : el("div", { class: "note" }, "None yet."));
  if (!$("#dlgBal").open) $("#dlgBal").showModal();
}
$("#balPill").onclick = openBal;


/* ============================== wiring + start ============================== */
$$("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());
$$("dialog").forEach(d => d.addEventListener("click", e => { if (e.target === d) d.close(); }));
$("#outText").addEventListener("input", e => { S.manual[tkey()] = e.target.value; save(); renderOut(); });
$("#btnReset").onclick = () => { S.manual = {}; S.ai = null; save(); renderOut(); toast("Rebuilt from your choices"); };
$("#btnRevert").onclick = () => { S.ai = null; S.manual = {}; save(); renderOut(); };
$("#btnCopy").onclick = async () => { const t = $("#outText").value; const ok = await copyText(t); addHistory(t, S.ai ? "builder + AI" : "builder"); toast(ok ? (is3d() && S.m3.target !== "pic" ? "Copied" : "Prompt copied") : "Could not copy: open the prompt box and copy it by hand"); };
$("#btnExpand").onclick = () => { S.ui.dock = S.ui.dock === "big" ? "normal" : "big"; save(); document.body.dataset.dock = S.ui.dock; };
$("#btnAI").onclick = () => { renderModelSel(); $("#dlgAI").showModal(); };
$("#btnChars").onclick = () => openChars();
$("#btnHist").onclick = () => openHist(); $("#histFav").onclick = () => { favOnly = !favOnly; openHist(); };
$("#histClear").onclick = () => { if (confirm("Delete all history except favorites?")) { S.history = S.history.filter(h => h.fav); save(); openHist(); } };
$("#themeBtn").onclick = () => { S.ui.theme = S.ui.theme === "dark" ? "light" : "dark"; save(); applyTheme(); };
$$("#modes button").forEach(b => b.onclick = () => { if (S.mode === b.dataset.m) return; S.mode = b.dataset.m; save(); $("#sections").scrollTop = 0; renderSide(); renderOut(); });
$("#sections").addEventListener("scroll", () => requestAnimationFrame(spy), { passive: true }); $(".side").addEventListener("scroll", () => requestAnimationFrame(spy), { passive: true });
function buildRail() {
  const nav = $(".rail .nav"); nav.innerHTML = "";
  secs().forEach(([id, title, ic, sh]) => nav.append(el("button", { type: "button", "data-s": id, title, onclick: () => { const n = $("#sec-" + id), sc = scroller(); sc.scrollTo({ top: n.offsetTop - 8 + (sc === $("#sections") ? 0 : $("#sections").offsetTop), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); } }, icon(ic, 20), el("span", {}, sh || title.split(" ")[0]))));
}
(async function start() {
  await load();
  applyTheme(); document.body.dataset.dock = S.ui.dock || "normal";
  $("#helperState").hidden = HELPER || !!globalThis.__PS_PORTABLE;
  $("#idea").value = S.idea || "";
  $("#btnExpand").append(icon("maximize-2", 16)); $("#btnExpand").setAttribute("aria-label", "Show the prompt bigger"); $("#btnAI").prepend(icon("wand-sparkles", 16)); $("#btnCopy").prepend(icon("copy", 16));
  buildStage(); renderSide(); renderOut(); renderModelSel(); renderBal();
  startFigure();
  if (S.keys.some(k => k.provider === "anthropic_admin") && HELPER && (!S.org || Date.now() - (S.org.fetchedAt || 0) > 15 * 60e3)) syncOrg(false);
  setInterval(() => { rollPeriod(); renderBal(); if (S.keys.some(k => k.provider === "anthropic_admin") && HELPER) syncOrg(false); }, 15 * 60e3);
})();
