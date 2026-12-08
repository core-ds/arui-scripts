import { applyOverrides } from './util/apply-overrides';
import { findLoader } from './util/find-loader';
import { createFindPluginFunction } from './util/find-plugin';
import { configs } from './app-configs';
import { createClientRspackConfig, createSingleClientRspackConfig } from './rspack.client';
import { enableTypedCssModules } from './typed-css';

export const config = applyOverrides(
    ['rspack', 'rspackClient', 'rspackDev', 'rspackClientDev'],
    createClientRspackConfig('dev'),
    {
        createSingleClientRspackConfig: createSingleClientRspackConfig.bind(null, 'dev'),
        findLoader,
        findPlugin: createFindPluginFunction<'client'>(),
    },
);

if (configs.typedCssModules) enableTypedCssModules(config, configs.appSrc);
