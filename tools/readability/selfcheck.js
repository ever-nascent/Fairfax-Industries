// Self-check for rename.js: shorthand keys, shadowing, member properties, templates, collisions.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const assert = require('assert');

const sample = path.join(__dirname, 'sample.tmp.js');
const specFile = path.join(__dirname, 'sample.tmp.json');
const run = (code, spec) => {
  fs.writeFileSync(sample, code);
  fs.writeFileSync(specFile, JSON.stringify(spec));
  execFileSync(process.execPath, [path.join(__dirname, 'rename.js'), 'apply', sample, specFile], { stdio: 'pipe' });
  return fs.readFileSync(sample, 'utf8');
};

assert.strictEqual(
  run('function f(d, e) {\n  const x = { d, e: d.e, [d]: 1 };\n  return `${d.room}${x.d}` + [1].map((d) => d + e);\n}\n', { '1:d': 'descent' }),
  'function f(descent, e) {\n  const x = { d: descent, e: descent.e, [descent]: 1 };\n  return `${descent.room}${x.d}` + [1].map((d) => d + e);\n}\n',
);
assert.strictEqual(
  run('const g = ({ d, k = 2 }) => d * k;\nmodule.exports = { g };\n', { '1:d': 'descent', '1:k': 'factor', '1:g': 'grow' }),
  'const grow = ({ d: descent, k: factor = 2 }) => descent * factor;\nmodule.exports = { g: grow };\n',
);
assert.strictEqual(
  run('try { go(); } catch (e) { log(e); }\nfor (const r of rows) use(r);\nlater();\nfunction later() { return r2; }\n', { '1:e': 'error', '2:r': 'row' }),
  'try { go(); } catch (error) { log(error); }\nfor (const row of rows) use(row);\nlater();\nfunction later() { return r2; }\n',
);
assert.throws(() => run('function f(a) {\n  const total = 1;\n  return a + total;\n}\n', { '1:a': 'total' }));
assert.throws(() => run('function f(a, b) { return a + b; }\n', { '1:a': 'left', '1:b': 'left' }));
fs.unlinkSync(sample);
fs.unlinkSync(specFile);
console.log('rename.js ok');
