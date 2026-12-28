import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

async function runCheck(t, command, output, status, args = []) {
    const dir = await mkdtemp(join(tmpdir(), 'security-check-'));
    t.after(() => rm(dir, { recursive: true, force: true }));

    const script = command === 'trivy' ? 'check-image' : 'audit-dependencies';
    const file = fileURLToPath(new URL(`./security/${script}.mjs`, import.meta.url));
    const stub =
        command === 'trivy'
            ? `case "$1" in
    image)
        case " $* " in *" --severity HIGH,CRITICAL "*) ;; *) exit 2 ;; esac
        case " $* " in
            *" --input /test/oci "*|*" --image-src docker example:test "*) ;;
            *) exit 2 ;;
        esac
        echo "$REPORT" > "$RUNNER_TEMP/trivy-report.json" ;;
    convert) echo table > "$RUNNER_TEMP/trivy-report.txt" ;;
    *) exit 2 ;;
esac`
            : `[ "$*" = "npm audit --all --recursive --severity high --json" ] || exit 2
echo "$REPORT"`;
    await writeFile(join(dir, command), `#!/bin/sh\n${stub}\nexit ${status}\n`, { mode: 0o755 });
    const summary = join(dir, 'summary');
    const result = spawnSync(process.execPath, [file, ...args], {
        encoding: 'utf8',
        env: {
            PATH: dir,
            RUNNER_TEMP: dir,
            GITHUB_STEP_SUMMARY: summary,
            IMAGE: 'example:test',
            REPORT: output,
        },
    });

    return { ...result, summary };
}

function makeReport(command, levels) {
    if (command === 'trivy') {
        const vulnerabilities = levels.map((level) => ({ Severity: level }));
        return JSON.stringify({ Results: [{}, { Vulnerabilities: vulnerabilities }] });
    }

    return levels
        .map((level) => {
            const children = {
                Severity: level.toLowerCase(),
                Issue: 'Test advisory',
                'Tree Versions': ['1.0.0'],
                URL: 'https://example.org',
            };
            return JSON.stringify({ value: 'sample', children });
        })
        .join('\n');
}

for (const command of ['trivy', 'yarn']) {
    for (const levels of [[], ['HIGH'], ['CRITICAL'], ['HIGH', 'CRITICAL']]) {
        test(`${command} handles ${levels.join(' + ') || 'a clean report'}`, async (t) => {
            const output = makeReport(command, levels);
            const status = command === 'yarn' && levels.length ? 1 : 0;
            const result = await runCheck(t, command, output, status);
            const critical = levels.includes('CRITICAL');
            const high = levels.includes('HIGH');

            const blocked = critical && command === 'trivy';
            assert.equal(result.status, blocked ? 1 : 0, result.stderr);
            assert.equal(/::warning::.*HIGH: 1/.test(result.stdout), high);
            assert.equal(/::warning::.*CRITICAL: 1/.test(result.stdout), critical && !blocked);
            assert.equal(result.stdout.includes('::error::'), blocked);
            const summary = await readFile(result.summary, 'utf8');
            assert.ok(summary.includes(`HIGH: ${Number(high)}, CRITICAL: ${Number(critical)}`));
        });
    }

    test(`${command} errors block publication`, async (t) => {
        const result = await runCheck(t, command, '{"type":"error"}', 1);
        assert.equal(result.status, 1);
        assert.doesNotMatch(result.stdout, /::warning::/);
    });
}

test('a missing Trivy result blocks publication', async (t) => {
    const result = await runCheck(t, 'trivy', '{"Results":[]}', 0);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /no scan results/);
});

test('Trivy applies the same policy to an OCI layout', async (t) => {
    const report = makeReport('trivy', ['HIGH', 'CRITICAL']);
    const result = await runCheck(t, 'trivy', report, 0, ['/test/oci']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /::warning::/);
    assert.match(result.stdout, /::error::/);
});

test('Yarn errors alongside findings still fail the audit', async (t) => {
    const report = makeReport('yarn', ['CRITICAL']);
    const result = await runCheck(t, 'yarn', `${report}\n{"type":"error"}`, 1);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unexpected Yarn audit result/);
});
