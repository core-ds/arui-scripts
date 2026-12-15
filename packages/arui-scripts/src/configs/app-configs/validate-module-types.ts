import validatePackageName from 'validate-npm-package-name';

import { type AppContextWithConfigs } from './types';

/** Проверенные настройки генерации пакета контрактов. */
export type ModuleTypesSettings = {
    packageName: string;
    version?: string;
    exposes: Record<string, string>;
    tsconfig: string;
};

/**
 * Проверяет `modules.types` и возвращает настройки генерации или `undefined`, если она выключена.
 * Вызывается при загрузке конфига, чтобы ошибка всплыла до сборки, и в самой генерации.
 * SemVer-версию и TypeScript проверяет только `build`: в dev версия приложения может быть любой,
 * а `start` и `test` с TypeScript 7 работают, генерации нужен только JS Compiler API.
 */
export function validateModuleTypes(
    config: AppContextWithConfigs,
): ModuleTypesSettings | undefined {
    const settings = config.modules?.types;

    if (settings === undefined || settings === false) return undefined;

    if (!settings || !validatePackageName(settings.packageName).validForNewPackages) {
        throw new Error('modules.types.packageName: укажите корректное имя npm-пакета.');
    }

    const exposes = config.disableModulesSupport ? undefined : config.modules?.exposes;

    if (!exposes || !Object.keys(exposes).length) {
        throw new Error('modules.types: нужны включенные modules.exposes.');
    }

    if (!config.tsconfig) {
        throw new Error('modules.types: нужен tsconfig.json проекта.');
    }

    return {
        packageName: settings.packageName,
        version: settings.version,
        exposes,
        tsconfig: config.tsconfig,
    };
}
