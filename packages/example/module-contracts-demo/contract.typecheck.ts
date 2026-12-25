import { type ModuleContracts } from '@alfalab/example-module-contracts';
import {
    createModuleFetcher,
    createTypedModuleLoader,
    useModuleFactory,
} from '@alfalab/scripts-modules';

const createLoader = createTypedModuleLoader<ModuleContracts>();

const options = {
    hostAppId: 'example',
    getModuleResources: createModuleFetcher({ baseUrl: 'http://localhost:8082' }),
};

const loader = createLoader({ ...options, moduleId: 'ContractDemo' });

export function useContractTypecheck() {
    // @ts-expect-error Такого экспорта нет в контракте remote.
    createLoader({ ...options, moduleId: 'MissingModule' });

    // @ts-expect-error Remote ожидает width: number.
    useModuleFactory({ loader, runParams: { title: 'Демо', width: '320' } });

    const { module } = useModuleFactory({ loader, runParams: { title: 'Демо', width: 320 } });
    const label: string | undefined = module?.label;

    // @ts-expect-error Фабрика возвращает только label.
    return { label, missing: module?.missing };
}
