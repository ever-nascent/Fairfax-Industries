// Prints each top-level statement of a file as name@line, so cut points can be chosen.
const { analyse } = require('./deps');
for (const file of process.argv.slice(2)) {
  const { statements } = analyse(file);
  console.log(`${file}\n${statements.map((statement) => `${statement.declares[0] ?? statement.type.slice(0, 4)}@${statement.startLine}`).join(' ')}`);
}
