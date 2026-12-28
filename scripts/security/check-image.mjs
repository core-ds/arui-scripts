import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { reportFindings } from './findings.mjs';

const { IMAGE, RUNNER_TEMP } = process.env;
const input = process.argv[2];
const target = input ? ['--input', input] : ['--image-src', 'docker', IMAGE];
const json = join(RUNNER_TEMP, 'trivy-report.json');
const table = join(RUNNER_TEMP, 'trivy-report.txt');

execFileSync(
    'trivy',
    [
        'image',
        '--scanners',
        'vuln',
        '--severity',
        'HIGH,CRITICAL',
        '--format',
        'json',
        '--output',
        json,
        ...target,
    ],
    { stdio: 'inherit' },
);
execFileSync('trivy', ['convert', '--format', 'table', '--output', table, json], {
    stdio: 'inherit',
});
console.log(readFileSync(table, 'utf8'));

const { Results: results } = JSON.parse(readFileSync(json, 'utf8'));
if (!Array.isArray(results) || !results.length) {
    throw new Error('Trivy returned no scan results.');
}

const severities = results.flatMap((result) =>
    (result.Vulnerabilities ?? []).map((finding) => finding.Severity),
);

reportFindings(`Trivy (${IMAGE})`, severities);
