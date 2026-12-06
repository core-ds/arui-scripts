import { type Configuration } from '@rspack/core';

import { configs } from '../app-configs';
import { MODULES_SEPARATE_BUILD_NAME } from '../modules';
import { processAssetsPluginOutput } from '../process-assets-plugin-output';
import { createClientRspackConfig } from '../rspack.client';

describe('client rspack config for modules', () => {
    const { assetsPath, modules, normalizedName, publicPath } = configs;

    afterEach(() => {
        Object.assign(configs, { assetsPath, modules, normalizedName, publicPath });
    });

    it.each(['assets', 'static/client'])(
        'uses auto for shared-only modules with assetsPath %s and keeps manifest URLs relative',
        (customAssetsPath) => {
            configs.assetsPath = customAssetsPath;
            configs.publicPath = `${customAssetsPath}/`;
            configs.modules = { shared: {} };

            const clientConfig = createClientRspackConfig('prod') as Configuration;
            const manifest = JSON.parse(
                processAssetsPluginOutput({ main: { js: 'auto/main.js' } }),
            );

            expect(clientConfig.output?.publicPath).toBe('auto');
            expect(configs.publicPath).toBe(`${customAssetsPath}/`);
            expect(manifest.main.js).toBe(`${customAssetsPath}/main.js`);
        },
    );

    it.each([
        ['assets', 'https://cdn.example.test/assets/'],
        ['assets', '//cdn.example.test/assets/'],
        ['/assets', '/assets/'],
        ['assets', '../static/'],
    ])('keeps publicPath %s → %s for shared-only modules', (customAssetsPath, customPublicPath) => {
        configs.assetsPath = customAssetsPath;
        configs.publicPath = customPublicPath;
        configs.modules = { shared: {} };

        const clientConfig = createClientRspackConfig('prod') as Configuration;

        expect(clientConfig.output?.publicPath).toBe(customPublicPath);
    });

    it('keeps the default relative publicPath when Module Federation is not configured', () => {
        configs.assetsPath = 'assets';
        configs.publicPath = 'assets/';
        configs.modules = null;

        const clientConfig = createClientRspackConfig('prod') as Configuration;

        expect(clientConfig.output?.publicPath).toBe('assets/');
    });

    it('isolates separate wmf build runtime from main application runtime', () => {
        configs.normalizedName = 'test_app';
        configs.publicPath = 'https://cdn.example.test/assets/';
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
            publicPath: 'auto',
            uniqueName: 'test_app_wmf',
            chunkLoadingGlobal: 'rspackChunktest_app_wmf',
        });
        expect(mainConfig?.output?.publicPath).toBe('auto');
        expect(mainConfig?.output).not.toMatchObject({
            chunkLoadingGlobal: 'rspackChunktest_app_wmf',
        });
    });
});
