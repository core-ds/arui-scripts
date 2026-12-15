import {
    type ContractModuleId,
    type WithContractResources,
} from '../module-loader/create-typed-module-loader';
import { type ModuleExports, type ModuleRunParams } from '../module-loader/module-contract';
import { type MountableModule } from '../module-loader/module-types';
import { type BaseModuleState } from '../module-loader/types';

import { createSsrMounter, type CreateSsrMounterOptions } from './create-ssr-mounter';

// SSR-маунтер работает только с монтируемыми модулями: фабрики из контракта отсекаем
type MountableContractId<Contracts> = {
    [Id in ContractModuleId<Contracts>]: Contracts[Id] extends ModuleExports<
        MountableModule<never, never>
    >
        ? Id
        : never;
}[ContractModuleId<Contracts>];

// Для ID-объединения параметры должны подходить каждому возможному экспорту.
type SsrContractRunParams<Contracts, Id extends keyof Contracts> = (
    Id extends unknown ? (params: ModuleRunParams<Contracts[Id]>) => void : never
) extends (params: infer Params) => void
    ? Params
    : never;

type SsrContractExport<
    Contracts,
    Id extends keyof Contracts,
    State extends BaseModuleState,
> = Contracts[Id] & ModuleExports<MountableModule<SsrContractRunParams<Contracts, Id>, State>>;

// TypeScript проверяет moduleId по контракту и выводит из него тип runParams
export function createTypedSsrMounter<Contracts>() {
    return function createMounter<
        Id extends MountableContractId<Contracts>,
        SsrRunParams = unknown,
        GetResourcesParams = undefined,
        ModuleState extends BaseModuleState = BaseModuleState,
    >(
        options: WithContractResources<
            CreateSsrMounterOptions<
                SsrContractRunParams<Contracts, Id>,
                GetResourcesParams,
                ModuleState,
                Contracts[Id]
            >,
            Contracts,
            Id,
            GetResourcesParams,
            ModuleState
        >,
    ) {
        return createSsrMounter<
            SsrContractRunParams<Contracts, Id>,
            SsrRunParams,
            GetResourcesParams,
            ModuleState,
            SsrContractExport<Contracts, Id, ModuleState>
        >(options);
    };
}
