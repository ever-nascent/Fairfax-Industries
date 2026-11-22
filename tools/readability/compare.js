// Proves a change to Hero Farming did not change the game: the last commit and the working tree must roll the same
// Descend rooms and fight the same fights.
//   node tools/readability/compare.js
// It checks the last commit out into a temp folder, runs both comparisons, then removes the folder.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.join(__dirname, '..', '..');
const committedCopy = fs.mkdtempSync(path.join(os.tmpdir(), 'shopkeeper-committed-'));
const dataFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'shopkeeper-compare-data-'));
const git = (...gitArguments) => spawnSync('git', gitArguments, { cwd: repoRoot, encoding: 'utf8' });

// Runs one comparison script. The committed copy has no node_modules, so it borrows the working tree's.
function runComparison(scriptName) {
  const comparison = spawnSync(
    process.execPath,
    ['--require', './test/setup.js', path.join(__dirname, scriptName), committedCopy, repoRoot],
    {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, DATA_DIR: dataFolder, NODE_PATH: path.join(repoRoot, 'node_modules') },
    },
  );
  const lastLines = `${comparison.stdout}${comparison.stderr}`.trim().split(/\r?\n/).slice(-12).join('\n');
  console.log(lastLines);
  return comparison.status === 0;
}

const added = git('worktree', 'add', '--detach', committedCopy, 'HEAD');
if (added.status !== 0) throw new Error(`could not check out the last commit: ${added.stderr}`);
try {
  const results = ['cmp-descent.js', 'cmp-fights.js'].map(runComparison);
  if (results.includes(false)) process.exitCode = 1;
} finally {
  git('worktree', 'remove', '--force', committedCopy);
  fs.rmSync(dataFolder, { recursive: true, force: true });
}
