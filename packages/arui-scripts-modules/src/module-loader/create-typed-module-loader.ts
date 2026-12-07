import {
    createModuleLoader,
    type CreateModuleLoaderParams,
    type ModuleResourcesGetter,
} from './create-module-loader';
import { type ModuleServerState } from './module-contract';
import { type BaseModuleState } from './types';

/** Идентификаторы модулей из карты контрактов. */
export type ContractModuleId<Contracts> = Extract<keyof Contracts, string>;

type RequiredModuleState<Module> = [Extract<ModuleServerState<Module>, BaseModuleState>] extends [
    never,
]
    ? BaseModuleState
    : Extract<ModuleServerState<Module>, BaseModuleState>;

/** При выборе из нескольких ID фетчер должен поддерживать состояние каждого модуля. */
type ContractModuleState<Contracts, Id extends keyof Contracts> = (
    Id extends unknown ? (state: RequiredModuleState<Contracts[Id]>) => void : never
) extends (state: infer State extends BaseModuleState) => void
    ? State
    : BaseModuleState;

export type WithContractResources<
    Options,
    Contracts,
    Id extends ContractModuleId<Contracts>,
    GetResourcesParams,
    ModuleState extends BaseModuleState,
> = Omit<Options, 'moduleId' | 'getModuleResources'> & {
    moduleId: Id;
    getModuleResources: ModuleResourcesGetter<
        GetResourcesParams,
        ModuleState & ContractModuleState<Contracts, Id>
    >;
};

// TypeScript проверяет moduleId по контракту и подставляет тип модуля
export function createTypedModuleLoader<Contracts>() {
    return function createLoader<
        Id extends ContractModuleId<Contracts>,
        GetResourcesParams = undefined,
        ModuleState extends BaseModuleState = BaseModuleState,
    >(
        params: WithContractResources<
            CreateModuleLoaderParams<Contracts[Id], GetResourcesParams, ModuleState>,
            Contracts,
            Id,
            GetResourcesParams,
            ModuleState
        >,
    ) {
        return createModuleLoader<Contracts[Id], GetResourcesParams, ModuleState>(params);
    };
}
