// Moves groups of a class's methods into files of their own. Method text and the comments above it move untouched.
//   node classsplit.js <file> <config.json>
// config: { "class": "Fight", "dir": "fight", "note": "...", "groups": [{ "name": "damage", "header": "...", "methods": ["damage"] }] }
// Each group file exports an object of methods. The class file adds them to the prototype the way a class body
// would: callable on every instance, and not listed when an instance's keys are looped.
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const { freeNames, declaredBy } = require('./deps');

const WIDTH = 110;
const [file, configFile] = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
const source = fs.readFileSync(file, 'utf8');
const newline = source.includes('\r\n') ? '\r\n' : '\n';
const parse = (text) => acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'script', locations: true });
const tree = parse(source);

const isRequire = (node) => node.type === 'VariableDeclaration' && node.declarations.length === 1
  && node.declarations[0].init?.type === 'CallExpression' && node.declarations[0].init.callee.name === 'require';
const imports = tree.body.filter(isRequire);
const importedNames = new Set(imports.flatMap(declaredBy));
const ownNames = new Set(tree.body.filter((node) => !isRequire(node)).flatMap(declaredBy));
const classNode = tree.body.find((node) => node.type === 'ClassDeclaration' && node.id.name === config.class);
if (classNode.superClass) throw new Error('the class extends another: its methods may use super');

const members = classNode.body.body.map((member, index, all) => {
  const previousEnd = index === 0 ? classNode.body.start + 1 : all[index - 1].end;
  return { member, name: member.key.name, from: previousEnd, lead: source.slice(previousEnd, member.start).replace(/^\s*\r?\n/, '') };
});
const memberOf = new Map(members.map((entry) => [entry.name, entry]));

const deeper = (specifier) => (specifier.startsWith('./') ? `../${specifier.slice(2)}` : specifier.startsWith('../') ? `../${specifier}` : specifier);
function filled(open, names, close) {
  const oneLine = `${open} ${names.join(', ')} ${close}`;
  if (oneLine.length <= WIDTH) return oneLine;
  const rows = [];
  let row = ' ';
  for (const name of names) {
    if (row.length + name.length + 2 > WIDTH) {
      rows.push(row);
      row = ' ';
    }
    row += ` ${name},`;
  }
  rows.push(row);
  return [open, ...rows, close].join(newline);
}
function requireLine(node, names, specifier) {
  const declarator = node.declarations[0];
  if (declarator.id.type === 'Identifier') return `const ${declarator.id.name} = require('${specifier}');`;
  const pieces = declarator.id.properties
    .filter((property) => names.has(property.value.name))
    .map((property) => source.slice(property.start, property.end));
  return filled('const {', pieces, `} = require('${specifier}');`);
}
const usedBy = (nodes) => new Set(nodes.flatMap((node) => { const { loadUses, callUses } = freeNames(node); return [...loadUses, ...callUses]; }));

const folder = path.join(path.dirname(file), config.dir);
fs.mkdirSync(folder, { recursive: true });
const report = [];
const moved = [];
for (const group of config.groups) {
  const entries = group.methods.map((name) => {
    if (!memberOf.has(name)) throw new Error(`no method ${name}`);
    return memberOf.get(name);
  });
  const used = usedBy(entries.map((entry) => entry.member.value));
  const stuck = [...used].filter((name) => ownNames.has(name));
  if (stuck.length) throw new Error(`${group.name} uses ${stuck} declared in the class file: move those to a lower file first`);
  const requires = imports
    .filter((node) => declaredBy(node).some((name) => used.has(name)))
    .map((node) => requireLine(node, used, deeper(node.declarations[0].init.arguments[0].value)));
  const text = [
    "'use strict';",
    group.header,
    ...requires,
    '',
    `// Methods of ${config.class}. ${path.basename(file)} adds them to the class.`,
    'module.exports = {',
    entries.map((entry) => `${entry.lead}${source.slice(entry.member.start, entry.member.end)},`).join(newline + newline),
    '};',
    '',
  ].join(newline);
  parse(text);
  fs.writeFileSync(path.join(folder, `${group.name}.js`), text);
  report.push(`${config.dir}/${group.name}.js ${text.split(newline).length} lines`);
  moved.push(...entries);
}

// ---- the class file: drop the moved methods, add them back from their files, trim the imports ----
let text = source;
const installer = [
  '',
  config.note,
  `for (const methods of [${config.groups.map((group) => `require('./${config.dir}/${group.name}')`).join(', ')}]) {`,
  '  for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(methods))) {',
  `    Object.defineProperty(${config.class}.prototype, name, { ...descriptor, enumerable: false });`,
  '  }',
  '}',
].join(newline);
text = text.slice(0, classNode.end) + installer + text.slice(classNode.end);
for (const entry of [...moved].sort((left, right) => right.from - left.from)) {
  text = text.slice(0, entry.from) + text.slice(entry.member.end);
}
const trimmed = parse(text);
const stillUsed = usedBy(trimmed.body.filter((node) => !isRequire(node)));
for (const node of trimmed.body.filter(isRequire).reverse()) {
  const names = new Set(declaredBy(node).filter((name) => stillUsed.has(name)));
  const lineEnd = text.indexOf(newline, node.end);
  const replacement = names.size ? requireLine(node, names, node.declarations[0].init.arguments[0].value) : null;
  // The import node here belongs to the trimmed text, so its pieces are read from that text.
  const pieces = node.declarations[0].id.type === 'Identifier' ? null : node.declarations[0].id.properties
    .filter((property) => names.has(property.value.name)).map((property) => text.slice(property.start, property.end));
  const line = pieces ? filled('const {', pieces, `} = require('${node.declarations[0].init.arguments[0].value}');`) : replacement;
  text = names.size ? text.slice(0, node.start) + line + text.slice(node.end) : text.slice(0, node.start) + text.slice(lineEnd + newline.length);
}
text = text.replace(/(\r?\n){3,}/g, newline + newline);
parse(text);
fs.writeFileSync(file, text);
report.push(`${path.basename(file)} ${text.split(newline).length} lines`);
console.log(report.join('\n'));
void importedNames;
