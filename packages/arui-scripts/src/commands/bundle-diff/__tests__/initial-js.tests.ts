import os from 'os';
import path from 'path';

import fs from 'fs-extra';

import { createSnapshot } from '../__fixtures__/snapshot';
import { generateBundleDiff } from '../report';

jest.mock('../artifacts', () => ({ generateArtifacts: async () => [] }));

let directory: string;

beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'arui-initial-js-'));
    await fs.ensureDir(path.join(directory, 'diff'));
});

afterEach(async () => {
    await fs.remove(directory);
});

type FixtureOptions = {
    runtimeChunkId?: string;
    appSize?: number;
};

function graph({ runtimeChunkId = 'runtime', appSize = 100 }: FixtureOptions = {}) {
    return {
        assets: [
            { path: 'runtime.js', size: 20, chunks: [runtimeChunkId] },
            { path: 'app.js', size: appSize, chunks: ['app'] },
            { path: 'lazy.js', size: 500, chunks: ['lazy'] },
            { path: 'app.js.map', size: 1000, chunks: [] },
            { path: 'app.js.br', size: 50, chunks: ['app'] },
            { path: 'app.js.gz', size: 70, chunks: ['app'] },
            { path: 'app.css', size: 30, chunks: ['app'] },
        ],
        chunks: [
            { id: 'runtime', initial: true, assets: ['runtime.js'], imported: [] as string[] },
            { id: 'app', initial: true, assets: ['app.js', 'app.css'], imported: [] as string[] },
            { id: 'lazy', initial: false, assets: ['lazy.js'], imported: ['app'] },
        ],
        entrypoints: [
            {
                name: 'app',
                chunks: ['runtime', 'app'],
                assets: ['runtime.js', 'app.js', 'app.css'],
            },
        ],
    };
}

type Clients = Record<string, ReturnType<typeof graph>>;

async function snapshot(name: string, clients: Clients) {
    const bundles = Object.keys(clients).map((client) => ({ name: client, js: 0 }));
    const root = await createSnapshot(directory, name, bundles);

    await Promise.all(
        Object.values(clients).map(async (chunkGraph, index) => {
            const file = path.join(root, `${index}.json`);
            const report = await fs.readJson(file);

            report.data.chunkGraph = chunkGraph;
            await fs.writeJson(file, report);
        }),
    );

    return root;
}

async function compare(current: Clients, baseline?: Clients) {
    const output = path.join(directory, 'diff');

    await generateBundleDiff({
        current: await snapshot('current', current),
        baseline: baseline && (await snapshot('baseline', baseline)),
        output,
    });

    return {
        comment: await fs.readFile(path.join(output, 'comment.md'), 'utf8'),
        summary: await fs.readJson(path.join(output, 'summary.json')),
    };
}

it('keeps standalone JS in total JS only and ignores lazy chunks, CSS and compressed copies', async () => {
    const client = graph();

    client.assets.push({ path: 'copied.js', size: 25, chunks: [] });
    const { comment, summary } = await compare({ client });

    expect(comment).toContain('| 📄 JavaScript | 645 B |\n| 🚀 Initial JavaScript | 120 B |\n');
    expect(summary.current.initialJs).toBe(120);
});

it('includes transitive initial parents once, terminates on cycles and skips async parents', async () => {
    const client = graph();

    client.assets.push({ path: 'vendor.js', size: 200, chunks: ['vendor'] });
    client.chunks.push({
        id: 'vendor',
        initial: true,
        imported: ['runtime'],
        assets: ['vendor.js'],
    });
    client.chunks.find(({ id }) => id === 'app')!.imported = ['vendor', 'lazy'];
    client.chunks.find(({ id }) => id === 'runtime')!.imported = ['vendor'];
    client.entrypoints = [{ name: 'app', chunks: ['app'], assets: ['app.js', 'app.css'] }];
    const { comment, summary } = await compare({ client }, { client: graph() });

    expect(comment).toContain('| 🚀 Initial JavaScript | 320 B | 120 B | 🔴 +200 B (+166.7%) |');
    expect(summary.current.initialJs).toBe(320);
});

it.each<[string, ReturnType<typeof graph>]>([
    ['unknown chunk', graph({ runtimeChunkId: 'unknown' })],
    ['wrong existing chunk', graph({ runtimeChunkId: 'lazy' })],
    [
        'entry missing a runtime chunk',
        {
            ...graph(),
            entrypoints: [{ name: 'app', chunks: ['app'], assets: ['app.js', 'runtime.js'] }],
        },
    ],
    [
        'entry missing an asset',
        {
            ...graph(),
            entrypoints: [{ name: 'app', chunks: ['app', 'runtime'], assets: ['app.js'] }],
        },
    ],
    [
        'entry with unknown chunk',
        { ...graph(), entrypoints: [{ name: 'app', chunks: ['bad'], assets: ['app.js'] }] },
    ],
    [
        'missing parent',
        { ...graph(), chunks: graph().chunks.map((c) => ({ ...c, imported: ['missing'] })) },
    ],
    [
        'asset missing a chunk',
        {
            ...graph(),
            assets: graph().assets.map((asset) =>
                asset.path === 'app.js' ? { ...asset, chunks: [] } : asset,
            ),
        },
    ],
    [
        'chunk missing an asset',
        { ...graph(), chunks: graph().chunks.map((chunk) => ({ ...chunk, assets: [] })) },
    ],
])('does not report a reduction with inconsistent links: %s', async (_reason, client) => {
    const { comment, summary } = await compare({ client }, { client: graph() });

    expect(comment).not.toContain('Initial JavaScript');
    expect(comment).toContain('| 📄 JavaScript | 620 B | 620 B | ⚪ 0 B (0.0%) |');
    expect(summary.current).not.toHaveProperty('initialJs');
});

it('keeps measured zero distinct from a missing baseline', async () => {
    const client = graph({ appSize: 0 });

    client.assets.find(({ path: file }) => file === 'runtime.js')!.size = 0;
    const { comment } = await compare({ client: graph() }, { client });

    expect(comment).toContain('| 🚀 Initial JavaScript | 120 B | 0 B | 🔴 +120 B (new) |');
});

it('matches entries by name and counts a shared runtime once per entry and once in the total', async () => {
    const client = graph();

    client.assets.push({ path: 'admin.js', size: 200, chunks: ['admin'] });
    client.chunks.push({ id: 'admin', initial: true, assets: ['admin.js'], imported: [] });
    client.entrypoints.unshift({
        name: 'admin|panel',
        chunks: ['runtime', 'admin'],
        assets: ['runtime.js', 'admin.js'],
    });
    const { comment, summary } = await compare({ client }, { client: graph() });

    expect(comment).toContain(
        '| 🚀 Initial JavaScript · `client` / `app` | 120 B | 120 B | ⚪ 0 B (0.0%) |',
    );
    expect(comment).toContain(
        '| 🚀 Initial JavaScript · `client` / `admin\\|panel` | 220 B | — | — |',
    );
    expect(summary.current).toMatchObject({
        initialJs: 320,
        initialJsByEntry: [
            { client: 'client', entry: 'admin|panel', size: 220 },
            { client: 'client', entry: 'app', size: 120 },
        ],
    });
});

it('matches clients by name regardless of order', async () => {
    const { comment, summary } = await compare(
        { other: graph({ appSize: 50 }), client: graph() },
        { client: graph(), other: graph() },
    );

    expect(comment).toContain(
        '| 🚀 Initial JavaScript · `other` / `app` | 70 B | 120 B | 🟢 -50 B (-41.7%) |',
    );
    expect(comment).toContain(
        '| 🚀 Initial JavaScript · `client` / `app` | 120 B | 120 B | ⚪ 0 B (0.0%) |',
    );
    expect(summary.current.initialJs).toBe(190);
});

it('isolates broken clients on both sides without reporting a partial total', async () => {
    const missing = graph({ runtimeChunkId: 'unknown' });
    const { comment, summary } = await compare(
        { a: graph(), b: missing, c: graph() },
        { a: graph(), b: graph(), c: missing },
    );

    expect(comment).toContain('· `a` / `app` | 120 B | 120 B | ⚪ 0 B (0.0%) |');
    expect(comment).not.toContain('· `b` /');
    expect(comment).toContain('· `c` / `app` | 120 B | — | — |');
    expect(summary.current).not.toHaveProperty('initialJs');
    expect(summary.baseline).not.toHaveProperty('initialJs');
});

it('keeps the name of the only valid client when a sibling is broken', async () => {
    const { comment } = await compare({ a: graph(), b: graph({ runtimeChunkId: 'missing' }) });

    expect(comment).toContain('· `a` / `app` | 120 B |');
});

it('shows client totals without comparing them with a single entry when names are unavailable', async () => {
    const unnamed = { ...graph(), entrypoints: [] };
    const { comment } = await compare(
        { a: graph(), b: unnamed, c: graph() },
        { a: graph(), b: graph(), c: unnamed },
    );

    expect(comment).toContain('· `a` / `app` | 120 B | 120 B | ⚪ 0 B (0.0%) |');
    expect(comment).toContain('· `b` | 120 B | — | — |');
    expect(comment).toContain('· `c` / `app` | 120 B | — | — |');
});

it('retains a valid entry if the same client also has a broken entry', async () => {
    const client = graph();

    client.entrypoints.push({ name: 'invalid', chunks: ['missing'], assets: [] });
    const { comment, summary } = await compare({ client }, { client: graph() });

    expect(comment).toContain('· `client` / `app` | 120 B | 120 B | ⚪ 0 B (0.0%) |');
    expect(comment).not.toContain('invalid');
    expect(summary.current).not.toHaveProperty('initialJs');
});

it('does not merge duplicate entry names or hide other clients', async () => {
    const duplicate = graph();

    duplicate.entrypoints.push(...duplicate.entrypoints);
    const { comment } = await compare({ duplicate, ok: graph() });

    expect(comment).toContain('· `ok` / `app` | 120 B |');
    expect(comment).not.toContain('duplicate');
});

it('retains the current measurement when baseline JS links are broken', async () => {
    const { comment } = await compare(
        { client: graph() },
        { client: graph({ runtimeChunkId: 'unknown' }) },
    );

    expect(comment).toContain('| 🚀 Initial JavaScript | 120 B | — | — |');
});
