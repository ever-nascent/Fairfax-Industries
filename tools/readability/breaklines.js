// Breaks over-long code lines by adding line breaks only. Every step is checked: the syntax tree must stay identical.
//   node breaklines.js <file>
// Breaks, outermost first: object and array pieces, call arguments, parameters, one-line blocks, ? : choices,
// && || ?? chains and method chains. Rows of a table of objects are packed to the width instead of one piece per line.
const fs = require('fs');
const acorn = require('acorn');

const LIMIT = 120;
const FILL_WIDTH = 110;
const file = process.argv[2];
const original = fs.readFileSync(file, 'utf8');
const newline = original.includes('\r\n') ? '\r\n' : '\n';
const parse = (text) => acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowReturnOutsideFunction: true, allowHashBang: true });
const shape = (text) => JSON.stringify(parse(text), (key, value) => (key === 'start' || key === 'end' || key === 'loc' ? undefined : value));
const wantedShape = shape(original);

const childrenOf = (node) => Object.entries(node)
  .filter(([key]) => key !== 'loc')
  .flatMap(([, child]) => (Array.isArray(child) ? child : [child]))
  .filter((child) => child && typeof child.type === 'string');

// Every breakable node that starts and ends on `lineNumber`, with its parent and whether it sits inside a template.
function candidatesOn(tree, lineNumber) {
  const found = [];
  (function visit(node, parent, inTemplate) {
    if (node.loc.start.line > lineNumber || node.loc.end.line < lineNumber) return;
    const onLine = node.loc.start.line === lineNumber && node.loc.end.line === lineNumber;
    if (onLine && !inTemplate) found.push({ node, parent });
    for (const child of childrenOf(node)) visit(child, node, inTemplate || node.type === 'TemplateLiteral');
  })(tree, null, false);
  return found;
}

const isBlank = (text) => /^\s*$/.test(text);
const isComma = (text) => /^\s*,\s*$/.test(text);

// The pieces of a bracketed list as { open, close, pieces } offsets, or null when it cannot be split safely.
function listParts(text, node) {
  let pieces;
  let open;
  let close;
  if (node.type === 'ObjectExpression' || node.type === 'ObjectPattern') [pieces, open, close] = [node.properties, node.start, node.end - 1];
  else if (node.type === 'ArrayExpression' || node.type === 'ArrayPattern') [pieces, open, close] = [node.elements, node.start, node.end - 1];
  else if (node.type === 'CallExpression' || node.type === 'NewExpression') {
    pieces = node.arguments;
    if (!pieces.length) return null;
    open = text.lastIndexOf('(', pieces[0].start);
    close = node.end - 1;
    if (open < node.callee.end || text[close] !== ')') return null;
  } else return null;
  if (pieces.length < 2 || pieces.some((piece) => !piece)) return null;
  if (!isBlank(text.slice(open + 1, pieces[0].start))) return null;
  if (!/^\s*,?\s*$/.test(text.slice(pieces.at(-1).end, close))) return null;
  for (let index = 1; index < pieces.length; index++) {
    if (!isComma(text.slice(pieces[index - 1].end, pieces[index].start))) return null;
  }
  return { open, close, pieces };
}

// A row of a table: an object or array whose parent holds three or more object or array values.
function isTableRow(node, parent) {
  if (!parent) return false;
  const isRowLike = (value) => value && (value.type === 'ObjectExpression' || value.type === 'ArrayExpression');
  if (parent.type === 'ArrayExpression') return parent.elements.filter(isRowLike).length >= 3;
  return false;
}
function isTableRowValue(node, parent, grandparent) {
  if (isTableRow(node, parent)) return true;
  if (parent?.type !== 'Property' || grandparent?.type !== 'ObjectExpression') return false;
  const rowLike = grandparent.properties.filter((property) => property.value && (property.value.type === 'ObjectExpression' || property.value.type === 'ArrayExpression'));
  return rowLike.length >= 3;
}

function brokenList(text, node, indent, fill) {
  const parts = listParts(text, node);
  if (!parts) return null;
  const inner = `${indent}  `;
  const texts = parts.pieces.map((piece) => text.slice(piece.start, piece.end));
  const lastIsRest = parts.pieces.at(-1).type === 'RestElement';
  let body;
  if (fill) {
    const rows = [];
    let row = inner;
    for (const pieceText of texts) {
      const addition = `${pieceText},`;
      if (row.trim() && row.length + 1 + addition.length > FILL_WIDTH) {
        rows.push(row);
        row = inner;
      }
      row += row.trim() ? ` ${addition}` : addition;
    }
    rows.push(row);
    if (rows.length < 2) return null;
    body = rows.join(newline);
    if (lastIsRest) body = body.replace(/,$/, '');
  } else {
    body = texts.map((pieceText, index) => `${inner}${pieceText}${index === texts.length - 1 && lastIsRest ? '' : ','}`).join(newline);
  }
  return { start: parts.open + 1, end: parts.close, text: `${newline}${body}${newline}${indent}` };
}

function brokenBlock(text, node, indent) {
  if (node.type !== 'BlockStatement' || !node.body.length) return null;
  const statements = node.body;
  if (!isBlank(text.slice(node.start + 1, statements[0].start)) || !isBlank(text.slice(statements.at(-1).end, node.end - 1))) return null;
  for (let index = 1; index < statements.length; index++) {
    if (!isBlank(text.slice(statements[index - 1].end, statements[index].start))) return null;
  }
  const body = statements.map((statement) => `${indent}  ${text.slice(statement.start, statement.end)}`).join(newline);
  return { start: node.start + 1, end: node.end - 1, text: `${newline}${body}${newline}${indent}` };
}

// A line break before the operator that sits between two neighbouring nodes.
function breakBefore(text, leftEnd, rightStart, operatorPattern, indent) {
  const gap = text.slice(leftEnd, rightStart);
  const match = gap.match(operatorPattern);
  if (!match) return null;
  const before = gap.slice(0, match.index);
  if (!/^[\s)]*$/.test(before)) return null;
  return { start: leftEnd + before.trimEnd().length, end: leftEnd + match.index, text: `${newline}${indent}  ` };
}
function brokenChoice(text, node, indent) {
  if (node.type !== 'ConditionalExpression') return null;
  const first = breakBefore(text, node.test.end, node.consequent.start, /\?/, indent);
  const second = breakBefore(text, node.consequent.end, node.alternate.start, /:/, indent);
  return first && second ? [first, second] : null;
}
// One operand per line for a chain of the same kind of operator: a && b && c, or a * b / c.
const OPERATOR_GROUPS = [['&&'], ['||'], ['??'], ['*', '/', '%'], ['+', '-']];
const OPERATOR_PATTERN = /&&|\|\||\?\?|[*/%+-]/;
function brokenLogic(text, node, indent) {
  if (node.type !== 'LogicalExpression' && node.type !== 'BinaryExpression') return null;
  const group = OPERATOR_GROUPS.find((operators) => operators.includes(node.operator));
  if (!group) return null;
  const edits = [];
  let link = node;
  while ((link.type === 'LogicalExpression' || link.type === 'BinaryExpression') && group.includes(link.operator)) {
    const edit = breakBefore(text, link.left.end, link.right.start, OPERATOR_PATTERN, indent);
    if (!edit) break;
    edits.push(edit);
    // A closing bracket before the operator means the left side is in brackets: it is one operand, so stop there.
    if (/\)/.test(text.slice(link.left.end, edit.end))) break;
    link = link.left;
  }
  return edits.length ? edits : null;
}
// The body of a one-line arrow function moves to its own line.
function brokenArrow(text, node, indent, parent) {
  // Only a named function: a callback passed to a call reads worse with its body on the next line.
  const isNamed = parent && (parent.type === 'VariableDeclarator' || parent.type === 'Property' || parent.type === 'AssignmentExpression');
  if (!isNamed || node.type !== 'ArrowFunctionExpression' || node.body.type === 'BlockStatement') return null;
  const arrowAt = text.lastIndexOf('=>', node.body.start);
  const afterArrow = text.slice(arrowAt + 2, node.body.start);
  if (arrowAt < node.start || !isBlank(afterArrow)) return null;
  return [{ start: arrowAt + 2, end: node.body.start, text: `${newline}${indent}  ` }];
}
const piecesOf = (node) => {
  if (node.type === 'ObjectExpression' || node.type === 'ObjectPattern') return node.properties;
  if (node.type === 'ArrayExpression' || node.type === 'ArrayPattern') return node.elements;
  if (node.type === 'CallExpression' || node.type === 'NewExpression') return node.arguments;
  return null;
};
const statementsOf = (node) => {
  if (node.type === 'BlockStatement' || node.type === 'Program') return node.body;
  return node.type === 'SwitchCase' ? node.consequent : null;
};
// Finds the first node on the line for which `editsOf` gives edits, looking from the outside in.
function firstEdits(tree, lineNumber, editsOf) {
  let edits = null;
  (function visit(node) {
    if (edits || node.loc.start.line > lineNumber || node.loc.end.line < lineNumber) return;
    edits = editsOf(node);
    if (!edits) childrenOf(node).forEach(visit);
  })(tree);
  return edits;
}
// Statements that share a line inside a longer block each get their own line.
function splitStatements(text, tree, lineNumber, indent) {
  return firstEdits(tree, lineNumber, (node) => {
    const here = (statementsOf(node) ?? []).filter((statement) => statement.loc.start.line === lineNumber);
    if (here.length < 2 || node.loc.start.line === node.loc.end.line) return null;
    const gaps = here.slice(1).map((statement, index) => ({ start: here[index].end, end: statement.start }));
    if (!gaps.every((gap) => isBlank(text.slice(gap.start, gap.end)))) return null;
    return gaps.map((gap) => ({ ...gap, text: `${newline}${indent}` }));
  });
}
// A line of a longer list that holds several whole pieces is re-packed to the width.
function refillListLine(text, tree, lineNumber, indent) {
  return firstEdits(tree, lineNumber, (node) => {
    const isOnLine = (piece) => piece && piece.loc.start.line === lineNumber && piece.loc.end.line === lineNumber;
    const here = (piecesOf(node) ?? []).filter(isOnLine);
    if (here.length < 2 || node.loc.start.line >= lineNumber || node.loc.end.line <= lineNumber) return null;
    const gaps = [];
    let width = indent.length;
    here.forEach((piece, index) => {
      const pieceWidth = piece.end - piece.start + 2;
      if (index > 0 && width + pieceWidth > FILL_WIDTH) {
        gaps.push({ start: here[index - 1].end, end: piece.start });
        width = indent.length;
      }
      width += pieceWidth;
    });
    if (!gaps.length || !gaps.every((gap) => isComma(text.slice(gap.start, gap.end)))) return null;
    return gaps.map((gap) => ({ ...gap, text: `,${newline}${indent}` }));
  });
}
function brokenChain(text, node, indent) {
  const edits = [];
  let link = node;
  while (link.type === 'CallExpression' && link.callee.type === 'MemberExpression' && !link.callee.computed) {
    const edit = breakBefore(text, link.callee.object.end, link.callee.property.start, /\?\.|\./, indent);
    if (!edit) return null;
    edits.push(edit);
    link = link.callee.object;
  }
  return edits.length >= 2 ? edits : null;
}

function editsFor(text, candidate, grandparentOf, indent) {
  const { node, parent } = candidate;
  const fill = isTableRowValue(node, parent, grandparentOf.get(parent));
  const list = brokenList(text, node, indent, fill);
  if (list) return [list];
  const block = brokenBlock(text, node, indent);
  if (block) return [block];
  return brokenChoice(text, node, indent) ?? brokenChain(text, node, indent) ?? brokenLogic(text, node, indent)
    ?? brokenArrow(text, node, indent, parent);
}

let text = original;
const givenUp = new Set();
let steps = 0;
for (;;) {
  const lines = text.split(newline);
  const lineIndex = lines.findIndex((line) => line.length > LIMIT && !givenUp.has(line));
  if (lineIndex === -1) break;
  const line = lines[lineIndex];
  const tree = parse(text);
  const grandparentOf = new Map();
  const candidates = candidatesOn(tree, lineIndex + 1);
  (function link(node, parent) { grandparentOf.set(node, parent); childrenOf(node).forEach((child) => link(child, node)); })(tree, null);
  const indent = line.match(/^\s*/)[0];
  // Outermost first: the earliest start, then the latest end. Nodes that reach into the overflow go before those that do not.
  const reachesOverflow = (candidate) => (candidate.node.loc.end.column > 100 ? 0 : 1);
  candidates.sort((left, right) => reachesOverflow(left) - reachesOverflow(right) || left.node.start - right.node.start || right.node.end - left.node.end);
  let applied = false;
  const attempts = [
    () => splitStatements(text, tree, lineIndex + 1, indent),
    ...candidates.map((candidate) => () => editsFor(text, candidate, grandparentOf, indent)),
    () => refillListLine(text, tree, lineIndex + 1, indent),
  ];
  for (const attempt of attempts) {
    const edits = attempt();
    if (!edits) continue;
    let next = text;
    for (const edit of [...edits].sort((left, right) => right.start - left.start)) next = next.slice(0, edit.start) + edit.text + next.slice(edit.end);
    next = next.split(newline).map((each) => each.replace(/[ \t]+$/, '')).join(newline);
    let sameShape = false;
    try { sameShape = shape(next) === wantedShape; } catch { sameShape = false; }
    if (!sameShape || next === text) continue;
    // A break has to earn its place: the line must now fit, or be at least a quarter shorter.
    const firstLine = next.split(newline)[lineIndex];
    if (firstLine.length > LIMIT && firstLine.length > line.length * 0.75) continue;
    text = next;
    applied = true;
    steps++;
    break;
  }
  if (!applied) givenUp.add(line);
}
if (shape(text) !== wantedShape) throw new Error('syntax tree changed; nothing written');
fs.writeFileSync(file, text);
const stillLong = text.split(newline).filter((line) => line.length > LIMIT).length;
console.log(`${steps} breaks made, ${stillLong} lines still over ${LIMIT}`);
