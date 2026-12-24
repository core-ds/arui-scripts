import React from 'react';
import { createRoot } from 'react-dom/client';

import { type ModuleContracts } from '@alfalab/example-module-contracts';
import {
    createModuleFetcher,
    createTypedModuleLoader,
    useModuleFactory,
} from '@alfalab/scripts-modules';

const createLoader = createTypedModuleLoader<ModuleContracts>();

const loader = createLoader({
    hostAppId: 'example',
    moduleId: 'ContractDemo',
    getModuleResources: createModuleFetcher({ baseUrl: 'http://localhost:8080' }),
});

const runParams = {
    title: 'Контракт remote',
    width: 320,
};

function ContractDemo() {
    const { module, loadingState } = useModuleFactory({ loader, runParams });

    if (loadingState === 'rejected') {
        return <p>Не удалось загрузить remote</p>;
    }

    return <p>{module?.label ?? 'Загрузка remote…'}</p>;
}

const target = document.getElementById('react-app');

if (target) {
    createRoot(target).render(<ContractDemo />);
}
