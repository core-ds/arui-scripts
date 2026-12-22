import {
    type Configuration,
    LightningCssMinimizerRspackPlugin,
    SwcJsMinimizerRspackPlugin,
} from '@rspack/core';
import CssMinimizerPlugin from 'css-minimizer-webpack-plugin';

import { configs } from '../app-configs';
import { getDefaultAppConfig } from '../app-configs/get-defaults';
import { validateConfig } from '../app-configs/validate-config';
import { createClientRspackConfig } from '../rspack.client';

function getMainConfig(mode: 'dev' | 'prod'): Configuration {
    const config = createClientRspackConfig(mode);

    return Array.isArray(config) ? config[0] : config;
}

describe('client CSS minifier', () => {
    const original = {
        cssMinifier: configs.cssMinifier,
        keepCssVars: configs.keepCssVars,
        modules: configs.modules,
    };

    afterEach(() => {
        Object.assign(configs, original);
    });

    it('keeps cssnano as the default', () => {
        expect(getDefaultAppConfig().cssMinifier).toBe('cssnano');
    });

    it('accepts configurations without cssMinifier and uses cssnano', () => {
        delete configs.cssMinifier;

        expect(() => validateConfig(configs)).not.toThrow();
        expect(getMainConfig('prod').optimization?.minimizer?.[1]).toBeInstanceOf(
            CssMinimizerPlugin,
        );
    });

    it.each(['cssnano', 'lightningcss'] as const)(
        'selects %s and keeps SWC in production',
        (minifier) => {
            configs.cssMinifier = minifier;
            const { optimization } = getMainConfig('prod');

            expect(optimization?.minimize).toBe(true);
            expect(optimization?.minimizer).toHaveLength(2);
            expect(optimization?.minimizer?.[0]).toBeInstanceOf(SwcJsMinimizerRspackPlugin);
            expect(optimization?.minimizer?.[1]).toBeInstanceOf(
                minifier === 'cssnano' ? CssMinimizerPlugin : LightningCssMinimizerRspackPlugin,
            );
            expect(() => validateConfig(configs)).not.toThrow();
        },
    );

    it.each(['invalid', null, true, {}])('rejects invalid setting %j', (value) => {
        expect(() =>
            validateConfig({ ...configs, cssMinifier: value as typeof configs.cssMinifier }),
        ).toThrow('cssMinifier');
    });

    it('does not enable minification in normal development', () => {
        configs.cssMinifier = 'lightningcss';
        configs.keepCssVars = false;

        expect(getMainConfig('dev').optimization).toMatchObject({
            minimize: false,
            minimizer: [],
        });
    });

    it('preserves the development CSS deduplication for keepCssVars', () => {
        configs.cssMinifier = 'lightningcss';
        configs.keepCssVars = true;
        const { optimization } = getMainConfig('dev');

        expect(optimization?.minimize).toBe(true);
        expect(optimization?.minimizer).toHaveLength(1);
        expect(optimization?.minimizer?.[0]).toBeInstanceOf(CssMinimizerPlugin);
    });

    it('uses Lightning CSS for both main and separate module builds', () => {
        configs.cssMinifier = 'lightningcss';
        configs.modules = {
            exposes: { testModule: './src/modules/test-module' },
            shared: {},
            options: { useSeparateBuild: true },
        };

        const clientConfigs = createClientRspackConfig('prod') as Configuration[];

        expect(clientConfigs).toHaveLength(2);
        for (const config of clientConfigs) {
            expect(config.optimization?.minimizer?.[1]).toBeInstanceOf(
                LightningCssMinimizerRspackPlugin,
            );
        }
    });
});
