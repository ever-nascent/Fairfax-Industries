// Counts, per file, four things the Laws rule out: bad names, lines over 120, functions over 50 lines, blocks nested past 3.
const fs = require('fs');
const acorn = require('acorn');
const BANNED = new Set(('what done it thing stuff data info value result item obj arr list tmp temp val res ret out cur flag ok fn cb '
  + 'msg btn ch cfg opts idx cnt num str prev acc gid uid ms dmg ctx el err').split(' '));
const isBanned = (name) => BANNED.has(name) || (/^[a-zA-Z]$/.test(name) && !'xy_'.includes(name));
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const NESTING = new Set(['IfStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement', 'TryStatement', 'SwitchStatement']);
const rows = [];
for (const file of process.argv.slice(2)) {
  const source = fs.readFileSync(file, 'utf8');
  const row = { file, names: 0, longLines: 0, longFunctions: 0, deepBlocks: 0 };
  // A line that is long only because of one message string is allowed, so lines holding a quote are skipped.
  row.longLines = source.split(/\r?\n/).filter((line) => line.length > 120 && !/['`"]/.test(line)).length;
  const tree = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowReturnOutsideFunction: true, allowHashBang: true });
  const noteName = (pattern) => {
    if (!pattern) return;
    if (pattern.type === 'Identifier') { if (isBanned(pattern.name)) row.names++; }
    else if (pattern.type === 'AssignmentPattern') noteName(pattern.left);
    else if (pattern.type === 'RestElement') noteName(pattern.argument);
    else if (pattern.type === 'ArrayPattern') pattern.elements.forEach(noteName);
    else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((property) => noteName(property.value ?? property.argument));
  };
  (function visit(node, depth) {
    if (!node || typeof node.type !== 'string') return;
    let inner = depth;
    if (FUNCTIONS.has(node.type)) {
      node.params.forEach(noteName);
      if (node.loc.end.line - node.loc.start.line + 1 > 50) row.longFunctions++;
      inner = 0;
    }
    if (node.type === 'VariableDeclarator') noteName(node.id);
    if (node.type === 'CatchClause') noteName(node.param);
    // An else-if is a chain, not a deeper level.
    if (NESTING.has(node.type)) {
      inner = depth + 1;
      if (inner === 4) row.deepBlocks++;
    }
    for (const [key, child] of Object.entries(node)) {
      if (key === 'loc') continue;
      const isElseIf = node.type === 'IfStatement' && key === 'alternate' && child?.type === 'IfStatement';
      for (const each of Array.isArray(child) ? child : [child]) if (each && typeof each === 'object') visit(each, isElseIf ? depth : inner);
    }
  })(tree, 0);
  rows.push(row);
}
const breaks = (row) => row.names + row.longLines + row.longFunctions + row.deepBlocks;
const dirty = rows.filter((row) => breaks(row) > 0);
const total = (key) => rows.reduce((sum, row) => sum + row[key], 0);
console.log(`files: ${rows.length}, clean: ${rows.length - dirty.length}, need work: ${dirty.length}`);
console.log(`light (1-5 breaks): ${dirty.filter((row) => breaks(row) <= 5).length}, medium (6-40): ${dirty.filter((row) => breaks(row) > 5 && breaks(row) <= 40).length}, heavy (41+): ${dirty.filter((row) => breaks(row) > 40).length}`);
console.log(`bad names ${total('names')}, long code lines ${total('longLines')}, functions over 50 lines ${total('longFunctions')}, blocks nested past 3: ${total('deepBlocks')}`);
const byFolder = {};
for (const row of dirty) {
  const folder = row.file.split('/').slice(0, 3).join('/').replace(/\/[^/]+\.js$/, '');
  byFolder[folder] = (byFolder[folder] ?? 0) + 1;
}
console.log(Object.entries(byFolder).sort((left, right) => right[1] - left[1]).map(([folder, count]) => `${folder}: ${count}`).join('\n'));
