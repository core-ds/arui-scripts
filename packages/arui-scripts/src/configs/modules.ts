import * as rspack from '@rspack/core';

import { AttributeModuleCssPlugin } from '../plugins/attribute-module-css';
import { postCssPrefix } from '../plugins/postcss-prefix-selector';
import { TurnOffSplitRemoteEntry } from '../plugins/turn-off-split-remote-entry';

import { type CompatModuleConfig } from './app-configs/types';
import { findLoader } from './util/find-loader';
import { configs } from './app-configs';
import { modulesCssManifest } from './modules-css-manifest';

export function haveExposedDefaultModules() {
    return configs.modules?.exposes;
}

export const MODULES_ENTRY_NAME = 'remoteEntry.js';
export const MODULES_SEPARATE_BUILD_NAME = 'wmf';

/**
 * Модули, которые module-federation использует как фолбэк для shared-скоупа.
 * Их нельзя забирать в общий cacheGroup: чанк станет синхронной зависимостью
 * экспоуза и будет скачиваться всегда, даже когда хост предоставил библиотеку
 * в share scope.
 *
 * Исключаем только точки входа самих shared-пакетов (`react`, `react-dom`)
 * и `scheduler`. Их подмодули вроде `react/jsx-runtime` и `react-dom/client`
 * в fallback не входят и должны попадать в основной чанк.
 */
const SHARED_FALLBACK_MODULES =
    /[\\/]node_modules[\\/](?:react[\\/]index\.js|react[\\/]cjs[\\/]react\.|react-dom[\\/]index\.js|react-dom[\\/]cjs[\\/]react-dom\.|scheduler[\\/])/;

/**
 * Оптимизация разбиения чанков для wmf-сборки.
 *
 * Сборка по умолчанию (cacheGroup `commons` + `vendor`) дробит один экспоуз на
 * несколько js и css чанков: код приложения в `commons`, вендоры в `vendor`,
 * плюс отдельные чанки shared-фолбэков. На HTTP/1.1 это лишние соединения,
 * которые грузятся последовательно.
 *
 * Здесь код модуля и вендоры сводятся в один чанк, а shared-фолбэки остаются
 * отдельными асинхронными чанками module-federation.
 */
export function getOptimizedModulesSplitChunks(
    configName: string,
): rspack.OptimizationSplitChunksOptions {
    return {
        chunks: 'all',
        minSize: 0,
        cacheGroups: {
            // `commons` (chunks: 'initial', minChunks: 2) выносит код приложения
            // в отдельный чанк — отключаем, он сливается с основным.
            commons: false,
            main: {
                test: (module: { nameForCondition: () => string | undefined }) => {
                    const request = module.nameForCondition();

                    if (!request || SHARED_FALLBACK_MODULES.test(request)) {
                        return false;
                    }

                    return (
                        /[\\/]node_modules[\\/]/.test(request) ||
                        /[\\/]src[\\/]/.test(request) ||
                        request.endsWith('.json')
                    );
                },
                chunks: 'all',
                minSize: 0,
                minChunks: 1,
                // Имя чанка уникально для конфигурации, как и у `vendor` выше.
                name: `${configName}-main`,
                priority: 10,
                enforce: true,
            },
        },
    };
}

function getModuleFederationContainerName() {
    return configs.modules?.name || configs.normalizedName;
}

function getSeparateBuildRuntimeName() {
    return `${getModuleFederationContainerName().replace(
        /\W/g,
        '_',
    )}_${MODULES_SEPARATE_BUILD_NAME}`;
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

    rspackConf.output.publicPath = haveExposedDefaultModules()
        ? 'auto' // Для того чтобы модули могли подключаться из разных мест, нам необходимо использовать auto. Для корректной работы в IE надо подключaть https://github.com/amiller-gh/currentScript-polyfill
        : configs.publicPath;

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

    // Для того чтобы модули могли подключаться из разных мест, нам необходимо использовать publicPath = auto. Для корректной работы в IE надо подключaть https://github.com/amiller-gh/currentScript-polyfill
    rspackConf.output = { ...rspackConf.output, publicPath: 'auto', uniqueName };

    const cssPrefix = getCssPrefixForModule(module);

    if (cssPrefix) {
        addCssPrefix(rspackConf, cssPrefix);
    }

    return rspackConf;
    /* eslint-enable no-param-reassign */
}
