import { applyOverrides } from './util/apply-overrides';
import { findLoader } from './util/find-loader';
import { createFindPluginFunction } from './util/find-plugin';
import { configs } from './app-configs';
import { createClientRspackConfig, createSingleClientRspackConfig } from './rspack.client';
import { enableTypedCssModules } from './typed-css';

export const rspackClientConfig = applyOverrides(
    ['rspack', 'rspackClient', 'rspackProd', 'rspackClientProd'],
    createClientRspackConfig('prod'),
    {
        createSingleClientRspackConfig: createSingleClientRspackConfig.bind(null, 'prod'),
        findLoader,
        findPlugin: createFindPluginFunction<'client'>(),
    },
);

if (configs.typedCssModules) enableTypedCssModules(rspackClientConfig, configs.appSrc);
