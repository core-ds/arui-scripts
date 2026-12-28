import { spawnSync } from 'node:child_process';

import { reportFindings } from './findings.mjs';

const { status, error, stdout } = spawnSync(
    'yarn',
    ['npm', 'audit', '--all', '--recursive', '--severity', 'high', '--json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 32 * 1024 * 1024 },
);

if (error) {
    throw error;
}

const reports = stdout
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));

// Yarn 4 returns 1 for both findings and audit failures. Only accept complete advisory records.
if (
    status !== (reports.length ? 1 : 0) ||
    reports.some(
        ({ value, children }) => !value || !['high', 'critical'].includes(children?.Severity),
    )
) {
    console.error(stdout);
    throw new Error('Unexpected Yarn audit result.');
}

for (const { value, children } of reports) {
    console.log(
        `[${children.Severity}] ${value} ${children['Tree Versions']} — ${children.Issue} ${children.URL}`,
    );
}

reportFindings(
    'npm audit',
    reports.map(({ children }) => children.Severity),
    { blockCritical: false },
);
