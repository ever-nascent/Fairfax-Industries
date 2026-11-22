// Splits one big module into part files in a folder beside it, and leaves the module as an index that re-exports them.
//   node split.js <file> <config.json>
// config: { "dir": "descent", "indexNote": "...", "parts": [{ "name": "tuning", "from": 1, "header": "..." }], "moves": { "VERSION": "tuning" } }
// Whole top-level statements move with the comments above them. A part imports what it uses from the parts before it.
// A function it needs from a later part gets a small forwarder that looks it up on first call, so no two parts need
// each other while loading.
const fs = require('fs');
const path = require('path');
const { analyse, freeNames, declaredBy } = require('./deps');

const WIDTH = 110;
const [file, configFile] = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
const { source, statements, tree } = analyse(file);
const newline = source.includes('\r\n') ? '\r\n' : '\n';
const partNames = config.parts.map((part) => part.name);
const rank = (partName) => partNames.indexOf(partName);

// ---- classify the statements ----
const isRequireCall = (node) => node?.type === 'CallExpression' && node.callee.name === 'require'
  && node.arguments.length === 1 && node.arguments[0].type === 'Literal';
tree.body.forEach((node, index) => {
  const statement = statements[index];
  statement.node = node;
  statement.isImport = node.type === 'VariableDeclaration' && node.declarations.length === 1 && isRequireCall(node.declarations[0].init);
  // With "exportsPart" the module.exports statement is kept whole, as the last statement of that part.
  statement.isExports = !config.exportsPart && node.type === 'ExpressionStatement'
    && source.slice(node.start, node.end).startsWith('module.exports');
  // The statement's text runs to the end of its line when only a comment follows it there.
  const lineEnd = source.indexOf(newline, node.end) === -1 ? source.length : source.indexOf(newline, node.end);
  statement.textEnd = /^\s*(\/\/.*)?$/.test(source.slice(node.end, lineEnd)) ? lineEnd : node.end;
});
statements.forEach((statement, index) => {
  const previousEnd = index === 0 ? 0 : statements[index - 1].textEnd;
  statement.lead = source.slice(previousEnd, statement.node.start).replace(/^\s*\r?\n/, '');
  statement.text = source.slice(statement.node.start, statement.textEnd);
});
const fileHeader = statements[0].lead;
statements[0].lead = '';

const imports = statements.filter((statement) => statement.isImport);
const exportsStatement = statements.find((statement) => statement.isExports);
const body = statements.filter((statement) => !statement.isImport && !statement.isExports);
const importOf = new Map(imports.flatMap((statement) => statement.declares.map((name) => [name, statement])));
const homeOf = new Map(); // top-level name -> body statement
body.forEach((statement) => statement.declares.forEach((name) => homeOf.set(name, statement)));

const sectionOf = (line) => [...config.parts].reverse().find((part) => line >= part.from).name;
body.forEach((statement) => { statement.part = sectionOf(statement.startLine); });
for (const [name, partName] of Object.entries(config.moves ?? {})) {
  if (!homeOf.has(name) || rank(partName) === -1) throw new Error(`bad move ${name} -> ${partName}`);
  homeOf.get(name).part = partName;
  homeOf.get(name).wasMoved = true;
}
const usesOf = (statement) => [...new Set([...statement.loadUses, ...statement.callUses])].filter((name) => homeOf.has(name));
const isFunctionLike = (statement) => statement.node.type === 'FunctionDeclaration'
  || (statement.node.type === 'VariableDeclaration' && statement.node.declarations.length === 1
    && ['ArrowFunctionExpression', 'FunctionExpression'].includes(statement.node.declarations[0].init?.type));

// ---- small helpers that a lower part needs move down to it, when everything they use is already there ----
for (let changed = true; changed;) {
  changed = false;
  for (const user of body) {
    for (const name of usesOf(user)) {
      const target = homeOf.get(name);
      if (rank(target.part) <= rank(user.part)) continue;
      const isSmall = target.endLine - target.startLine < 12 && target.declares.length === 1;
      const fitsBelow = usesOf(target).every((dependency) => rank(homeOf.get(dependency).part) <= rank(user.part));
      if (!isSmall || !fitsBelow || config.moves?.[name]) continue;
      target.part = user.part;
      target.wasMoved = true;
      changed = true;
    }
  }
}

// ---- the public names: the original module.exports, with any spread object opened up ----
const publicNames = [];
for (const property of exportsStatement?.node.expression.right.properties ?? []) {
  if (property.type === 'SpreadElement') {
    const spreadHome = homeOf.get(property.argument.name).node.declarations[0].init;
    spreadHome.properties.forEach((inner) => publicNames.push(inner.key.name));
  } else {
    if (!property.shorthand) throw new Error(`export ${property.key.name} is not shorthand; handle by hand`);
    publicNames.push(property.key.name);
  }
}

// ---- write each part ----
const deeper = (specifier) => (specifier.startsWith('./') ? `../${specifier.slice(2)}` : specifier.startsWith('../') ? `../${specifier}` : specifier);
// Rewrites every require('./x') inside moved code for the folder one level down.
function withDeeperRequires(statement) {
  const edits = [];
  (function visit(node) {
    if (!node || typeof node.type !== 'string') return;
    if (isRequireCall(node) && typeof node.arguments[0].value === 'string' && node.arguments[0].value.startsWith('.')) {
      edits.push({ start: node.arguments[0].start, end: node.arguments[0].end, text: `'${deeper(node.arguments[0].value)}'` });
    }
    for (const [key, child] of Object.entries(node)) {
      if (key === 'loc') continue;
      for (const each of Array.isArray(child) ? child : [child]) if (each && typeof each === 'object') visit(each);
    }
  })(statement.node);
  let text = statement.text;
  for (const edit of edits.sort((left, right) => right.start - left.start)) {
    text = text.slice(0, edit.start - statement.node.start) + edit.text + text.slice(edit.end - statement.node.start);
  }
  return text;
}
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
function importLine(statement, names, isIndex) {
  const declarator = statement.node.declarations[0];
  const specifier = declarator.init.arguments[0].value;
  const target = `require('${isIndex ? specifier : deeper(specifier)}')`;
  if (declarator.id.type === 'Identifier') return `const ${declarator.id.name} = ${target};`;
  const pieces = declarator.id.properties
    .filter((property) => names.includes(property.value.name))
    .map((property) => source.slice(property.start, property.end));
  return filled('const {', pieces, `} = ${target};`);
}

const folder = path.join(path.dirname(file), config.dir);
fs.mkdirSync(folder, { recursive: true });
const report = [];
for (const part of config.parts) {
  const mine = body.filter((statement) => statement.part === part.name)
    .sort((left, right) => (left.wasMoved && rank(sectionOf(left.startLine)) > rank(part.name) ? 1 : 0) - (right.wasMoved && rank(sectionOf(right.startLine)) > rank(part.name) ? 1 : 0) || left.start - right.start);
  const declared = new Set(mine.flatMap((statement) => statement.declares));
  const used = new Set(mine.flatMap((statement) => [...statement.loadUses, ...statement.callUses]));
  const external = imports
    .map((statement) => ({ statement, names: statement.declares.filter((name) => used.has(name)) }))
    .filter((entry) => entry.names.length);
  const fromBelow = new Map();
  const fromAbove = new Map();
  for (const name of used) {
    const home = homeOf.get(name);
    if (!home || declared.has(name)) continue;
    const side = rank(home.part) < rank(part.name) ? fromBelow : fromAbove;
    side.set(home.part, [...(side.get(home.part) ?? []), name]);
    home.isShared = true;
  }
  for (const [otherPart, names] of fromAbove) {
    for (const name of names) {
      const isCalledOnly = mine.every((statement) => !statement.loadUses.includes(name));
      if (!isFunctionLike(homeOf.get(name)) || !isCalledOnly) throw new Error(`${part.name} needs ${name} from the later part ${otherPart}, and it cannot be forwarded: move it with "moves"`);
    }
  }
  const lines = [part.header];
  external.forEach((entry) => lines.push(importLine(entry.statement, entry.names, false)));
  partNames.filter((name) => fromBelow.has(name)).forEach((name) => lines.push(filled('const {', fromBelow.get(name).sort(), `} = require('./${name}');`)));
  if (fromAbove.size) {
    lines.push('', '// These live in parts that also need this one, so each is looked up the first time it is called.');
    partNames.filter((name) => fromAbove.has(name)).forEach((name) => fromAbove.get(name).sort().forEach((functionName) => {
      lines.push(`const ${functionName} = (...args) => require('./${name}').${functionName}(...args);`);
    }));
  }
  lines.push('');
  for (const statement of mine) lines.push(`${statement.lead}${withDeeperRequires(statement)}`.replace(/^\s*\r?\n/, ''));
  part.lines = lines;
  part.mine = mine;
  part.declared = declared;
}
const publicImports = publicNames.filter((name) => importOf.has(name));
for (const part of config.parts) {
  const exported = part.mine.flatMap((statement) => statement.declares.filter((name) => publicNames.includes(name) || statement.isShared));
  const sharedLet = part.mine.find((statement) => statement.isShared && (statement.kind === 'let' || statement.kind === 'var'));
  if (sharedLet) throw new Error(`${sharedLet.declares} is a let used by another part: keep its users together with "moves"`);
  if (part.name === config.exportsPart && exported.length) throw new Error(`${part.name} keeps the module's exports but others need ${exported}`);
  if (part.name !== config.exportsPart) part.lines.push('', filled('module.exports = {', exported, '};'));
  part.lines.push('');
  const text = part.lines.join(newline).replace(/(\r?\n){3,}/g, newline + newline);
  fs.writeFileSync(path.join(folder, `${part.name}.js`), text);
  report.push(`${part.name}.js ${text.split(newline).length} lines`);
}

// ---- the index ----
const missing = publicNames.filter((name) => !homeOf.has(name) && !importOf.has(name));
if (missing.length) throw new Error(`public names with no home: ${missing}`);
const indexLines = [fileHeader.trimEnd()];
if (config.indexNote) indexLines.push(config.indexNote);
const reexported = imports
  .map((statement) => ({ statement, names: statement.declares.filter((name) => publicImports.includes(name)) }))
  .filter((entry) => entry.names.length);
reexported.forEach((entry) => indexLines.push(importLine(entry.statement, entry.names, true)));
if (config.exportsPart) {
  // Loading the last part loads every part before it.
  indexLines.push('', `module.exports = require('./${config.dir}/${config.exportsPart}');`, '');
} else {
  indexLines.push('', 'module.exports = {');
  if (publicImports.length) indexLines.push(`  ${publicImports.join(', ')},`);
  partNames.forEach((name) => indexLines.push(`  ...require('./${config.dir}/${name}'),`));
  indexLines.push('};', '');
}
fs.writeFileSync(file, indexLines.join(newline));
report.push(`${path.basename(file)} ${indexLines.join(newline).split(newline).length} lines`);

// ---- check: no part may use a name it neither declares nor imports ----
const KNOWN = new Set([...Object.getOwnPropertyNames(globalThis), 'require', 'module', 'exports', '__dirname', '__filename', 'undefined']);
const acorn = require('acorn');
for (const name of [...partNames.map((partName) => path.join(folder, `${partName}.js`)), file]) {
  const partTree = acorn.parse(fs.readFileSync(name, 'utf8'), { ecmaVersion: 'latest', sourceType: 'script', locations: true });
  const topLevel = new Set(partTree.body.flatMap(declaredBy));
  const loose = new Set();
  for (const statement of partTree.body) {
    const { loadUses, callUses } = freeNames(statement);
    [...loadUses, ...callUses].filter((used) => !topLevel.has(used) && !KNOWN.has(used)).forEach((used) => loose.add(used));
  }
  if (loose.size) throw new Error(`${name} uses names it does not have: ${[...loose].join(', ')}`);
}
console.log(report.join('\n'));
console.log('extra names now visible on the module:', body.filter((statement) => statement.isShared).flatMap((statement) => statement.declares).filter((name) => !publicNames.includes(name)).join(' ') || 'none');
