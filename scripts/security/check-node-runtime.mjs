import { appendFile } from 'node:fs/promises';

import semver from 'semver';

const ADVISORY_INDEX =
    'https://raw.githubusercontent.com/nodejs/security-wg/main/vuln/core/index.json';

const version = semver.valid(process.argv[2]);
if (!version || semver.prerelease(version)) {
    throw new Error('Expected an exact stable Node.js runtime version.');
}

console.log(`Checking Node.js v${version} on Linux against ${ADVISORY_INDEX}`);

const response = await fetch(ADVISORY_INDEX, { signal: AbortSignal.timeout(30_000) });
if (!response.ok) {
    throw new Error(`Node.js advisory index returned HTTP ${response.status}.`);
}

const index = await response.json();
if (!index || typeof index !== 'object' || Array.isArray(index) || !Object.keys(index).length) {
    throw new Error('Expected a non-empty Node.js advisory index.');
}

const matches = Object.entries(index).filter(([id, advisory]) => {
    const { vulnerable, patched, affectedEnvironments } = advisory ?? {};
    if (
        !vulnerable ||
        !semver.validRange(vulnerable) ||
        (patched !== '' && !semver.validRange(patched))
    ) {
        throw new Error(`Invalid version ranges for Node.js advisory ${id}.`);
    }
    if (affectedEnvironments !== undefined && !Array.isArray(affectedEnvironments)) {
        throw new Error(`Invalid platform list for Node.js advisory ${id}.`);
    }

    const appliesToLinux =
        !affectedEnvironments ||
        affectedEnvironments.includes('all') ||
        affectedEnvironments.includes('linux');

    return (
        appliesToLinux &&
        semver.satisfies(version, vulnerable) &&
        (patched === '' || !semver.satisfies(version, patched))
    );
});

if (matches.length === 0) {
    console.log('No matching Node.js core advisories.');
} else {
    const findings = matches.map(([id, { cve, severity, patched, ref }]) => {
        const identifiers = cve?.length ? cve.join(', ') : `Advisory ${id}`;

        return `- ${identifiers} (${severity ?? 'unknown'}). Patched versions: ${
            patched || 'none listed'
        }. ${ref ?? ''}`.trimEnd();
    });

    console.log(findings.join('\n'));
    console.log(
        `::warning title=Node.js runtime advisories::Node.js v${version} matches ${matches.length} core advisories. See the image security artifact.`,
    );

    if (process.env.GITHUB_STEP_SUMMARY) {
        await appendFile(
            process.env.GITHUB_STEP_SUMMARY,
            `\n### Node.js v${version} runtime advisories\n\n${findings.join('\n')}\n`,
        );
    }
}
