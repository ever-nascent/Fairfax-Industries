// Maps a file's top-level statements: what each declares, what it uses at load time and at call time.
// Exports analyse(file) -> { source, statements: [{ start, end, startLine, endLine, declares, loadUses, callUses, kind }] }
const fs = require('fs');
const acorn = require('acorn');

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const childrenOf = (node) => Object.entries(node)
  .filter(([key]) => key !== 'loc')
  .flatMap(([, child]) => (Array.isArray(child) ? child : [child]))
  .filter((child) => child && typeof child.type === 'string');

function patternNames(pattern, names = []) {
  if (!pattern) return names;
  if (pattern.type === 'Identifier') names.push(pattern.name);
  else if (pattern.type === 'AssignmentPattern') patternNames(pattern.left, names);
  else if (pattern.type === 'RestElement') patternNames(pattern.argument, names);
  else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((element) => patternNames(element, names));
  else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((property) => patternNames(property.value ?? property.argument, names));
  return names;
}
function declaredBy(statement) {
  if (statement.type === 'VariableDeclaration') return statement.declarations.flatMap((declarator) => patternNames(declarator.id));
  if (statement.type === 'FunctionDeclaration' || statement.type === 'ClassDeclaration') return [statement.id.name];
  return [];
}
// Every free identifier of a statement, split by whether it sits inside a function body. Scope-aware: a local that
// shares a top-level name is not counted. Returns every free name; the caller keeps the ones it cares about.
const BLOCKS = new Set(['BlockStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'CatchClause', 'SwitchStatement']);
function freeNames(root) {
  const scopeOf = new Map();
  const functionScope = (scope) => (scope.isFunction || !scope.parent ? scope : functionScope(scope.parent));
  (function declare(node, scope) {
    let inner = scope;
    if (FUNCTIONS.has(node.type) || BLOCKS.has(node.type)) {
      inner = { names: new Set(), parent: scope, isFunction: FUNCTIONS.has(node.type) };
      scopeOf.set(node, inner);
    }
    if (FUNCTIONS.has(node.type)) {
      if (node.type === 'FunctionDeclaration' && node.id) scope.names.add(node.id.name);
      if (node.type === 'FunctionExpression' && node.id) inner.names.add(node.id.name);
      node.params.forEach((parameter) => patternNames(parameter).forEach((name) => inner.names.add(name)));
    }
    if (node.type === 'VariableDeclaration') {
      const target = node.kind === 'var' ? functionScope(scope) : scope;
      node.declarations.forEach((declarator) => patternNames(declarator.id).forEach((name) => target.names.add(name)));
    }
    if (node.type === 'ClassDeclaration' && node.id) scope.names.add(node.id.name);
    if (node.type === 'CatchClause' && node.param) patternNames(node.param).forEach((name) => inner.names.add(name));
    childrenOf(node).forEach((child) => declare(child, inner));
  })(root, { names: new Set(), parent: null, isFunction: true, isRoot: true });
  const isLocal = (scope, name) => (scope && !scope.isRoot ? scope.names.has(name) || isLocal(scope.parent, name) : false);
  const loadUses = new Set();
  const callUses = new Set();
  (function visit(node, parent, key, scope, inFunction) {
    const inner = scopeOf.get(node) ?? scope;
    if (node.type === 'Identifier') {
      const isName = parent && ((parent.type === 'MemberExpression' && key === 'property' && !parent.computed)
        || (parent.type === 'Property' && key === 'key' && !parent.computed && !parent.shorthand)
        || ((parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') && key === 'key' && !parent.computed)
        || ((parent.type === 'LabeledStatement' || parent.type === 'BreakStatement' || parent.type === 'ContinueStatement') && key === 'label'));
      if (!isName && !isLocal(inner, node.name)) (inFunction ? callUses : loadUses).add(node.name);
      return;
    }
    for (const [childKey, value] of Object.entries(node)) {
      if (childKey === 'loc' || !value || typeof value !== 'object') continue;
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child && typeof child.type === 'string') visit(child, node, childKey, inner, inFunction || FUNCTIONS.has(node.type));
      }
    }
  })(root, null, null, null, false);
  return { loadUses, callUses };
}
function usesOf(statement, topNames) {
  const { loadUses, callUses } = freeNames(statement);
  const keepTop = (names) => new Set([...names].filter((name) => topNames.has(name)));
  return { loadUses: keepTop(loadUses), callUses: keepTop(callUses) };
}
function analyse(file) {
  const source = fs.readFileSync(file, 'utf8');
  const comments = [];
  const tree = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script', locations: true, onComment: comments });
  const topNames = new Set(tree.body.flatMap(declaredBy));
  const statements = tree.body.map((statement) => {
    const declares = declaredBy(statement);
    const { loadUses, callUses } = usesOf(statement, topNames);
    declares.forEach((name) => { loadUses.delete(name); callUses.delete(name); });
    return { start: statement.start, end: statement.end, startLine: statement.loc.start.line, endLine: statement.loc.end.line,
      declares, loadUses: [...loadUses], callUses: [...callUses], kind: statement.kind ?? statement.type, type: statement.type };
  });
  return { source, statements, comments, tree };
}
module.exports = { analyse, childrenOf, freeNames, declaredBy };
