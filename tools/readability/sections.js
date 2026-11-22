// Prints how the sections of a file lean on each other. Usage: node sections.js <file> <name:firstLine> ...
const { analyse } = require('./deps');
const [file, ...marks] = process.argv.slice(2);
const sections = marks.map((mark) => ({ name: mark.split(':')[0], from: Number(mark.split(':')[1]) }));
const sectionOf = (line) => [...sections].reverse().find((section) => line >= section.from).name;
const { statements } = analyse(file);
const home = new Map();
for (const statement of statements) statement.declares.forEach((name) => home.set(name, sectionOf(statement.startLine)));
const order = sections.map((section) => section.name);
const edges = new Map();
for (const statement of statements) {
  const from = sectionOf(statement.startLine);
  for (const [uses, when] of [[statement.loadUses, 'load'], [statement.callUses, 'call']]) {
    for (const name of uses) {
      const to = home.get(name);
      if (to === from) continue;
      const key = `${from} -> ${to} (${when})`;
      edges.set(key, [...(edges.get(key) ?? []), name]);
    }
  }
}
for (const [key, names] of edges) {
  const [from, , to] = key.split(' ');
  const upward = order.indexOf(to) > order.indexOf(from);
  if (upward) console.log(`UP  ${key}: ${[...new Set(names)].join(' ')}`);
}
console.log('top-level lets:', statements.filter((statement) => statement.kind === 'let' || statement.kind === 'var').map((statement) => `${statement.startLine}:${statement.declares}`).join(' '));
console.log('non-declaration statements:', statements.filter((statement) => !statement.declares.length).map((statement) => `${statement.startLine}:${statement.type}`).join(' '));
