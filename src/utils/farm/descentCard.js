// /farm descend's pick screen (redrawn Oct 26 to match the game's "Select Items" almost 1 to 1): a blurred
// street behind a line-drawn
// revolver cylinder (6 chambers 60 degrees apart, a scalloped shell with flutes between them), "SELECT ITEMS"
// top left with a pink line under it.
// The cylinder spins, slows, clicks into place, then the 3 choices show in its top chambers (vitality left,
// weapon top, spirit right, like the game):
// the chamber is tinted by the item's kind and glows inward, the item sits in a framed card (tier marks top
// right, ACTIVE along the bottom) with its
// name under it; ENHANCED is the blue badge under the name, UPGRADE (an item that upgrades one the hero
// holds) the game's teal ribbon across the
// card's corner, and a BONUS item is a smaller tilted card over the corner with "BONUS!" above it. Left out
// on purpose: what makes no sense in
// Discord (the timer, the hero portraits, the bottom bar, the item tooltip: the stats are in the embed). A
// boss's reward uses the same screen with
// buffs or legendaries. The first time an offer is shown it is a GIF that plays once and stays on the picks;
// any redraw after that is the still PNG
// (the spin doesn't replay). Our own drawing in the game's style, not its art.
const path = require('node:path');
const { createCanvas, Path2D, PathOp } = require('@napi-rs/canvas');
const { grain, grainAndVignette } = require('../art'); // (also registers the Retail and Radiance fonts)
const { image, FARM } = require('./roamCard');
const { itemFile, enhancedOverlay } = require('./itemArt');
const { itemByName } = require('./stats');
const { encodeGif } = require('../gif');
const { buffText } = require('./buffs');

const CARD_WIDTH = 800;
const CARD_HEIGHT = 460;
const HUB = [400, 375]; // the cylinder's hub (low, below the picture's middle like the game's)
const SPOKE = 200; // hub to a chamber
const RING = 75; // a chamber's ring radius
const RING_TOP = 80; // the top chamber is about 7% bigger
const SHELL = 292; // the shell's outer radius
const TOP = [-150, -90, -30]; // the three chambers that hold the picks: left, top, right (degrees)
const FONT = 'Radiance, sans-serif';
// the ring's colour, the chamber's inside from its rim to its middle, and the card's border, by kind
const KIND = { weapon: '#ce9425', vitality: '#8cc63a', spirit: '#b695d9', legendary: '#e6bc4a' };
const RING_FROM = { vitality: '#6b8730' }; // vitality's ring is a gradient, dark to light
const INSIDE = {
  weapon: ['#6b4311', '#1c1209'],
  vitality: ['#273306', '#101b03'],
  spirit: ['#4e355d', '#28222d'],
  legendary: ['#5e4a12', '#211a08'],
};
const UPGRADE = '#56b6b0';
// A permanent buff's ring colour: the stat's side of the game's three (weapon, vitality, spirit).
const BUFF_KIND = {
  fireRate: 'weapon',
  maxAmmo: 'weapon',
  weaponDamage: 'weapon',
  precision: 'weapon',
  maxHealth: 'vitality',
  bulletResist: 'vitality',
  spiritResist: 'vitality',
  moveSpeed: 'vitality',
  spiritPower: 'spirit',
  cooldownReduction: 'spirit',
  abilityRange: 'spirit',
};
const SLOT_KIND = { Weapon: 'weapon', Armor: 'vitality', Tech: 'spirit' };
const rad = (deg) => (deg * Math.PI) / 180;
const polar = (deg, radius) => [Math.cos(rad(deg)) * radius, Math.sin(rad(deg)) * radius];
const at = (deg, radius) => { const [x, y] = polar(deg, radius); return [HUB[0] + x, HUB[1] + y]; };
const ringOf = (deg) => (deg === -90 ? RING_TOP : RING);
// the same pseudo-random numbers every time, so a redraw never moves anything
const rng = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

// The blurred game street behind the cylinder (kept once): warm brown low on the left, cool grey light
// streaks high up, soft diagonal shafts of light.
let backdrop;
function drawBackdrop() {
  if (backdrop) return backdrop;
  const scene = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  const context = scene.getContext('2d');
  const base = context.createLinearGradient(0, CARD_HEIGHT, CARD_WIDTH, 0);
  base.addColorStop(0, '#6e4c36');
  base.addColorStop(0.4, '#4d4540');
  base.addColorStop(0.75, '#3f434a');
  base.addColorStop(1, '#585c64');
  context.fillStyle = base;
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  const blob = (x, y, radius, color) => {
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  };
  blob(60, 330, 260, 'rgba(176,112,64,0.55)'); // the warm street low on the left
  blob(700, 60, 260, 'rgba(170,176,190,0.40)'); // cool light high on the right
  blob(330, 20, 200, 'rgba(190,190,196,0.30)');
  blob(760, 400, 200, 'rgba(120,56,44,0.40)'); // a red sign low on the right
  blob(400, 250, 200, 'rgba(18,16,18,0.45)'); // the dark the cylinder sits in
  context.globalCompositeOperation = 'lighter';
  // diagonal light shafts
  for (const [x0, stripeWidth, alpha] of [
    [30, 90, 0.07],
    [180, 60, 0.05],
    [330, 120, 0.07],
    [520, 70, 0.06],
    [650, 100, 0.07],
  ]) {
    context.fillStyle = `rgba(240,240,250,${alpha})`;
    context.beginPath();
    context.moveTo(x0, 0);
    context.lineTo(x0 + stripeWidth, 0);
    context.lineTo(x0 + stripeWidth - 240, CARD_HEIGHT);
    context.lineTo(x0 - 240, CARD_HEIGHT);
    context.closePath();
    context.fill();
  }
  context.globalCompositeOperation = 'source-over';
  const soft = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  const softContext = soft.getContext('2d');
  softContext.filter = 'blur(16px)';
  softContext.drawImage(scene, -20, -20, CARD_WIDTH + 40, CARD_HEIGHT + 40);
  softContext.filter = 'none';
  grainAndVignette(
    softContext,
    CARD_WIDTH,
    CARD_HEIGHT,
    grain(CARD_WIDTH, CARD_HEIGHT, 2410, 30),
    { grainAlpha: 0.22, inner: 260, outer: 620, dark: 0.55 },
  );
  backdrop = soft;
  return backdrop;
}

// A hexagon of radius r at (x, y) as a path.
function hexagon(context, x, y, radius, turn = 0) {
  context.beginPath();
  for (let corner = 0; corner < 6; corner++) {
    const [px, py] = polar(turn - 90 + 60 * corner, radius);
    if (corner) context.lineTo(x + px, y + py); else context.moveTo(x + px, y + py);
  }
  context.closePath();
}
// A chamber's bore, like the game's: a six-pointed star of two triangles (an upright one and an upside-down
// one) crossing inside it. `dark` draws it as
// shaded lines (a tinted pick's chamber), else faint light ones (an empty chamber).
function bore(context, x, y, radius, tint) {
  context.save();
  context.lineJoin = 'round';
  for (const turn of [0, 180]) {
    context.beginPath();
    for (let corner = 0; corner < 3; corner++) {
      const [px, py] = polar(turn - 90 + 120 * corner, radius * 0.86);
      if (corner) context.lineTo(x + px, y + py); else context.moveTo(x + px, y + py);
    }
    context.closePath();
    // thick bands in the kind's colour, like the game's
    if (tint) { context.globalAlpha = 0.34; context.strokeStyle = tint; context.lineWidth = 6.5; context.stroke(); }
    else { context.strokeStyle = 'rgba(255,255,255,0.09)'; context.lineWidth = 2; context.stroke(); }
  }
  context.restore();
}

// The cylinder at rest (chambers empty), drawn once on its own square round the hub; a frame turns it. Lines
// only, worn grey, no spokes.
let body;
function drawBody() {
  if (body) return body;
  const SHELL_SIZE = 680;
  body = createCanvas(SHELL_SIZE, SHELL_SIZE);
  const context = body.getContext('2d');
  context.translate(SHELL_SIZE / 2, SHELL_SIZE / 2);
  // the scalloped shell: one big round with a flute (a round notch) cut between every two chambers
  let shell = new Path2D();
  shell.arc(0, 0, SHELL, 0, Math.PI * 2);
  const rim = new Path2D(); // the big rim behind the top chamber is part of the shell's outline, not a line through it
  rim.arc(...polar(-90, SPOKE), 112, 0, Math.PI * 2);
  shell = shell.op(rim, PathOp.Union);
  for (let index = 0; index < 6; index++) {
    const [x, y] = polar(-60 + 60 * index, SHELL + 8);
    const ring = new Path2D();
    ring.arc(x, y, 46, 0, Math.PI * 2);
    shell = shell.op(ring, PathOp.Difference);
  }
  context.fillStyle = 'rgba(12,12,16,0.30)';
  context.fill(shell);
  context.lineJoin = 'round';
  context.strokeStyle = 'rgba(210,210,216,0.25)';
  context.lineWidth = 10;
  context.stroke(shell);
  context.strokeStyle = 'rgba(222,222,228,0.92)';
  context.lineWidth = 4.5;
  context.stroke(shell);
  // short arcs linking neighbours, on the circle between the chambers and the hub
  context.lineCap = 'round';
  context.strokeStyle = 'rgba(222,222,228,0.75)';
  context.lineWidth = 10;
  for (let index = 0; index < 6; index++) {
    const mid = -60 + 60 * index;
    context.beginPath();
    context.arc(0, 0, 173, rad(mid - 6), rad(mid + 6));
    context.stroke();
  }
  context.lineCap = 'butt';
  // the hub, low and quiet
  context.strokeStyle = 'rgba(206,206,212,0.4)';
  context.lineWidth = 3;
  context.beginPath(); context.arc(0, 0, 38, 0, Math.PI * 2); context.stroke();
  // the chambers: a dark well, its bore, a worn ring, a thin broken ring round it
  for (let index = 0; index < 6; index++) {
    const deg = -90 + 60 * index;
    const [x, y] = polar(deg, SPOKE);
    const radius = index === 0 ? RING_TOP : RING;
    const well = context.createRadialGradient(x, y, 4, x, y, radius);
    well.addColorStop(0, '#0b0b0d');
    well.addColorStop(1, '#27272c');
    context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.fillStyle = well; context.fill();
    bore(context, x, y, radius, null);
    context.strokeStyle = 'rgba(206,206,212,0.8)';
    context.lineWidth = 5;
    context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.stroke();
    context.strokeStyle = 'rgba(206,206,212,0.5)';
    context.lineWidth = 2.5;
    context.setLineDash([70, 18, 120, 24, 40, 20]);
    context.beginPath(); context.arc(x, y, radius + 14, rad(deg + 20), rad(deg + 20) + Math.PI * 2); context.stroke();
    context.setLineDash([]);
  }
  // worn: tiny nicks taken out of the lines
  const rand = rng(77);
  context.globalCompositeOperation = 'destination-out';
  for (let speck = 0; speck < 700; speck++) {
    context.fillStyle = `rgba(0,0,0,${0.25 + rand() * 0.5})`;
    context.fillRect((rand() - 0.5) * SHELL_SIZE, (rand() - 0.5) * SHELL_SIZE, 1 + rand() * 3, 1 + rand() * 1.5);
  }
  context.globalCompositeOperation = 'source-over';
  return body;
}

// `text` in one line when it fits `width`, else the two most even lines.
function wrap(context, text, width) {
  context.font = `19px ${FONT}`;
  if (context.measureText(text).width <= width) return [text];
  const words = text.split(' ');
  if (words.length < 2) return [text];
  let best = null;
  for (let cut = 1; cut < words.length; cut++) {
    const lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    const widest = Math.max(...lines.map((line) => context.measureText(line).width));
    if (!best || widest < best.widest) best = { lines, widest };
  }
  return best.lines;
}
// Cream lettering with a dark outline and a shadow, centred at (x, y).
function lettering(context, text, x, y, px = 19, fill = '#f0e8da') {
  context.save();
  context.font = `${px}px ${FONT}`;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  context.lineJoin = 'round';
  context.shadowColor = 'rgba(0,0,0,0.7)';
  context.shadowBlur = 6;
  context.shadowOffsetY = 2;
  context.strokeStyle = '#17120e';
  context.lineWidth = 4.5;
  context.strokeText(text, x, y);
  context.shadowColor = 'transparent';
  context.fillStyle = fill;
  context.fillText(text, x, y);
  context.restore();
}
// "BONUS!" / "ENHANCED": bold italic caps, white (or the badge's blue) with a dark outline.
function slanted(context, text, x, y, px, fill, outline, turn = 0) {
  context.save();
  context.translate(x, y);
  context.rotate(rad(turn));
  context.font = `italic bold ${px}px sans-serif`;
  context.textAlign = 'center';
  context.lineJoin = 'round';
  context.strokeStyle = outline;
  context.lineWidth = px * 0.36;
  context.strokeText(text, 0, 0);
  context.fillStyle = fill;
  context.fillText(text, 0, 0);
  context.restore();
}
// The blue ENHANCED badge with the game's own Enhanced arrow (the wiki's Enhanced arrow.png), centred at (x, y).
const ARROW = path.join(FARM, 'ui', 'enhanced_arrow.png');
// The wiki's own style for the word: #3FDCFF, bold, Retail (its Valve Pulp / retail-demo), a 2 px #112179
// outline all round and a 6 px #112179 glow (of the wiki's CSS, Oct 30; sizes scaled to `px`).
const TILT = -4; // degrees: the word leans left, rising to the right (3-5)
function enhancedWord(context, x, y, px) {
  const edge = '#112179', outline = Math.max(1, px * 0.13);
  context.save();
  context.translate(x, y);
  context.rotate(rad(TILT));
  x = 0; y = 0;
  context.font = `bold ${px}px Retail, sans-serif`;
  context.textAlign = 'center';
  context.shadowColor = edge;
  context.shadowBlur = 0;
  // text-shadow: the 8 offsets
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    context.shadowOffsetX = dx * outline; context.shadowOffsetY = dy * outline;
    context.fillStyle = edge;
    context.fillText('ENHANCED', x, y);
  }
  context.shadowOffsetX = 0; context.shadowOffsetY = 0; context.shadowBlur = px * 0.46; // 0 0 6px
  context.fillText('ENHANCED', x, y);
  context.shadowColor = 'transparent';
  context.fillStyle = '#3FDCFF';
  context.fillText('ENHANCED', x, y);
  const width = context.measureText('ENHANCED').width;
  context.restore();
  return width;
}
async function enhancedBadge(context, x, y) {
  const px = 15;
  const wordWidth = enhancedWord(context, x - 8, y, px);
  const arrow = await image(ARROW);
  const height = 34;
  const rise = Math.sin(rad(TILT)) * (wordWidth / 2 + 3); // the arrow follows the word's tilt
  context.drawImage(
    arrow,
    x - 8 + wordWidth / 2 + 3,
    y - height + 9 + rise,
    height * arrow.width / arrow.height,
    height,
  );
}

// One framed item card (the picture, its border in the kind's colour, tier marks top right, ACTIVE / IMBUE
// along the bottom, the UPGRADE ribbon)
// centred at (cx, cy), `size` square, turned by `turn` degrees.
async function card(context, { picture, kind, tier, active, upgrade, enhanced }, cx, cy, size, turn = 0) {
  const x = -size / 2;
  context.save();
  context.translate(cx, cy);
  context.rotate(rad(turn));
  context.shadowColor = 'rgba(0,0,0,0.7)';
  context.shadowBlur = 12;
  context.shadowOffsetY = 4;
  context.fillStyle = '#101214';
  context.beginPath(); context.roundRect(x, x, size, size, 4); context.fill();
  context.shadowColor = 'transparent';
  context.save();
  context.beginPath(); context.roundRect(x, x, size, size, 4); context.clip();
  try {
    context.drawImage(await image(picture), x, x, size, size);
  } catch { /* no picture: the name says what it is */ }
  if (enhanced) { // an enhanced item gets the wiki's blue 45-degree gradient over its picture
    enhancedOverlay(context, x, x, size, size);
  }
  if (active) { // a dark pill at the bottom, centred
    const th = Math.round(size * 0.15), tw = size * (active === 'IMBUE' ? 0.5 : 0.46);
    context.fillStyle = active === 'IMBUE' ? 'rgba(90,58,138,0.95)' : 'rgba(16,16,18,0.92)';
    context.beginPath(); context.roundRect(-tw / 2, x + size - th - size * 0.05, tw, th, th * 0.3); context.fill();
    context.fillStyle = active === 'IMBUE' ? '#d4b8f0' : 'rgba(240,232,218,0.95)';
    context.font = `bold ${Math.max(6, Math.round(size * 0.105))}px sans-serif`;
    context.textAlign = 'center';
    context.fillText(active, 0, x + size - size * 0.05 - th * 0.27);
  }
  if (upgrade) { // the game's teal ribbon across the top-right corner
    context.strokeStyle = UPGRADE;
    context.lineWidth = size * 0.17;
    context.beginPath();
    context.moveTo(-x - size * 0.5, x - 2);
    context.lineTo(-x + 2, x + size * 0.5);
    context.stroke();
    context.strokeStyle = 'rgba(255,255,255,0.35)';
    context.lineWidth = 1.2;
    context.beginPath();
    context.moveTo(-x - size * 0.5 - 4, x - 2);
    context.lineTo(-x + 2, x + size * 0.5 + 4);
    context.stroke();
  }
  if (tier) { // the corner is cut in the border's colour, the tier marks (a bar for each tier) on it
    const inset = size * 0.2;
    context.fillStyle = KIND[kind];
    context.beginPath();
    context.moveTo(-x - inset, x);
    context.lineTo(-x, x);
    context.lineTo(-x, x + inset);
    context.closePath();
    context.fill();
    const bw = size * 0.02, bh = size * 0.055, gap = bw * 1.9;
    context.save();
    context.translate(-x - inset * 0.3, x + inset * 0.3);
    context.rotate(rad(45));
    context.fillStyle = '#2a1c06';
    for (let pip = 0; pip < tier; pip++) context.fillRect((pip - (tier - 1) / 2) * gap - bw / 2, -bh / 2, bw, bh);
    context.restore();
  }
  context.restore();
  context.strokeStyle = KIND[kind];
  context.lineWidth = 3;
  context.beginPath(); context.roundRect(x, x, size, size, 4); context.stroke();
  context.restore();
}

// One pick in its chamber: `grow` 0-1 as it pops in.
async function choiceIn(context, choice, deg, grow = 1) {
  const [x, y] = at(deg, SPOKE);
  const radius = ringOf(deg);
  const kind = choice.kind;
  const [rim, mid] = INSIDE[kind];
  context.save();
  context.globalAlpha = Math.min(1, grow * 1.4);
  // the inside, tinted by the kind and glowing inward
  const well = context.createRadialGradient(x, y, 6, x, y, radius);
  well.addColorStop(0, mid);
  well.addColorStop(0.5, mid);
  well.addColorStop(1, rim);
  context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.fillStyle = well; context.fill();
  bore(context, x, y, radius, KIND[kind]);
  const shade = context.createRadialGradient(x, y, radius * 0.55, x, y, radius); // dark again at the rim
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.7)');
  context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.fillStyle = shade; context.fill();
  // the ring
  const ring = context.createLinearGradient(x - radius, y + radius, x + radius, y - radius);
  ring.addColorStop(0, RING_FROM[kind] ?? KIND[kind]);
  ring.addColorStop(1, KIND[kind]);
  context.shadowColor = KIND[kind];
  context.shadowBlur = 14 * grow;
  context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2);
  context.strokeStyle = ring;
  context.lineWidth = 5;
  context.stroke();
  context.shadowBlur = 0;
  // the card, then the name and the badge under it (the block is centred a little high in the ring)
  const size = Math.round(radius * 2 * 0.45) * (0.5 + grow / 2);
  const lines = wrap(context, choice.name, 160);
  const rows = lines.length + (choice.enhanced ? 1.15 : 0);
  const top = y - (size + 8 + rows * 21) / 2 + 2;
  const cy = top + size / 2;
  await card(context, choice, x, cy, size);
  if (choice.bonus) { // a smaller card tilted over the top left, "BONUS!" above it
    await card(context, choice.bonus, x - size * 0.6, cy - size * 0.48, size * 0.75, -15);
    if (grow >= 1) slanted(
      context,
      'BONUS!',
      x - size * 0.6 - 4,
      cy - size * 0.48 - size * 0.75 / 2 - 9,
      15,
      '#ffffff',
      '#15110d',
      -15,
    );
  }
  if (grow >= 1) {
    const base = top + size + 8 + 15;
    lines.forEach((line, index) => lettering(context, line, x, base + index * 21));
    if (choice.enhanced) await enhancedBadge(context, x, base + lines.length * 21 + 1);
  }
  context.restore();
}

// The still part of every frame: backdrop and title.
function frameBase(context, title, line) {
  context.drawImage(drawBackdrop(), 0, 0);
  context.save();
  context.textBaseline = 'alphabetic';
  context.shadowColor = 'rgba(0,0,0,0.6)';
  context.shadowBlur = 8;
  let px = 30; // the title is about 200 px wide, like the game's at this size
  context.font = `${px}px ${FONT}`;
  context.letterSpacing = '1px';
  while (context.measureText(title).width > 215 && px > 18) { px -= 1; context.font = `${px}px ${FONT}`; }
  context.fillStyle = '#dbd1c2';
  context.strokeStyle = '#dbd1c2';
  context.lineWidth = 1.3; // a touch heavier, like the game's
  context.lineJoin = 'round';
  context.strokeText(title, 28, 108);
  context.fillText(title, 28, 108);
  context.letterSpacing = '0.5px';
  context.font = `14px ${FONT}`;
  context.fillStyle = '#c070b0';
  context.fillText(line, 29, 134);
  context.restore();
}

// choices: [{ name, kind: weapon | vitality | spirit | legendary, picture (file), tier?, active?, upgrade?,
// enhanced?, bonus? }], in chamber order (left, top, right).
// Returns { gif } (animate) or { png }. hubText is accepted and ignored (the game's hub has no words).
async function pickPicture({ choices, title = 'SELECT ITEMS', line = '', animate = true }) {
  const cyl = drawBody();
  const draw = async (angle, grow, blur = 0) => {
    const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
    const context = canvas.getContext('2d');
    frameBase(context, title, line);
    for (let smear = blur; smear >= 0; smear--) { // a fast turn leaves a smear behind it
      context.save();
      context.globalAlpha = smear ? 0.25 : 1;
      context.translate(...HUB);
      context.rotate(rad(angle - smear * 9));
      context.drawImage(cyl, -cyl.width / 2, -cyl.height / 2);
      context.restore();
    }
    if (grow > 0) for (const [index, choice] of choices.entries()) await choiceIn(context, choice, TOP[index], grow);
    return canvas;
  };
  if (!animate) return { png: (await draw(0, 1)).toBuffer('image/png') };
  // two and a half turns, slowing to a stop (ease out), a small kick back as it locks, then the picks pop in
  const SPIN = 22;
  const turns = 720 + 60 * 2;
  const frames = [];
  for (let frame = 0; frame < SPIN; frame++) {
    const pip = (frame + 1) / SPIN;
    const angle = -turns * (1 - (1 - pip) ** 3);
    frames.push({ c: await draw(angle + turns, 0, pip < 0.5 ? 2 : pip < 0.75 ? 1 : 0), delay: 50 });
  }
  frames.push({ c: await draw(-3, 0), delay: 70 });
  frames.push({ c: await draw(0, 0), delay: 160 });
  for (const grow of [0.35, 0.7, 1]) frames.push({ c: await draw(0, grow), delay: grow < 1 ? 50 : 1000 });
  const rgba = frames.map((frame) => ({
    delay: frame.delay,
    rgba: frame.c.getContext('2d').getImageData(0, 0, CARD_WIDTH, CARD_HEIGHT).data,
  }));
  return { gif: encodeGif(
    rgba,
    CARD_WIDTH,
    CARD_HEIGHT,
    { picks: [0, Math.floor(SPIN / 2), frames.length - 1], dither: true },
  ) };
}

// What an offer looks like in the chambers: items (their kind's colour; an upgrade of a held item gets the
// teal ribbon, an enhanced one the blue badge,
// a BONUS item its own small card), buffs (`stacks` of each), legendaries.
const BUFF_DIR = path.join(FARM, 'buffs');
function itemChoice(name, kind) {
  const itemCard = itemByName(name);
  return {
    name,
    kind: kind ?? SLOT_KIND[itemCard.Slot],
    picture: itemFile(name),
    tier: itemCard.Tier,
    active: itemCard.IsImbue ? 'IMBUE' : itemCard.Activation !== 'Passive' ? 'ACTIVE' : null,
  };
}
function choicesOf(offer, upgrades = new Set(), stacks = 1) {
  if (offer.kind === 'buffs') return offer.choices.map((key) => ({
    name: buffText(key, stacks),
    kind: BUFF_KIND[key] ?? 'legendary',
    picture: path.join(BUFF_DIR, `${key}.png`),
  }));
  if (offer.kind === 'legendaries') return offer.choices.map((name) => ({
    ...itemChoice(name, 'legendary'),
    enhanced: !!offer.enhanced?.includes(name),
  }));
  return offer.choices.map((name, index) => ({
    ...itemChoice(name), upgrade: upgrades.has(name), enhanced: !!offer.enhanced?.includes(name), bonus: offer.bonuses?.[index]
      ? itemChoice(offer.bonuses[index])
      : null,
  }));
}

module.exports = { pickPicture, choicesOf, KIND };
