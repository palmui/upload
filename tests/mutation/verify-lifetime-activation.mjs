import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// Require real assertion failures from two known resource-retention mutants
// before trusting the combined functional and ownership mutation runner.
const file = 'dist/queue.js';
const source = readFileSync(file, 'utf8');
const lines = source.split('\n');
const controls = [
  { name: 'retire pending transport', marker: line => line.includes('const abort = () => { progress.detach(); resolve(cancelled); };'), original: 'resolve(cancelled);', reason: /owning path after (?:cancelled|destroyed)/ },
  { name: 'detach completed progress', marker: line => line.trim() === 'progress.detach();', original: 'progress.detach();', reason: /owning path after (?:fulfilled|rejected)/ },
];
for (const control of controls) {
  const matches = lines.flatMap((line, index) => control.marker(line) ? [index + 1] : []);
  assert.equal(matches.length, 1, 'Expected one compiled location for ' + control.name);
  control.line = matches[0];
}
const config = JSON.parse(readFileSync('stryker.config.json', 'utf8'));
assert.match(config.commandRunner.command, /&& node --test --test-concurrency=1 tests\/lifetime\/retention\.test\.mjs$/);
const reportFile = 'reports/lifetime-activation.json';
const configFile = 'stryker.lifetime-activation.config.json';
const calibration = {
  ...config,
  mutate: controls.map(c => `${file}:${c.line}-${c.line}`),
  jsonReporter: { fileName: reportFile },
};
rmSync(reportFile, {force:true});
writeFileSync(configFile, JSON.stringify(calibration, null, 2));
try {
  const run = spawnSync('./node_modules/.bin/stryker', ['run', configFile], { stdio: 'inherit' });
  assert.ifError(run.error);
  assert.equal(run.status, 0, 'Calibration runner failed');
  const report = JSON.parse(readFileSync(reportFile, 'utf8'));
  const result = report.files[file];
  assert.ok(result, 'Missing calibrated module');
  assert.equal(result.source, source, 'Calibration used a different compiled revision');
  for (const control of controls) {
    const matches = result.mutants.filter(m => {
      const {start, end} = m.location;
      return m.mutatorName === 'CallExpression' && m.replacement === ';' &&
        start.line === control.line && end.line === control.line &&
        lines[start.line - 1].slice(start.column - 1, end.column - 1) === control.original;
    });
    assert.equal(matches.length, 1, 'Missing or ambiguous calibration mutant: ' + control.name);
    const mutant = matches[0];
    assert.equal(mutant.status, 'Killed', 'Ownership diagnostic did not detect ' + control.name);
    assert.match(mutant.statusReason ?? '', control.reason, 'Expected an ownership assertion failure, not a runner failure');
    console.log('LIFETIME_ACTIVATION_CONTROL', JSON.stringify({name: control.name, id: mutant.id, status: mutant.status, line: control.line}));
  }
} finally {
  rmSync(configFile, {force:true});
  assert.equal(readFileSync(file, 'utf8'), source, 'Calibration altered the compiled baseline');
}
