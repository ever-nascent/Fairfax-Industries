// What the rest of the game calls: draw a cup, and find its rim.
const { CUPS } = require('./shapes');
const { drawGlass } = require('./bodies');

// ---- the contract ----------------------------------------------------------------------------------------------

// Draws a cup with its bottom-center at (x, y), scale s. contents: { layers: [hex colour...] bottom first,
// fill: 0..1 of
// capacity (the layers share it equally), ice: 0|1|2 (none / a few / lots), lit: bool (Infernus' flambe on
// the surface) }.
function drawCup(g, key, x, y, s, contents = {}) {
  const cup = CUPS[key];
  if (!cup) throw new Error(`no cup ${key}`);
  const c = { layers: [], fill: 0, ice: 0, lit: false, ...contents };
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  if (cup.glass) drawGlass(g, cup, c);
  else cup.draw(g, cup, c);
  g.restore();
}
// The rim's line in canvas px, so a garnish can sit on it: its center and full width.
function cupRim(key, x, y, s) {
  const { rim } = CUPS[key];
  return { x, y: y + rim.y * s, w: 2 * rim.w * s };
}

module.exports = { drawCup, cupRim };
