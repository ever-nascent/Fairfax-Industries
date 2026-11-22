// The corkboard's materials: cork, crumpled paper, photos, folders, pins and tape.
const path = require('node:path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const { ASSETS, seeded } = require('../../art');
const { HEROES } = require('../../heroes');

GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'PermanentMarker-Regular.ttf'), 'Permanent Marker');
GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'SpecialElite-Regular.ttf'), 'Special Elite');
const MARKER = 'Permanent Marker';
const TYPED = 'Special Elite';
const W = 640;
const H = 440;
const MANILA = '#d4ab68';
const TYPE_INK = '#2c2117';
const PEN = '#1d2a55';
const STRING = 'rgba(196,22,28,.95)';
// The 44 hero icons, loaded once.
let icons;
async function loadIcons() {
  if (icons) return icons;
  icons = {};
  for (const h of HEROES) icons[h.name] = await loadImage(path.join(ASSETS, 'heroes', `${h.slug}.png`)).catch(() => null);
  return icons;
}
// The cork in its wooden frame, drawn once.
let cork;
function corkTexture() {
  if (cork) return cork;
  const c = createCanvas(W, H);
  const g = c.getContext('2d');
  const rnd = seeded(5);
  g.fillStyle = '#9a7650';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 14000; i++) {
    g.fillStyle = rnd() < 0.55 ? `rgba(70,42,18,${rnd() * 0.4})` : `rgba(255,230,180,${rnd() * 0.2})`;
    g.beginPath();
    g.arc(rnd() * W, rnd() * H, 0.5 + rnd() * 1.6, 0, 7);
    g.fill();
  }
  const v = g.createRadialGradient(W / 2, H / 2, 140, W / 2, H / 2, 430);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,.5)');
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
  const wood = g.createLinearGradient(0, 0, 0, H);
  wood.addColorStop(0, '#5a3517');
  wood.addColorStop(0.5, '#3d230f');
  wood.addColorStop(1, '#5a3517');
  g.strokeStyle = wood;
  g.lineWidth = 22;
  g.strokeRect(11, 11, W - 22, H - 22);
  g.strokeStyle = 'rgba(0,0,0,.45)';
  g.lineWidth = 3;
  g.strokeRect(22, 22, W - 44, H - 44);
  g.strokeStyle = 'rgba(255,210,150,.15)';
  g.lineWidth = 2;
  g.strokeRect(2, 2, W - 4, H - 4);
  cork = c;
  return cork;
}
// Shrinks the font until `text` fits `width`.
function fit(g, text, font, size, width, min = 5) {
  let s = size;
  g.font = `${s}px ${font}`;
  while (g.measureText(text).width > width && s > min) {
    s -= 0.5;
    g.font = `${s}px ${font}`;
  }
}
const shadow = (g, blur = 6, y = 3) => Object.assign(g, { shadowColor: 'rgba(0,0,0,.45)', shadowBlur: blur, shadowOffsetY: y });
const noShadow = (g) => Object.assign(g, { shadowColor: 'transparent', shadowBlur: 0, shadowOffsetY: 0 });
// The biggest tiles (w wide, w * ratio high) that fit n in a box, at most `max` wide, centred, the last row
// centred too.
function place(names, box, ratio, gap, max) {
  let best = { cols: 1, size: 0 };
  for (let cols = 1; cols <= names.length; cols++) {
    const rows = Math.ceil(names.length / cols);
    const s = Math.min((box.w - gap * (cols - 1)) / cols, (box.h - gap * (rows - 1)) / rows / ratio, max);
    if (s > best.size) best = { cols, size: s };
  }
  const { cols, size } = best;
  const rows = Math.ceil(names.length / cols);
  const y0 = box.y + (box.h - (rows * size * ratio + (rows - 1) * gap)) / 2;
  return names.map((name, i) => {
    const r = Math.floor(i / cols);
    const inRow = Math.min(cols, names.length - r * cols);
    const x0 = box.x + (box.w - (inRow * size + (inRow - 1) * gap)) / 2;
    return { name, x: x0 + (i % cols) * (size + gap), y: y0 + r * (size * ratio + gap), s: size };
  });
}
function pin(g, x, y, color = '#d62828') {
  g.save();
  g.fillStyle = 'rgba(0,0,0,.35)';
  g.beginPath();
  g.arc(x + 2, y + 3, 5, 0, 7);
  g.fill();
  const gr = g.createRadialGradient(x - 2, y - 2, 1, x, y, 6);
  gr.addColorStop(0, '#ffffffaa');
  gr.addColorStop(0.4, color);
  gr.addColorStop(1, '#1a0606');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, y, 5.5, 0, 7);
  g.fill();
  g.restore();
}
// Crumpled-paper shading, drawn once: creases (a shadow line beside a highlight) each shading one side of the
// sheet a touch
// darker or lighter, so the facets between them catch the light differently.
let crumple;
function crumpleTexture() {
  if (crumple) return crumple;
  const S = 256;
  const c = createCanvas(S, S);
  const g = c.getContext('2d');
  const rnd = seeded(77);
  g.fillStyle = '#808080'; // mid grey: drawn as an overlay, so only the creases and facets change the paper
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 14; i++) {
    const px = rnd() * S;
    const py = rnd() * S;
    const a = rnd() * Math.PI;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const L = S * 1.5;
    g.fillStyle = rnd() < 0.5 ? 'rgba(40,20,0,.16)' : 'rgba(255,250,235,.2)';
    g.beginPath();
    g.moveTo(px - dx * L, py - dy * L);
    g.lineTo(px + dx * L, py + dy * L);
    g.lineTo(px + dx * L - dy * L, py + dy * L + dx * L);
    g.lineTo(px - dx * L - dy * L, py - dy * L + dx * L);
    g.fill();
    // the crease itself: a short, slightly bent stretch of the line
    const from = (rnd() - 0.5) * S * 0.9;
    const len = 90 + rnd() * 120;
    const pts = Array.from({ length: 5 }, (_, k) => {
      const t = from + (len * k) / 4;
      const j = (rnd() - 0.5) * 2;
      return [px + dx * t - dy * j, py + dy * t + dx * j];
    });
    for (const [color, off] of [['rgba(40,25,5,.8)', 0], ['rgba(255,252,235,.85)', 1.4]]) {
      g.strokeStyle = color;
      g.lineWidth = 1.3;
      g.beginPath();
      pts.forEach(([x, y], k) => (k ? g.lineTo(x - dy * off, y + dx * off) : g.moveTo(x - dy * off, y + dx * off)));
      g.stroke();
    }
  }
  // paper fibre: fine speckle over everything
  const px = g.getImageData(0, 0, S, S);
  for (let i = 0; i < px.data.length; i += 4) {
    const n = (rnd() - 0.5) * 12;
    px.data[i] += n;
    px.data[i + 1] += n;
    px.data[i + 2] += n;
  }
  g.putImageData(px, 0, 0);
  crumple = c;
  return crumple;
}
// Crinkles a w x h piece of paper drawn at (0, 0) (clip to its shape first if it isn't a rectangle). `seed` picks the
// part of the texture, so each piece crumples differently but the same way every redraw.
function crinkle(g, w, h, seed, strength = 1) {
  const t = crumpleTexture();
  const rnd = seeded((seed % 2147483646) + 1);
  rnd();
  const sw = Math.min(256, w * 2); // twice the piece's size, so a small piece still catches several creases
  const sh = Math.min(256, h * 2);
  g.save();
  g.globalAlpha = strength;
  g.globalCompositeOperation = 'overlay';
  g.drawImage(t, rnd() * (256 - sw), rnd() * (256 - sh), sw, sh, 0, 0, w, h);
  g.restore();
}
// An old Polaroid's picture in the box (x, y, w, h): warm faded colours, lifted blacks, a soft dark edge and,
// when `leak`,
// a light leak from one corner (the old-time detective feel).
function aged(g, x, y, w, h, leak = 0) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.globalCompositeOperation = 'soft-light';
  g.fillStyle = 'rgba(255,170,90,.35)';
  g.fillRect(x, y, w, h);
  g.globalCompositeOperation = 'lighten';
  g.fillStyle = '#2e2520';
  g.fillRect(x, y, w, h);
  g.globalCompositeOperation = 'source-over';
  const v = g.createRadialGradient(x + w / 2, y + h / 2, Math.min(w, h) * 0.3, x + w / 2, y + h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(30,15,5,0)');
  v.addColorStop(1, 'rgba(30,15,5,.5)');
  g.fillStyle = v;
  g.fillRect(x, y, w, h);
  if (leak) {
    const cx = leak > 0.5 ? x + w : x;
    const l = g.createRadialGradient(cx, y, 0, cx, y, w * 0.7);
    l.addColorStop(0, 'rgba(255,140,60,.45)');
    l.addColorStop(1, 'rgba(255,140,60,0)');
    g.globalCompositeOperation = 'screen';
    g.fillStyle = l;
    g.fillRect(x, y, w, h);
  }
  g.restore();
}
// A Polaroid's frame, w x h at (0, 0): cream, yellowed toward the edges.
function polaroidFrame(g, w, h) {
  shadow(g);
  g.fillStyle = '#ede5d2';
  g.fillRect(0, 0, w, h);
  noShadow(g);
  const y = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.8);
  y.addColorStop(0, 'rgba(170,130,60,0)');
  y.addColorStop(1, 'rgba(170,130,60,.28)');
  g.fillStyle = y;
  g.fillRect(0, 0, w, h);
  crinkle(g, w, h, 5, 0.8);
}
// A suspect's photo: an old Polaroid with the name in marker underneath, tilted by `angle`.
function photo(g, art, t, angle) {
  const { x, y, s } = t;
  const h = s * 1.22;
  const b = Math.max(2, s * 0.06);
  g.save();
  g.translate(x + s / 2, y + h / 2);
  g.rotate(angle);
  g.translate(-s / 2, -h / 2);
  polaroidFrame(g, s, h);
  g.fillStyle = '#23202a';
  g.fillRect(b, b, s - 2 * b, s - 2 * b);
  if (art) g.drawImage(art, b, b, s - 2 * b, s - 2 * b);
  aged(g, b, b, s - 2 * b, s - 2 * b, t.leak);
  g.fillStyle = '#2b1d12';
  g.textAlign = 'center';
  const label = t.name.toUpperCase().replace('&', 'AND'); // the marker font has no &
  fit(g, label, MARKER, s * 0.17, s - 2 * b);
  g.fillText(label, s / 2, s + (h - s) * 0.68);
  g.restore();
}
// Grain on paper.
function grainy(g, x, y, w, h, seed, color = '110,70,20') {
  const rnd = seeded(seed);
  for (let i = 0; i < (w * h) / 40; i++) {
    g.fillStyle = rnd() < 0.5 ? `rgba(${color},${rnd() * 0.12})` : `rgba(255,240,200,${rnd() * 0.12})`;
    g.fillRect(x + rnd() * w, y + rnd() * h, 1.5, 1.5);
  }
}
// A manila folder panel, with a tab on top when given one ({ x, w, text }).
function folder(g, x, y, w, h, { tab, shade = 0, seed = 1 } = {}) {
  g.save();
  shadow(g, 7);
  g.fillStyle = MANILA;
  g.beginPath();
  if (tab) {
    g.moveTo(x, y + 4);
    g.lineTo(x + tab.x, y + 4);
    g.lineTo(x + tab.x + 8, y - 16);
    g.lineTo(x + tab.x + tab.w - 8, y - 16);
    g.lineTo(x + tab.x + tab.w, y + 4);
    g.lineTo(x + w, y + 4);
    g.lineTo(x + w, y + h);
    g.lineTo(x, y + h);
    g.closePath();
  } else g.roundRect(x, y, w, h, 3);
  g.fill();
  g.clip();
  g.translate(x, y - 16);
  crinkle(g, w, h + 16, seed * 977, 0.8);
  g.restore();
  grainy(g, x, y - (tab ? 16 : 0), w, h + (tab ? 16 : 0), seed);
  if (shade) {
    g.fillStyle = `rgba(60,35,10,${shade})`;
    g.fillRect(x, y + 4, w, h - 4);
  }
  g.strokeStyle = 'rgba(120,80,30,.55)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x + 6, y + h - 6);
  g.lineTo(x + w - 6, y + h - 6);
  g.stroke();
  if (tab?.text) {
    g.fillStyle = TYPE_INK;
    g.font = `13px ${TYPED}`;
    g.textAlign = 'center';
    g.fillText(tab.text, x + tab.x + tab.w / 2, y - 2);
  }
}
// A strip of masking tape with a word in marker, centred on (cx, cy).
function tape(g, cx, cy, text, angle) {
  g.save();
  g.translate(cx, cy);
  g.rotate(angle);
  g.font = `17px ${MARKER}`;
  const w = g.measureText(text).width + 26;
  const h = 26;
  g.fillStyle = 'rgba(236,224,190,.93)';
  g.beginPath();
  g.moveTo(-w / 2, -h / 2);
  for (let i = 0; i <= 4; i++) g.lineTo(-w / 2 + (i % 2 ? 3 : 0), -h / 2 + (h * i) / 4);
  for (let i = 0; i <= 4; i++) g.lineTo(w / 2 - (i % 2 ? 3 : 0), h / 2 - (h * i) / 4);
  g.closePath();
  g.fill();
  g.fillStyle = PEN;
  g.textAlign = 'center';
  g.fillText(text, 0, 6);
  g.restore();
}

module.exports = {
  MARKER, TYPED, W, H, TYPE_INK, PEN, STRING, loadIcons, corkTexture, fit, shadow, noShadow, place, pin,
  crinkle, aged, polaroidFrame, photo, folder, tape,
};
