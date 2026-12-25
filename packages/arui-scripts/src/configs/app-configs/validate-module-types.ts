import validatePackageName from 'validate-npm-package-name';

import { type AppContextWithConfigs, type ModuleTypesConfig } from './types';

/** Проверенные настройки генерации пакета контрактов. */
export type ModuleTypesSettings = {
    packageName: string;
    tsconfig: string;
    containerName: string;
    exposes: Record<string, string>;
    version?: string;
    compatEntries?: ReadonlyMap<string, string>;
};

function packageSettings(settings: ModuleTypesConfig | false | undefined, field: string) {
    if (settings === undefined || settings === false) {
        return undefined;
    }

    if (!settings || !validatePackageName(settings.packageName).validForNewPackages) {
        throw new Error(`${field}.packageName: укажите корректное имя npm-пакета.`);
    }

    return settings;
}

/** Хост ищет оба ключа для любого модуля, даже если у него нет отдельного vendor-чанка. */
export function getModuleManifestKeys(id: string) {
    return [id, `vendor-${id}`];
}

function getManifestConflicts(ids: string[]) {
    const reserved = new Set<string>();
    const conflicts = new Set<string>();

    ids.flatMap(getModuleManifestKeys).forEach((key) => {
        if (reserved.has(key)) {
            conflicts.add(key);
        }

        reserved.add(key);
    });

    return conflicts;
}

function getCompatEntries(config: AppContextWithConfigs, containerName?: string) {
    const entries = new Map<string, string>();
    const exposes = config.compatModules?.exposes ?? {};
    const conflicts = getManifestConflicts([
        ...Object.keys(config.modules?.exposes ?? {}),
        ...Object.keys(exposes),
    ]);

    Object.entries(exposes).forEach(([id, { entry, contract }]) => {
        if (contract === undefined || contract === false) {
            return;
        }

        if (!id.trim() || typeof entry !== 'string' || !entry.trim()) {
            throw new Error(
                'compatModules.exposes: идентификатор модуля и entry не могут быть пустыми.',
            );
        }

        if (contract !== 'default') {
            throw new Error(
                `compatModules.exposes.${id}.contract должен быть 'default' или false.`,
            );
        }

        if (id === '__metadata__') {
            throw new Error('compatModules.types: ключ __metadata__ занят метаданными манифеста.');
        }

        if (id === containerName) {
            throw new Error(
                `compatModules.types: имя ${id} в window занято контейнером Module Federation.`,
            );
        }

        const conflict = getModuleManifestKeys(id).find((key) => conflicts.has(key));

        if (conflict) {
            throw new Error(
                `compatModules.types: ключ ${conflict} в манифесте нужен нескольким модулям.`,
            );
        }

        entries.set(id, entry);
    });

    if (!entries.size) {
        throw new Error("compatModules.types: выберите модуль через contract: 'default'.");
    }

    return entries;
}

/**
 * Возвращает общие настройки пакета или `undefined`, если генерация выключена.
 * Вызывается при загрузке конфига, чтобы ошибка всплыла до сборки, и в самой генерации.
 * SemVer-версию и TypeScript проверяет только `build`: в dev версия приложения может быть любой,
 * а `start` и `test` с TypeScript 7 работают, генерации нужен только JS Compiler API.
 */
export function validateModuleTypes(
    config: AppContextWithConfigs,
): ModuleTypesSettings | undefined {
    const modules = packageSettings(config.modules?.types, 'modules.types');
    const compat = packageSettings(config.compatModules?.types, 'compatModules.types');
    const settings = modules ?? compat;

    if (!settings) {
        return undefined;
    }

    const containerName = config.modules?.name || config.normalizedName;
    const exposes = config.modules?.exposes ?? {};
    const isProvider = !config.disableModulesSupport && Object.keys(exposes).length > 0;

    if (modules && !isProvider) {
        throw new Error('modules.types: нужны включенные modules.exposes.');
    }

    if (modules && compat && modules.packageName !== compat.packageName) {
        throw new Error('modules.types и compatModules.types должны указывать один packageName.');
    }

    if (
        modules &&
        compat &&
        (modules.version ?? config.version) !== (compat.version ?? config.version)
    ) {
        throw new Error(
            'Задайте одинаковую версию в modules.types.version и compatModules.types.version.',
        );
    }

    if (!config.tsconfig) {
        throw new Error('Для генерации контрактов нужен tsconfig.json проекта.');
    }

    const providerName = isProvider ? containerName : undefined;

    return {
        packageName: settings.packageName,
        version: settings.version,
        tsconfig: config.tsconfig,
        containerName,
        exposes: modules ? exposes : {},
        compatEntries: compat ? getCompatEntries(config, providerName) : undefined,
    };
}
