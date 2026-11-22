// Runs the tests and compares the failing checks with the saved list in baseline-failing-checks.txt.
//   node tools/readability/check.js          reports checks that fail now and did not before, and ones now fixed
//   node tools/readability/check.js --save   saves today's failing checks as the new list
// It hides nothing: `npm test` still shows every failure. The list only tells old failures from new ones.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const BASELINE_FILE = path.join(__dirname, 'baseline-failing-checks.txt');
// These fail at random on untouched code. Run the check again before blaming an edit.
const FLAKY_CHECKS = [
  'Shotgun Roulette against Silver: the best simple plan stays under 100%',
  'View Enemy Build: target screens',
  'encounters: a rival shows on the result with Fight / Walk Away',
];

// The failing test files and check names in a test run's output, sorted.
function failingChecks(testOutput) {
  const isFailureLine = (line) => /^✖ [a-zA-Z]+ \(/.test(line) || /^\s+- \S/.test(line);
  const withoutTiming = (line) => line.replace(/ \([0-9.]+ms\)/, '').trim();
  return [...new Set(testOutput.split(/\r?\n/).filter(isFailureLine).map(withoutTiming))].sort();
}

const isFlaky = (check) => FLAKY_CHECKS.some((flakyCheck) => check.includes(flakyCheck));

const testRun = spawnSync(process.execPath, ['--require', './test/setup.js', '--test'], {
  cwd: path.join(__dirname, '..', '..'),
  encoding: 'utf8',
  maxBuffer: 256 * 1024 * 1024,
});
const failingNow = failingChecks(`${testRun.stdout}\n${testRun.stderr}`);

if (process.argv.includes('--save')) {
  fs.writeFileSync(BASELINE_FILE, `${failingNow.join('\n')}\n`);
  console.log(`Saved ${failingNow.length} failing lines as the baseline.`);
  return;
}

const failedBefore = new Set(fs.readFileSync(BASELINE_FILE, 'utf8').split(/\r?\n/).filter(Boolean));
const newFailures = failingNow.filter((check) => !failedBefore.has(check));
const nowPassing = [...failedBefore].filter((check) => !failingNow.includes(check));

if (nowPassing.length) console.log(`Now passing:\n${nowPassing.join('\n')}\n`);
if (!newFailures.length) {
  console.log('SAME AS BASELINE: nothing fails that did not fail before.');
  return;
}
console.log(`NEW FAILURES:\n${newFailures.map((check) => (isFlaky(check) ? `${check}   <- known to fail at random, run again` : check)).join('\n')}`);
process.exitCode = 1;
