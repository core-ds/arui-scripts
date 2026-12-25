import { getDefaultAppConfig, getDefaultAppContext } from '../get-defaults';
import { type AppContextWithConfigs } from '../types';
import { validateModuleTypes } from '../validate-module-types';

describe('validateModuleTypes', () => {
    const enabled = (): AppContextWithConfigs => ({
        ...getDefaultAppConfig(),
        ...getDefaultAppContext(),
        normalizedName: 'provider',
        version: '1.2.3',
        tsconfig: '/project/tsconfig.json',
        modules: {
            shared: {},
            exposes: { Widget: './src/widget' },
            types: { packageName: '@team/widget-contracts' },
        },
    });

    it('returns the checked generation settings', () => {
        expect(validateModuleTypes(enabled())).toEqual({
            packageName: '@team/widget-contracts',
            containerName: 'provider',
            exposes: { Widget: './src/widget' },
            version: undefined,
            tsconfig: '/project/tsconfig.json',
        });
    });

    it('returns nothing when generation is disabled', () => {
        const config = enabled();

        if (!config.modules) {
            throw new Error('Expected modules');
        }

        config.modules.types = false;

        expect(validateModuleTypes(config)).toBeUndefined();
        expect(validateModuleTypes({ ...enabled(), modules: null })).toBeUndefined();
    });

    it('leaves the application version to the build command', () => {
        expect(() => validateModuleTypes({ ...enabled(), version: 'next' })).not.toThrow();
    });

    it('leaves an explicit package version to the build command', () => {
        const config = enabled();

        if (!config.modules) {
            throw new Error('Expected modules');
        }

        config.modules.types = { packageName: '@team/widget-contracts', version: 'next' };

        expect(() => validateModuleTypes(config)).not.toThrow();
    });

    it.each(['', '../contracts', '@scope', '@Scope/contracts', 'node_modules'])(
        'rejects an invalid npm package name %s',
        (packageName) => {
            const config = enabled();

            if (!config.modules) {
                throw new Error('Expected modules');
            }

            config.modules.types = { packageName };

            expect(() => validateModuleTypes(config)).toThrow('packageName');
        },
    );

    it('requires a TS project and enabled exposes', () => {
        expect(() => validateModuleTypes({ ...enabled(), tsconfig: null })).toThrow(
            'tsconfig.json',
        );
        expect(() => validateModuleTypes({ ...enabled(), disableModulesSupport: true })).toThrow(
            'modules.exposes',
        );

        const config = enabled();

        if (!config.modules) {
            throw new Error('Expected modules');
        }

        config.modules.exposes = {};

        expect(() => validateModuleTypes(config)).toThrow('modules.exposes');
    });

    const types = { packageName: '@team/widget-contracts' };
    const balance = { entry: './balance', contract: 'default' as const };
    const exposes = {
        Balance: balance,
        Legacy: { entry: './legacy' },
        Disabled: { entry: './disabled', contract: false as const },
    };

    it('включает только выбранные compat-модули без Module Federation', () => {
        const provider = { ...enabled(), modules: null, compatModules: { types, exposes } };

        const settings = validateModuleTypes(provider);

        expect(settings?.exposes).toEqual({});
        expect(settings?.compatEntries).toEqual(new Map([['Balance', './balance']]));
        expect(validateModuleTypes({ ...provider, compatModules: { exposes } })).toBeUndefined();
        expect(
            validateModuleTypes({ ...provider, compatModules: { exposes, types: false } }),
        ).toBeUndefined();
        expect(() => validateModuleTypes({ ...provider, tsconfig: null })).toThrow('tsconfig.json');
    });

    it('независимо включает генерацию для каждой группы модулей', () => {
        const config = enabled();
        const compatModules = { types, exposes };

        expect(validateModuleTypes({ ...config, compatModules: { exposes } })).toEqual(
            validateModuleTypes(config),
        );
        expect(
            validateModuleTypes({
                ...config,
                compatModules,
                modules: { shared: {}, exposes: { Widget: './src/widget' } },
            })?.exposes,
        ).toEqual({});
        expect(validateModuleTypes({ ...config, compatModules })).toMatchObject({
            exposes: { Widget: './src/widget' },
            compatEntries: new Map([['Balance', './balance']]),
        });
    });

    it('проверяет выбранные модули, конфликты ID и настройки пакета до сборки', () => {
        const validate = (compatModules: AppContextWithConfigs['compatModules']) =>
            validateModuleTypes({ ...enabled(), compatModules });

        expect(() => validate({ types })).toThrow('contract');
        expect(() => validate({ types, exposes: { __metadata__: balance } })).toThrow(
            '__metadata__',
        );
        expect(() => validate({ types, exposes: { Widget: balance } })).toThrow('Widget');
        const modules = { shared: {}, exposes: { 'vendor-Balance': './src/other' } };

        expect(() =>
            validateModuleTypes({ ...enabled(), modules, compatModules: { types, exposes } }),
        ).toThrow('vendor-Balance');
        expect(() => validate({ types, exposes: { Balance: { ...balance, entry: ' ' } } })).toThrow(
            'entry',
        );
        expect(() => validate({ exposes, types: { packageName: 'other' } })).toThrow('packageName');
        expect(() => validate({ exposes, types: { ...types, version: '2.0.0' } })).toThrow(
            'version',
        );
    });

    it.each(['Widget', 'Legacy'])(
        'резервирует ключ vendor для %s даже без отдельного чанка зависимостей',
        (id) => {
            const key = `vendor-${id}`;
            const compatModules = { types, exposes: { Legacy: exposes.Legacy, [key]: balance } };

            expect(() => validateModuleTypes({ ...enabled(), compatModules })).toThrow(key);
        },
    );

    it('допускает префикс vendor, если ключ не нужен другому модулю', () => {
        const compatModules = { types, exposes: { 'vendor-Balance': balance } };
        const settings = validateModuleTypes({ ...enabled(), compatModules });

        expect(settings?.compatEntries).toEqual(new Map([['vendor-Balance', './balance']]));
    });

    it('учитывает имя контейнера только при активном провайдере Module Federation', () => {
        const config = {
            ...enabled(),
            normalizedName: 'Balance',
            compatModules: { types, exposes },
        };
        const provider = { shared: {}, exposes: { Widget: './src/widget' } };
        const named = { ...provider, name: 'Balance' };

        expect(() => validateModuleTypes(config)).toThrow('Balance');
        expect(() =>
            validateModuleTypes({ ...config, normalizedName: 'app', modules: named }),
        ).toThrow('Balance');
        expect(() =>
            validateModuleTypes({ ...config, modules: { ...provider, name: 'other' } }),
        ).not.toThrow();
        expect(() => validateModuleTypes({ ...config, modules: null })).not.toThrow();
        expect(() => validateModuleTypes({ ...config, modules: { shared: {} } })).not.toThrow();
        expect(() =>
            validateModuleTypes({ ...config, modules: named, disableModulesSupport: true }),
        ).not.toThrow();
    });
});
