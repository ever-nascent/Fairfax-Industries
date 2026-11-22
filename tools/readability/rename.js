// Scope-aware renames for one file.
//   node rename.js list <file>            prints every binding with a banned name: "line:name  uses  source line"
//   node rename.js apply <file> <spec>    spec is JSON { "line:name": "newName" }; the line is where the binding is declared
// A shorthand key keeps its key: { d } becomes { d: descent }. Refuses when a new name would collide.
const fs = require('fs');
const acorn = require('acorn');

const BANNED = new Set(('what done it thing stuff data info value result item obj arr list tmp temp val res ret out cur flag ok fn cb '
  + 'msg btn ch cfg opts idx cnt num str prev acc gid uid ms dmg ctx el err').split(' '));
const isBanned = (name) => BANNED.has(name) || (/^[a-zA-Z]$/.test(name) && name !== '_');

const [mode, file, specFile] = process.argv.slice(2);
const source = fs.readFileSync(file, 'utf8');
const tree = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowReturnOutsideFunction: true, allowHashBang: true });

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const BLOCK_SCOPES = new Set(['BlockStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'CatchClause', 'SwitchStatement', 'StaticBlock']);
const makeScope = (node, parent, isFunction) => ({ node, parent, isFunction, bindings: new Map() });
const scopeOfNode = new Map();
const bindings = [];

function declare(scope, identifier, shorthandOf) {
  if (!scope.bindings.has(identifier.name)) {
    const binding = { name: identifier.name, scope, line: identifier.loc.start.line, occurrences: [] };
    scope.bindings.set(identifier.name, binding);
    bindings.push(binding);
  }
  scope.bindings.get(identifier.name).occurrences.push({ node: identifier, shorthand: Boolean(shorthandOf) });
}
function declarePattern(scope, pattern, shorthand) {
  if (!pattern) return;
  if (pattern.type === 'Identifier') return declare(scope, pattern, shorthand);
  if (pattern.type === 'AssignmentPattern') return declarePattern(scope, pattern.left, shorthand);
  if (pattern.type === 'RestElement') return declarePattern(scope, pattern.argument);
  if (pattern.type === 'ArrayPattern') return pattern.elements.forEach((element) => declarePattern(scope, element));
  if (pattern.type === 'ObjectPattern') {
    for (const property of pattern.properties) {
      if (property.type === 'RestElement') declarePattern(scope, property.argument);
      else declarePattern(scope, property.value, property.shorthand);
    }
  }
}
const functionScopeOf = (scope) => (scope.isFunction || !scope.parent ? scope : functionScopeOf(scope.parent));
const childNodes = (node) => Object.entries(node)
  .filter(([key]) => key !== 'loc' && key !== 'start' && key !== 'end' && key !== 'type')
  .flatMap(([, child]) => (Array.isArray(child) ? child : [child]))
  .filter((child) => child && typeof child.type === 'string');

// Pass 1: build scopes and declare every binding.
function declareIn(node, scope) {
  let inner = scope;
  if (node.type === 'Program' || FUNCTIONS.has(node.type) || BLOCK_SCOPES.has(node.type)) {
    inner = makeScope(node, scope, node.type === 'Program' || FUNCTIONS.has(node.type));
    scopeOfNode.set(node, inner);
  }
  if (FUNCTIONS.has(node.type)) {
    if (node.type === 'FunctionDeclaration' && node.id) declare(scope, node.id);
    if (node.type === 'FunctionExpression' && node.id) declare(inner, node.id);
    node.params.forEach((parameter) => declarePattern(inner, parameter));
  }
  if (node.type === 'VariableDeclaration') {
    const target = node.kind === 'var' ? functionScopeOf(scope) : scope;
    node.declarations.forEach((declarator) => declarePattern(target, declarator.id));
  }
  if (node.type === 'ClassDeclaration' && node.id) declare(scope, node.id);
  if (node.type === 'CatchClause' && node.param) declarePattern(inner, node.param);
  childNodes(node).forEach((child) => declareIn(child, inner));
}
declareIn(tree, null);

// Pass 2: resolve every reference to its binding.
const declared = new Set(bindings.flatMap((binding) => binding.occurrences.map((occurrence) => occurrence.node)));
const lookUp = (scope, name) => (!scope ? null : scope.bindings.get(name) ?? lookUp(scope.parent, name));
const allIdentifiers = []; // { node, binding, scopeChain }
function resolveIn(node, scope, parent, shorthand) {
  const inner = scopeOfNode.get(node) ?? scope;
  if (node.type === 'Identifier') {
    const binding = lookUp(inner, node.name);
    if (binding && !declared.has(node)) binding.occurrences.push({ node, shorthand });
    allIdentifiers.push({ node, binding });
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || key === 'type' || !value || typeof value !== 'object') continue;
    const skipsName = (node.type === 'MemberExpression' && key === 'property' && !node.computed)
      || ((node.type === 'Property' || node.type === 'MethodDefinition' || node.type === 'PropertyDefinition') && key === 'key' && !node.computed)
      || ((node.type === 'LabeledStatement' || node.type === 'BreakStatement' || node.type === 'ContinueStatement') && key === 'label');
    if (skipsName) continue;
    const isShorthandValue = node.type === 'Property' && node.shorthand && key === 'value';
    for (const child of Array.isArray(value) ? value : [value]) {
      if (child && typeof child.type === 'string') resolveIn(child, inner, node, isShorthandValue || (shorthand && node.type === 'AssignmentPattern' && key === 'left'));
    }
  }
}
resolveIn(tree, null, null, false);

const lines = source.split(/\r?\n/);
if (mode === 'list') {
  const banned = bindings.filter((binding) => isBanned(binding.name)).sort((left, right) => left.line - right.line);
  for (const binding of banned) {
    console.log(`${binding.line}:${binding.name}\t${binding.occurrences.length}\t${lines[binding.line - 1].trim().slice(0, 110)}`);
  }
  console.error(`${banned.length} banned bindings`);
  process.exit(0);
}

const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
const newNameOf = new Map(); // binding -> new name
for (const [key, newName] of Object.entries(spec)) {
  const [lineText, name] = key.split(':');
  const matches = bindings.filter((binding) => binding.line === Number(lineText) && binding.name === name);
  if (!matches.length) throw new Error(`no binding ${key}`);
  matches.forEach((binding) => newNameOf.set(binding, newName));
}
// Collision check: inside the renamed binding's scope, nothing else may end up with the same name.
const problems = [];
for (const [binding, newName] of newNameOf) {
  const { start, end } = binding.scope.node;
  for (const { node, binding: other } of allIdentifiers) {
    if (node.start < start || node.end > end || other === binding) continue;
    const finalName = (other && newNameOf.get(other)) ?? node.name;
    if (finalName === newName) problems.push(`${binding.line}:${binding.name} -> ${newName} collides at line ${node.loc.start.line}`);
  }
  // A new name that is already declared further out would hide that outer variable inside this scope.
  const outer = lookUp(binding.scope.parent, newName);
  if (outer && !newNameOf.has(outer)) problems.push(`${binding.line}:${binding.name} -> ${newName} would shadow the one declared on line ${outer.line}`);
  for (const [otherBinding, otherNew] of newNameOf) {
    if (otherBinding !== binding && otherNew === newName && otherBinding.scope === binding.scope) problems.push(`${binding.line}:${binding.name} and ${otherBinding.line}:${otherBinding.name} both become ${newName} in one scope`);
  }
}
if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
const edits = [];
for (const [binding, newName] of newNameOf) {
  const seen = new Set();
  for (const { node, shorthand } of binding.occurrences) {
    if (seen.has(node.start)) continue;
    seen.add(node.start);
    edits.push({ start: node.start, end: node.end, text: shorthand ? `${node.name}: ${newName}` : newName });
  }
}
edits.sort((left, right) => right.start - left.start);
let output = source;
for (const edit of edits) output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
acorn.parse(output, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowHashBang: true });
fs.writeFileSync(file, output);
console.log(`${newNameOf.size} bindings renamed, ${edits.length} edits`);
