// Shortens over-long lines that are long because of a // comment. Code is never changed.
//   node wrap.js <file>
// A full-line comment is wrapped onto more lines. A trailing comment on a long code line moves above that line.
const fs = require('fs');
const acorn = require('acorn');

const LIMIT = 120;
const WIDTH = 110;
const file = process.argv[2];
const source = fs.readFileSync(file, 'utf8');
const newline = source.includes('\r\n') ? '\r\n' : '\n';
const comments = [];
const tree = acorn.parse(source, {
  ecmaVersion: 'latest', sourceType: 'script', locations: true, allowReturnOutsideFunction: true, allowHashBang: true,
  onComment: (isBlock, text, start, end, startLocation) => { if (!isBlock) comments.push({ text, start, line: startLocation.line, column: startLocation.column }); },
});

// Lines that begin inside a template literal: a comment line added above them would become part of the string.
const templateRanges = [];
(function collect(node) {
  if (!node || typeof node.type !== 'string') return;
  if (node.type === 'TemplateLiteral') templateRanges.push([node.start, node.end]);
  for (const [key, child] of Object.entries(node)) {
    if (key === 'loc') continue;
    for (const each of Array.isArray(child) ? child : [child]) if (each && typeof each === 'object') collect(each);
  }
})(tree);
const insideTemplate = (offset) => templateRanges.some(([start, end]) => start < offset && offset < end);

function wrapComment(indent, text) {
  const words = text.trim().split(/\s+/);
  const wrapped = [];
  let current = `${indent}//`;
  for (const word of words) {
    if (current.length + 1 + word.length > WIDTH && current.trim() !== '//') {
      wrapped.push(current);
      current = `${indent}//`;
    }
    current += ` ${word}`;
  }
  wrapped.push(current);
  return wrapped;
}

const lines = source.split(/\r?\n/);
const commentOnLine = new Map(comments.map((comment) => [comment.line, comment]));
const output = [];
let offset = 0;
let wrappedCount = 0;
let movedCount = 0;
lines.forEach((line, lineIndex) => {
  const lineStart = offset;
  offset += line.length + newline.length;
  const comment = commentOnLine.get(lineIndex + 1);
  if (line.length <= LIMIT || !comment) return output.push(line);
  const indent = line.match(/^\s*/)[0];
  const before = line.slice(0, comment.column);
  // Keeps the leading spaces of a comment that is itself indented, like a table inside a comment block.
  if (!before.trim()) {
    wrappedCount++;
    return output.push(...wrapComment(indent, comment.text));
  }
  if (insideTemplate(lineStart)) return output.push(line);
  movedCount++;
  output.push(...wrapComment(indent, comment.text), before.trimEnd());
});
const result = output.join(newline);
acorn.parse(result, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowHashBang: true });
fs.writeFileSync(file, result);
const stillLong = output.filter((line) => line.length > LIMIT).length;
console.log(`${wrappedCount} comments wrapped, ${movedCount} trailing comments moved up, ${stillLong} lines still over ${LIMIT}`);
