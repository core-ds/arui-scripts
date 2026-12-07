import { type Configuration } from '@rspack/core';

import { configs } from '../app-configs';
import { MODULES_SEPARATE_BUILD_NAME } from '../modules';
import { createClientRspackConfig } from '../rspack.client';

type CacheGroups = Record<string, { test?: unknown } | false | undefined>;

function getCacheGroups(config?: Configuration): CacheGroups | undefined {
    const splitChunks = config?.optimization?.splitChunks;

    if (!splitChunks) {
        return undefined;
    }

    return splitChunks.cacheGroups as CacheGroups | undefined;
}

describe('client rspack config for modules', () => {
    const originalModules = configs.modules;
    const originalNormalizedName = configs.normalizedName;

    afterEach(() => {
        configs.modules = originalModules;
        configs.normalizedName = originalNormalizedName;
    });

    it('isolates separate wmf build runtime from main application runtime', () => {
        configs.normalizedName = 'test_app';
        configs.modules = {
            exposes: {
                testModule: './src/modules/test-module',
            },
            shared: {},
            options: {
                useSeparateBuild: true,
            },
        };

        const clientConfig = createClientRspackConfig('prod') as Configuration[];
        const mainConfig = clientConfig.find((config) => !config.name);
        const wmfConfig = clientConfig.find(
            (config) => config.name === MODULES_SEPARATE_BUILD_NAME,
        );

        expect(wmfConfig?.output).toMatchObject({
            uniqueName: 'test_app_wmf',
            chunkLoadingGlobal: 'rspackChunktest_app_wmf',
        });
        expect(mainConfig?.output).not.toMatchObject({
            chunkLoadingGlobal: 'rspackChunktest_app_wmf',
        });
    });

    const setupModules = (options: {
        useSeparateBuild: boolean;
        optimizeModuleChunks?: boolean;
    }) => {
        configs.normalizedName = 'test_app';
        configs.modules = {
            exposes: {
                testModule: './src/modules/test-module',
            },
            shared: {},
            options,
        };

        const clientConfig = createClientRspackConfig('prod') as Configuration[];

        return clientConfig.find((config) => config.name === MODULES_SEPARATE_BUILD_NAME);
    };

    it('keeps the default splitChunks when the flag is not set', () => {
        const wmfConfig = setupModules({ useSeparateBuild: true });
        const cacheGroups = getCacheGroups(wmfConfig);

        expect(cacheGroups?.commons).toBeTruthy();
        expect(cacheGroups?.vendor).toBeTruthy();
        expect(cacheGroups?.main).toBeUndefined();
    });

    it('collapses wmf build into a single main cache group when enabled', () => {
        const wmfConfig = setupModules({ useSeparateBuild: true, optimizeModuleChunks: true });
        const splitChunks = wmfConfig?.optimization?.splitChunks;

        expect(splitChunks).toBeTruthy();
        expect(splitChunks).toHaveProperty('cacheGroups.commons', false);
        expect(splitChunks).toHaveProperty('cacheGroups.main.name', 'wmf-main');
        expect(splitChunks).toHaveProperty('cacheGroups.main.chunks', 'all');
    });

    it('keeps shared fallback libraries out of the main cache group', () => {
        const wmfConfig = setupModules({ useSeparateBuild: true, optimizeModuleChunks: true });
        const cacheGroups = getCacheGroups(wmfConfig);
        const isInMainGroup = (request: string) => {
            const mainGroup = cacheGroups?.main;
            const test = mainGroup ? mainGroup.test : undefined;

            return (
                typeof test === 'function' &&
                (test as (module: { nameForCondition: () => string }) => boolean)({
                    nameForCondition: () => request,
                })
            );
        };

        expect(isInMainGroup('/app/src/modules/test-module/index.ts')).toBe(true);
        expect(isInMainGroup('/app/node_modules/lodash/isNil.js')).toBe(true);
        expect(isInMainGroup('/app/node_modules/react/index.js')).toBe(false);
        expect(isInMainGroup('/app/node_modules/react/cjs/react.production.min.js')).toBe(false);
        expect(isInMainGroup('/app/node_modules/react-dom/index.js')).toBe(false);
        expect(isInMainGroup('/app/node_modules/scheduler/index.js')).toBe(false);
        // Подмодули react/react-dom в shared-фолбэк не входят и идут в основной чанк,
        // иначе для них образуется отдельный асинхронный чанк, который грузится всегда.
        expect(isInMainGroup('/app/node_modules/react/jsx-runtime.js')).toBe(true);
        expect(isInMainGroup('/app/node_modules/react-dom/client.js')).toBe(true);
    });

    it('keeps the default splitChunks when optimization is disabled', () => {
        const wmfConfig = setupModules({ useSeparateBuild: true, optimizeModuleChunks: false });
        const cacheGroups = getCacheGroups(wmfConfig);

        expect(cacheGroups?.commons).toBeTruthy();
        expect(cacheGroups?.vendor).toBeTruthy();
        expect(cacheGroups?.main).toBeUndefined();
    });

    it('keeps the default splitChunks for the main application config', () => {
        setupModules({ useSeparateBuild: true, optimizeModuleChunks: true });

        const clientConfig = createClientRspackConfig('prod') as Configuration[];
        const mainConfig = clientConfig.find(
            (config) => config.name !== MODULES_SEPARATE_BUILD_NAME,
        );
        const cacheGroups = getCacheGroups(mainConfig);

        expect(cacheGroups?.commons).toBeTruthy();
        expect(cacheGroups?.main).toBeUndefined();
    });
});
