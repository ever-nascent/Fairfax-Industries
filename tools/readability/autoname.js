// One command per file: names from shared rules plus a small per-file config, then rename, wrap comments, break long lines.
//   node autoname.js <file> [config.json] [--dry]
// config: { "defaults": { "d": "descent" }, "lines": { "120:e": "enemyUnit" }, "keep": ["x", "y"] }
// --dry prints the bindings that still need a name and stops. Nothing is written unless every banned binding has one.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const [file, configFile] = process.argv.slice(2).filter((argument) => !argument.startsWith('--'));
const isDry = process.argv.includes('--dry');
const config = configFile ? JSON.parse(fs.readFileSync(configFile, 'utf8')) : {};
const kit = (script, ...rest) => execFileSync(process.execPath, [path.join(__dirname, script), ...rest], { stdio: ['ignore', 'pipe', 'pipe'] }).toString();

const SHARED = { i: 'index', j: 'innerIndex', ctx: 'context', msg: 'message', btn: 'button', opts: 'options', idx: 'index', prev: 'previous',
  acc: 'total', el: 'element', cb: 'callback', err: 'error', cnt: 'count', ...config.defaults };
const keep = new Set(config.keep ?? ['x', 'y']);
const source = fs.readFileSync(file, 'utf8').split(/\r?\n/);

function nameFor(key, name, text) {
  if (config.lines?.[key]) return config.lines[key];
  if (/\.sort\(\(a, b\)/.test(text) && (name === 'a' || name === 'b')) return name === 'a' ? 'left' : 'right';
  if (/\.reduce\(\((a|acc|s|sum), \w+\)/.test(text) && (name === 'a' || name === 's')) return 'total';
  if (/\.reduce\(\(a, b\)/.test(text) && name === 'b') return 'addend';
  if (/catch \((e|err)\)/.test(text) && (name === 'e' || name === 'err')) return 'error';
  return SHARED[name] ?? null;
}
const spec = {};
const unnamed = [];
for (const row of kit('rename.js', 'list', file).split('\n').filter(Boolean)) {
  const [key, uses] = row.split('\t');
  const [line, name] = key.split(':');
  if (keep.has(name)) continue;
  const newName = nameFor(key, name, source[line - 1]);
  if (newName) spec[key] = newName;
  else unnamed.push(`${key}\t${uses}\t${source[line - 1].trim().slice(0, 130)}`);
}
for (const [key, newName] of Object.entries(config.lines ?? {})) spec[key] = newName;
if (unnamed.length) console.log(unnamed.join('\n'));
console.log(`${Object.keys(spec).length} named, ${unnamed.length} unnamed`);
if (isDry || unnamed.length) process.exit(unnamed.length ? 2 : 0);

const specFile = `${file}.spec.tmp.json`;
fs.writeFileSync(specFile, JSON.stringify(spec));
try {
  process.stdout.write(kit('rename.js', 'apply', file, specFile));
} catch (error) {
  console.log(String(error.stderr));
  process.exitCode = 1;
  return;
} finally {
  fs.unlinkSync(specFile);
}
process.stdout.write(kit('wrap.js', file));
process.stdout.write(kit('breaklines.js', file));
