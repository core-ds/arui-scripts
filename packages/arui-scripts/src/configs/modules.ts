import * as rspack from '@rspack/core';
import { RspackManifestPlugin } from 'rspack-manifest-plugin';

import { AttributeModuleCssPlugin } from '../plugins/attribute-module-css';
import { postCssPrefix } from '../plugins/postcss-prefix-selector';
import { TurnOffSplitRemoteEntry } from '../plugins/turn-off-split-remote-entry';

import { type CompatModuleConfig } from './app-configs/types';
import { findLoader } from './util/find-loader';
import { createFindPluginFunction } from './util/find-plugin';
import { configs } from './app-configs';
import { modulesCssManifest } from './modules-css-manifest';

export function haveExposedDefaultModules() {
    return configs.modules?.exposes;
}

export const MODULES_ENTRY_NAME = 'remoteEntry.js';
export const MODULES_SEPARATE_BUILD_NAME = 'wmf';

// ищет схему URL в начале строки, например https:
const urlSchemePattern = /^[a-z][a-z\d+.-]*:/i;
const findClientPlugin = createFindPluginFunction<'client'>();

function getModuleFederationContainerName() {
    return configs.modules?.name || configs.normalizedName;
}

function getSeparateBuildRuntimeName() {
    return `${getModuleFederationContainerName().replace(
        /\W/g,
        '_',
    )}_${MODULES_SEPARATE_BUILD_NAME}`;
}

function preserveManifestPublicPath(config: rspack.Configuration, publicPath: string) {
    const [manifestPlugin] = findClientPlugin(config, 'WebpackManifestPlugin');

    if (!manifestPlugin) {
        return;
    }

    const apply = manifestPlugin.apply.bind(manifestPlugin);

    manifestPlugin.apply = (compiler) => {
        const { options } = manifestPlugin;

        // при auto плагин убирает префикс, проверяем итоговые значения после overrides
        if (compiler.options.output.publicPath === 'auto' && options.publicPath === null) {
            new RspackManifestPlugin({ ...options, publicPath }).apply(compiler);
        } else {
            apply(compiler);
        }
    };
}

function patchModulesPublicPath(config: rspack.Configuration) {
    const { output } = config;

    if (!output) {
        return;
    }

    const { publicPath, assetsPath } = configs;
    const hasExposes = haveExposedDefaultModules();
    const isDefaultPublicPath = publicPath === `${assetsPath}/`;
    const isRelativePublicPath = !publicPath.startsWith('/') && !urlSchemePattern.test(publicPath);
    // воркер вычисляет относительные пути к чанкам от url своего скрипта
    const useAutoForWorkers = !hasExposes && isDefaultPublicPath && isRelativePublicPath;

    // для exposes auto определяет базовый url чанков по адресу remoteEntry.js
    const useAutoPublicPath = Boolean(hasExposes) || useAutoForWorkers;

    output.publicPath = useAutoPublicPath ? 'auto' : publicPath;

    if (useAutoForWorkers) {
        preserveManifestPublicPath(config, publicPath);
    }
}

export function patchMainRspackConfigForModules(
    rspackConf: rspack.Configuration,
    mode: 'consumer' | 'provider' | 'both',
) {
    /* eslint-disable no-param-reassign */
    const isConsumer = mode === 'consumer' || mode === 'both';
    const isProvider = mode === 'provider' || mode === 'both';

    if (configs.disableModulesSupport) {
        // проект хочет сам разбираться с WMF и прочими вещами, полностью отключаем обработку модулей на своей стороне
        return rspackConf;
    }
    if (!rspackConf.module?.rules || !rspackConf.plugins) {
        // делаем TS счастливым, на самом деле module и plugins у нас будут всегда
        return rspackConf;
    }

    if (isConsumer) {
        // Добавляем expose loader для библиотек, которые мы хотим вынести в глобальную область видимости
        rspackConf.module.rules.unshift(...getExposeLoadersFormCompatModules());
    }

    if (!configs.modules || !rspackConf.output || !rspackConf.plugins) {
        if (isConsumer) {
            // webpack по умолчанию всегда добавлял runtime для шаринга, даже когда модули не включены.
            // Rspack этого больше не делает, поэтому добавляем плагин для рантайма самостоятельно
            rspackConf.plugins.push(new rspack.sharing.ProvideSharedPlugin({ provides: {} }));
        }

        return rspackConf;
    }

    const { cssPrefix } = configs.modules.options || {};

    if (cssPrefix && isProvider) {
        addCssPrefix(rspackConf, cssPrefix);
    }

    patchModulesPublicPath(rspackConf);

    if (mode === 'provider') {
        const uniqueName = getSeparateBuildRuntimeName();

        rspackConf.output = {
            ...rspackConf.output,
            uniqueName,
            chunkLoadingGlobal: `rspackChunk${uniqueName}`,
        };
    }

    rspackConf.plugins.push(
        new rspack.container.ModuleFederationPlugin({
            name: getModuleFederationContainerName(),
            filename: isProvider && configs.modules.exposes ? MODULES_ENTRY_NAME : undefined,
            shared:
                (mode === 'provider' && configs.modules.options?.separateBuildShared) ||
                configs.modules.shared,
            exposes: isProvider ? configs.modules.exposes : {},
            shareScope: configs.modules.shareScope,
        }),
        new TurnOffSplitRemoteEntry(getModuleFederationContainerName()),
        // на провайдере добавляем css чанки модулей в манифест
        ...getModuleCssPlugins(isProvider),
    );

    return rspackConf;
    /* eslint-enable no-param-reassign */
}

function getModuleCssPlugins(isProvider: boolean): AttributeModuleCssPlugin[] {
    if (!isProvider || !configs.modules?.exposes) {
        return [];
    }

    return [new AttributeModuleCssPlugin(configs.modules.exposes, modulesCssManifest)];
}

export function getCssPrefixForModule(module: CompatModuleConfig) {
    if (module.cssPrefix) {
        return module.cssPrefix;
    }
    if (module.cssPrefix === false) {
        return undefined;
    }

    return `.module-${module.name}`;
}

export function getExposeLoadersFormCompatModules() {
    const shared = configs.compatModules?.shared;

    if (!shared) {
        return [];
    }

    return Object.keys(shared).map((libraryName) => {
        const globalVarName = shared[libraryName];

        return {
            test: require.resolve(libraryName),
            use: [
                {
                    loader: require.resolve('expose-loader'),
                    options: {
                        exposes: [globalVarName],
                    },
                },
            ],
        };
    });
}

function addCssPrefix(rspackConf: rspack.Configuration, cssPrefix: string) {
    const cssRule = findLoader(rspackConf, '/\\.css$/');
    const cssModulesRule = findLoader(rspackConf, '/\\.module\\.css$/');

    addPrefixCssRule(cssRule, cssPrefix);
    addPrefixCssRule(cssModulesRule, `:global(${cssPrefix})`);
}

function addPrefixCssRule(rule: rspack.RuleSetRule | undefined, prefix: string) {
    if (!rule?.use || !Array.isArray(rule.use)) {
        return;
    }
    const postCssLoader = rule.use.find((loaderConfig) => {
        if (
            typeof loaderConfig === 'string' ||
            typeof loaderConfig === 'function' ||
            !loaderConfig
        ) {
            return false;
        }

        return loaderConfig.loader?.indexOf('postcss-loader') !== -1;
    });

    if (
        !postCssLoader ||
        typeof postCssLoader !== 'object' ||
        !postCssLoader.options ||
        typeof postCssLoader.options !== 'object'
    ) {
        return;
    }

    postCssLoader.options.postcssOptions.plugins = [
        ...postCssLoader.options.postcssOptions.plugins,
        postCssPrefix({ prefix: `${prefix} ` }),
    ];
}

export function patchRspackConfigForCompat(
    module: CompatModuleConfig,
    rspackConf: rspack.Configuration,
) {
    /* eslint-disable no-param-reassign */
    rspackConf.externals = {
        ...((rspackConf.externals as Record<string, string>) || {}),
        ...(module.externals || {}),
    };
    // Название переменной вебпака, которую он будет использовать для загрузки чанков. Важно чтобы для разных модулей они отличались,
    // иначе несколько модулей из одного приложения будут конфликтовать между собой
    const uniqueName = module.name;

    // Для того чтобы модули могли подключаться из разных мест, нам необходимо использовать publicPath = auto.
    rspackConf.output = { ...rspackConf.output, publicPath: 'auto', uniqueName };

    const cssPrefix = getCssPrefixForModule(module);

    if (cssPrefix) {
        addCssPrefix(rspackConf, cssPrefix);
    }

    return rspackConf;
    /* eslint-enable no-param-reassign */
}
