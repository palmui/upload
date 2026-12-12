import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// Run inside the isolated mutation project before the unrestricted DOM profile.
// These are calibration controls, not additional mutations in the score.
const file = 'dist/dom.js';
const source = readFileSync(file, 'utf8');
const lines = source.split('\n');
const controls = [
  { name: 'static clip path', marker: 'M15 7l-6.5 6.5a1.5', original: /^"M15 7l-6\.5 /, assertion: /toHaveAttribute/ },
  { name: 'runtime decorative aria-hidden', marker: "svg.setAttribute('aria-hidden', 'true');", original: /^'true'$/, assertion: /toHaveAttribute/ },
];
for (const control of controls) {
  const matches = lines.flatMap((line, index) => line.includes(control.marker) ? [index + 1] : []);
  assert.equal(matches.length, 1, 'Expected one compiled location for ' + control.name);
  control.line = matches[0];
}
const config = JSON.parse(readFileSync('stryker.config.json', 'utf8'));
const reportFile = 'reports/dom-activation.json';
const configFile = 'stryker.activation.config.json';
const title = 'native upload affordances share the exact decorative outline geometry';
const calibration = {
  ...config,
  mutate: controls.map(c => `${file}:${c.line}-${c.line}`),
  commandRunner: { command: config.commandRunner.command + ` --grep "${title}"` },
  jsonReporter: { fileName: reportFile },
};
// Never accept stale results from an earlier calibration attempt.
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
      return m.mutatorName === 'StringLiteral' && m.replacement === '""' &&
        start.line === control.line && end.line === control.line &&
        control.original.test(lines[start.line - 1].slice(start.column - 1, end.column - 1));
    });
    assert.equal(matches.length, 1, 'Missing or ambiguous calibration mutant: ' + control.name);
    const mutant = matches[0];
    assert.equal(mutant.status, 'Killed', 'Browser did not detect ' + control.name);
    assert.match(mutant.statusReason ?? '', control.assertion, 'Expected the real browser assertion to fail');
    assert.match(mutant.statusReason ?? '', /Expected.*(?:string|value)|Expected:/i);
    assert.match(mutant.statusReason ?? '', /Received/i);
    console.log('DOM_ACTIVATION_CONTROL', JSON.stringify({name: control.name, id: mutant.id, status: mutant.status, line: control.line}));
  }
} finally {
  rmSync(configFile, {force:true});
  assert.equal(readFileSync(file, 'utf8'), source, 'Calibration altered the compiled baseline');
}
