import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { createContext, runInContext } from 'vm';

import { rspack } from '@rspack/core';
import { RspackManifestPlugin } from 'rspack-manifest-plugin';

import { configs } from '../app-configs';
import { patchMainRspackConfigForModules } from '../modules';

describe('client rspack worker chunk loading with Module Federation', () => {
    const { assetsPath, modules, publicPath } = configs;
    let fixtureDir: string;

    beforeEach(() => {
        fixtureDir = mkdtempSync(path.join(tmpdir(), 'arui-scripts-workers-'));

        configs.modules = { shared: {} };
    });

    afterEach(() => {
        Object.assign(configs, { assetsPath, modules, publicPath });
        rmSync(fixtureDir, { recursive: true, force: true });
    });

    const workerCases = [
        ['Worker', 'assets'],
        ['SharedWorker', 'assets'],
        ['Worker', 'static/client'],
        ['SharedWorker', 'static/client'],
    ];

    it.each(workerCases)('%s loads chunks under %s', async (workerType, workerAssetsPath) => {
        const assetPrefix = `${workerAssetsPath}/`;
        const entryPath = path.join(fixtureDir, 'main.js');
        const outputPath = path.join(fixtureDir, workerAssetsPath);
        const documentBaseUrl = 'https://example.test/platform/logistics-admin/';
        const assetsUrl = new URL(assetPrefix, documentBaseUrl);
        const mainScriptUrl = new URL('main.js', assetsUrl);
        const chunkFilename = 'worker-dependency.chunk.js';

        configs.assetsPath = workerAssetsPath;
        configs.publicPath = assetPrefix;

        writeFileSync(
            entryPath,
            `new ${workerType}(new URL('./worker.js', import.meta.url), { type: 'module' });`,
        );

        writeFileSync(
            path.join(fixtureDir, 'worker.js'),
            `self.workerResult = import(/* webpackChunkName: 'worker-dependency' */ './dependency.js')
                .then(({ default: message }) => message);`,
        );

        writeFileSync(path.join(fixtureDir, 'dependency.js'), 'export default "worker ready";');

        const config = patchMainRspackConfigForModules(
            {
                context: configs.cwd,
                mode: 'production',
                target: 'web',
                entry: entryPath,
                module: { rules: [] },
                plugins: [new RspackManifestPlugin({})],
                output: {
                    path: outputPath,
                    filename: '[name].js',
                    chunkFilename: '[name].chunk.js',
                },
                optimization: { minimize: false },
            },
            'both',
        );

        await new Promise<void>((resolve, reject) => {
            rspack(config, (error, stats) => {
                if (error) {
                    reject(error);
                } else if (stats?.hasErrors()) {
                    reject(new Error(stats.toString({ all: false, errors: true })));
                } else {
                    resolve();
                }
            });
        });

        const createWorker = jest.fn<void, [URL]>();
        const mainContext = createContext({
            URL,
            location: mainScriptUrl,
            [workerType]: createWorker,
        });

        mainContext.self = mainContext;
        mainContext.window = mainContext;
        mainContext.document = {
            baseURI: documentBaseUrl,
            currentScript: { tagName: 'SCRIPT', src: mainScriptUrl.href },
            defaultView: mainContext,
        };

        runInContext(readFileSync(path.join(outputPath, 'main.js'), 'utf8'), mainContext);

        expect(createWorker).toHaveBeenCalledTimes(1);

        const [[workerUrl]] = createWorker.mock.calls;
        const workerContext = createContext({ URL, location: workerUrl });
        const importScripts = jest.fn((script: string) => {
            const chunkUrl = new URL(script, workerUrl);

            expect(chunkUrl.href).toBe(new URL(chunkFilename, assetsUrl).href);
            runInContext(
                readFileSync(path.join(outputPath, path.basename(chunkUrl.pathname)), 'utf8'),
                workerContext,
            );
        });

        workerContext.importScripts = importScripts;
        workerContext.self = workerContext;

        runInContext(
            readFileSync(path.join(outputPath, path.basename(workerUrl.pathname)), 'utf8'),
            workerContext,
        );

        await expect(workerContext.workerResult).resolves.toBe('worker ready');

        expect(importScripts).toHaveBeenCalledTimes(1);

        const manifest = JSON.parse(readFileSync(path.join(outputPath, 'manifest.json'), 'utf8'));

        expect(manifest['main.js']).toBe(`${assetPrefix}main.js`);
        expect(Object.values(manifest)).toContain(`${assetPrefix}${chunkFilename}`);
    });
});
