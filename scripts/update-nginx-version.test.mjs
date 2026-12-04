import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { readMainlineVersion, updateFiles } from './update-nginx-version.mjs';

const repo = new URL('../', import.meta.url);
const workflowPath = '.github/workflows/alpine-nginx-slim.yml';
const paths = [
    'packages/alpine-node-nginx/Dockerfile',
    'packages/alpine-node-nginx/Dockerfile-slim',
    'packages/alpine-node-nginx/Dockerfile-nginx-slim',
    workflowPath,
    'packages/alpine-node-nginx/README.md',
];

const downloadPage = `
    <h4>Mainline version</h4>
    <a href="/download/nginx-1.31.10.tar.gz">Source</a>
    <a href="/download/nginx-1.31.10.tar.gz.asc">PGP</a>
    <a href="/download/nginx-1.31.10.zip">Windows</a>
    <h4>Stable version</h4>
    <a href="/download/nginx-1.30.12.tar.gz">Source</a>
`;

async function fixture(t) {
    const directory = await mkdtemp(join(tmpdir(), 'nginx-version-test-'));
    const root = pathToFileURL(`${directory}/`);

    t.after(() => rm(directory, { recursive: true, force: true }));
    await Promise.all(paths.map((path) => cp(new URL(path, repo), new URL(path, root))));

    const contents = () => Promise.all(paths.map((path) => readFile(new URL(path, root), 'utf8')));
    const before = await contents();
    const [, current] = before[0].match(/^ENV NGINX_VERSION[ =](\d+\.\d+\.\d+)$/m);
    const next = current.replace(/\d+$/, (patch) => Number(patch) + 1);

    return { root, current, next, contents, before };
}

test('finds the mainline source archive among the download links', () => {
    assert.equal(readMainlineVersion(downloadPage), '1.31.10');
});

test('rejects a missing or ambiguous mainline source archive', () => {
    const missing = downloadPage.replace('1.31.10.tar.gz"', '1.31.10-rc.1.tar.gz"');
    const ambiguous = downloadPage.replace(
        '<h4>Stable version</h4>',
        '<a href="/download/nginx-1.31.11.tar.gz">Source</a><h4>Stable version</h4>',
    );

    assert.throws(() => readMainlineVersion(missing), /Expected one nginx mainline source archive/);
    assert.throws(
        () => readMainlineVersion(ambiguous),
        /Expected one nginx mainline source archive/,
    );
});

test('updates all five version pins and reports no changes on rerun', async (t) => {
    const { root, current, next, contents, before } = await fixture(t);

    assert.deepEqual(await updateFiles(root, next), { current, latest: next, files: paths });
    const after = before.map((source) => source.replace(current, next));

    assert.deepEqual(await contents(), after);
    assert.deepEqual(await updateFiles(root, next), { current: next, latest: next, files: [] });
    assert.deepEqual(await contents(), after);
});

test('dry-run reports all version pins without writing files', async (t) => {
    const { root, current, next, contents, before } = await fixture(t);

    assert.deepEqual(await updateFiles(root, next, { dryRun: true }), {
        current,
        latest: next,
        files: paths,
    });
    assert.deepEqual(await contents(), before);
});

test('does not downgrade the pinned version', async (t) => {
    const { root, current, contents, before } = await fixture(t);

    assert.deepEqual(await updateFiles(root, '0.0.1'), { current, latest: '0.0.1', files: [] });
    assert.deepEqual(await contents(), before);
});

test('leaves all files intact when one version pin disagrees', async (t) => {
    const { root, current, next, contents } = await fixture(t);
    const workflow = new URL(workflowPath, root);
    const original = await readFile(workflow, 'utf8');

    await writeFile(workflow, original.replace(current, '0.0.1'));
    const before = await contents();

    await assert.rejects(updateFiles(root, next), /alpine-nginx-slim\.yml is 0\.0\.1/);
    assert.deepEqual(await contents(), before);
});
