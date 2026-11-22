// Prints what stands in the way of splitting a file: big statements, top-level lets, loose statements, the exports' form.
const { analyse } = require('./deps');
for (const file of process.argv.slice(2)) {
  const { statements, source } = analyse(file);
  const big = statements.filter((statement) => statement.endLine - statement.startLine > 120).map((statement) => `${statement.declares[0] ?? statement.type}@${statement.startLine}-${statement.endLine}`);
  const lets = statements.filter((statement) => statement.kind === 'let' || statement.kind === 'var').map((statement) => `${statement.startLine}:${statement.declares}`);
  const loose = statements.filter((statement) => !statement.declares.length).map((statement) => `${statement.startLine}:${statement.type}`);
  console.log(`${file}\n  statements ${statements.length}; big: ${big.join(' ') || 'none'}\n  lets: ${lets.join(' ') || 'none'}\n  loose: ${loose.join(' ')}`);
}
