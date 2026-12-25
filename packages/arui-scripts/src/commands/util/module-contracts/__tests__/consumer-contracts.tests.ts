import {
    checkPackedConsumer,
    createPortableProject,
    scriptsModulesDirectory,
} from '../__fixtures__/portable-contract';

it('types typed mounters and factories according to the exports they execute', async () => {
    const project = createPortableProject(
        {},
        {
            Widget: './src/index',
            Mounter: './src/mounter',
            DefaultMounter: './src/default-mounter',
            StatefulMounter: './src/stateful-mounter',
            BalanceFactory: './src/balance-factory',
            BadMounter: './src/bad-mounter',
            BadFactory: './src/bad-factory',
            Named: './src/named',
            NullDefault: './src/null-default',
        },
    );

    project.write(
        'package.json',
        JSON.stringify({
            name: 'provider',
            version: '1.0.0',
            dependencies: { '@alfalab/scripts-modules': 'workspace:*' },
        }),
    );

    project.link(scriptsModulesDirectory, '@alfalab/scripts-modules');

    project.write(
        'src/index.ts',
        `
            import type { BaseModuleState } from '@alfalab/scripts-modules';
            export default async (params: { width: number }, state: BaseModuleState) => ({
                width: params.width, baseUrl: state.baseUrl
            });
        `,
    );

    project.write(
        'src/mounter.ts',
        `
            import type { BaseModuleState } from '@alfalab/scripts-modules';
            export function mount(target: HTMLElement, params: { width: number }, state: BaseModuleState) {}
            export function unmount(target: HTMLElement) {}
        `,
    );

    project.write(
        'src/default-mounter.ts',
        `
            export default {
                mount(_target: HTMLElement, params: { height: number }) { void params.height; },
                unmount() {},
            };
        `,
    );

    project.write(
        'src/stateful-mounter.ts',
        `
            import type { BaseModuleState } from '@alfalab/scripts-modules';
            export function mount(_target: HTMLElement, _params: void, state: BaseModuleState & { credit: { balance: number } }) {}
            export function unmount() {}
        `,
    );

    project.write(
        'src/balance-factory.ts',
        `
            import type { BaseModuleState } from '@alfalab/scripts-modules';
            export default {
                mount(params: { currency: string }, state: BaseModuleState & { balance: number }) {
                    return { currency: params.currency, balance: state.balance };
                },
                unmount() {},
            };
        `,
    );

    project.write(
        'src/bad-mounter.ts',
        "export default '1.0'; export function mount() {} export function unmount() {}",
    );

    project.write('src/bad-factory.ts', "export default '1.0'; export const factory = () => 1;");

    const namedFactory = `
            export function factory(params: { width: number }, state: { baseUrl: string; hostAppId: string }) {
                return params.width;
            }
            export function unmount() {}
        `;

    project.write('src/named.ts', namedFactory);
    project.write('src/null-default.ts', `${namedFactory}\nexport default null;`);

    await checkPackedConsumer(
        project,
        `
            import type { ModuleContracts } from '@fixture/contracts';
            import {
                createTypedModuleLoader, createModuleFetcher, createServerStateModuleFetcher, createEmbeddedModuleFetcher,
                executeModuleFactory, useModuleFactory, useModuleLoader, useModuleMounter,
                type ModuleRunParams, type ModuleServerState,
            } from '@alfalab/scripts-modules';
            import { createTypedSsrMounter } from '@alfalab/scripts-modules/ssr';
            const load = createTypedModuleLoader<ModuleContracts>();
            const options = {
                hostAppId: 'host', getModuleResources: createModuleFetcher({ baseUrl: '/provider' }),
            };
            const asyncLoader = load({ ...options, moduleId: 'Widget' });
            const result = useModuleFactory({ loader: asyncLoader, runParams: { width: 100 } });
            const width: number | undefined = result.module?.width;
            // @ts-expect-error The hook exposes the awaited result.
            result.module?.then(() => undefined);
            // @ts-expect-error A string default takes precedence over named mount and unmount.
            useModuleMounter({ loader: load({ ...options, moduleId: 'BadMounter' }) });
            // @ts-expect-error A string default takes precedence over the named factory.
            useModuleFactory({ loader: load({ ...options, moduleId: 'BadFactory' }) });
            const params: ModuleRunParams<ModuleContracts['Named']> = { width: 100 };
            const state: ModuleServerState<ModuleContracts['Named']> = { baseUrl: '', hostAppId: '' };
            const fallback: ModuleRunParams<ModuleContracts['NullDefault']> = params;
            const namedLoader = load({ ...options, moduleId: 'NullDefault' });
            const fallbackResult: number | undefined = useModuleFactory({ loader: namedLoader, runParams: fallback }).module;

            const balanceParams: ModuleRunParams<ModuleContracts['BalanceFactory']> = { currency: 'USD' };
            // @ts-expect-error Код валюты в параметрах запуска должен быть строкой.
            const wrongParams: ModuleRunParams<ModuleContracts['BalanceFactory']> = { currency: 42 };
            const balanceFetcher = createServerStateModuleFetcher<
                undefined, ModuleServerState<ModuleContracts['BalanceFactory']>
            >({ baseUrl: '/provider' });
            // @ts-expect-error В манифесте нет обязательного поля balance.
            load({ ...options, moduleId: 'BalanceFactory' });
            const balanceLoader = load<'BalanceFactory'>({
                ...options, moduleId: 'BalanceFactory', getModuleResources: balanceFetcher,
            });
            const { module: factory, moduleResources } = await balanceLoader();
            const account = await executeModuleFactory(factory, moduleResources.moduleState, balanceParams);
            const currency: string = account.currency;
            // @ts-expect-error У результата фабрики нет такого поля.
            account.unknownField;
            const { resources } = useModuleLoader({ loader: balanceLoader });
            const balance: number | undefined = resources?.moduleState.balance;
            // @ts-expect-error Хук сохраняет тип серверного состояния.
            resources?.moduleState.unknownField;

            const createSsrMounter = createTypedSsrMounter<ModuleContracts>();
            // @ts-expect-error У фабрики есть unmount, но она не монтируется в DOM.
            createSsrMounter({ ...options, moduleId: 'BalanceFactory', getModuleResources: balanceFetcher });
            const { ModuleComponent } = createSsrMounter({ ...options, moduleId: 'Mounter' });
            type SsrProps = Parameters<typeof ModuleComponent>[0];
            const ssrProps: SsrProps = { runParams: { width: 100 } };
            // @ts-expect-error SSR runParams are checked against the contract.
            const wrongSsrProps: SsrProps = { runParams: { width: '100' } };
            createSsrMounter({
                ...options,
                moduleId: 'DefaultMounter',
                hooks: {
                    onAfterModuleMount: (_id, _resources, module) => {
                        const mount = module.default.mount;
                        // @ts-expect-error The lifecycle hook receives the module namespace.
                        const wrongMount = module.mount;
                    },
                },
            });

            const id = Math.random() > 0.5 ? 'Mounter' : 'DefaultMounter';
            const { ModuleComponent: Mixed } = createSsrMounter({ ...options, moduleId: id });
            type MixedProps = Parameters<typeof Mixed>[0];
            const compatible: MixedProps = { runParams: { width: 100, height: 100 } };
            // @ts-expect-error The params must support either possible module ID.
            const widthOnly: MixedProps = { runParams: { width: 100 } };

            // @ts-expect-error A plain manifest fetcher cannot supply the module's state.
            load({ ...options, moduleId: 'StatefulMounter' });
            // @ts-expect-error SSR requires the same state.
            createSsrMounter({ ...options, moduleId: 'StatefulMounter' });
            const stateFetcher = async (...args: Parameters<typeof options.getModuleResources>) => {
                const response = await options.getModuleResources(...args);
                return { ...response, moduleState: { ...response.moduleState, credit: { balance: 100 } } };
            };
            load({ ...options, moduleId: 'StatefulMounter', getModuleResources: stateFetcher });
            createSsrMounter({ ...options, moduleId: 'StatefulMounter', getModuleResources: stateFetcher });
            const serverStateFetcher = createServerStateModuleFetcher<
                undefined, ModuleServerState<ModuleContracts['StatefulMounter']>
            >({ baseUrl: '/provider' });
            const byBalance = load({ ...options, moduleId: 'Widget', getModuleResources: balanceFetcher });
            const byCredit = load({ ...options, moduleId: 'Widget', getModuleResources: serverStateFetcher });
            const widgetLoader = Math.random() > 0.5 ? byBalance : byCredit;
            const widget = useModuleLoader({ loader: widgetLoader });
            const widgetExport: ModuleContracts['Widget'] | undefined = widget.module;
            // @ts-expect-error Только один из загрузчиков возвращает balance.
            widget.resources?.moduleState.balance;
            // @ts-expect-error Ни один из загрузчиков не принимает параметры.
            useModuleLoader({ loader: widgetLoader, loaderParams: { id: 1 } });
            load({ ...options, moduleId: 'StatefulMounter', getModuleResources: serverStateFetcher });
            createSsrMounter({ ...options, moduleId: 'StatefulMounter', getModuleResources: serverStateFetcher });
            const embeddedFetcher = createEmbeddedModuleFetcher({ fallback: serverStateFetcher });
            load({ ...options, moduleId: 'StatefulMounter', getModuleResources: embeddedFetcher });
            // @ts-expect-error The SSR mounter accepts only mountable modules.
            createSsrMounter({ ...options, moduleId: 'Widget' });
            // @ts-expect-error A string default is not a mountable module.
            createSsrMounter({ ...options, moduleId: 'BadMounter' });
        `,
        { '@alfalab/scripts-modules': scriptsModulesDirectory },
    );
}, 30000);
