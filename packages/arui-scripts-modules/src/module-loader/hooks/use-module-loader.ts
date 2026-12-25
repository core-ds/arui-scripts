import { useEffect, useRef, useState } from 'react';

import { type BaseModuleState, type Loader, type ModuleResources } from '../types';

import { type LoadingState } from './types';

export type UseModuleLoaderParams<
    ModuleExportType,
    GetResourcesParams,
    ModuleState extends BaseModuleState = BaseModuleState,
> = {
    loader: Loader<GetResourcesParams, ModuleExportType, ModuleState>;
    loaderParams?: GetResourcesParams;
};

export type UseModuleLoaderResult<
    ModuleExportType,
    ModuleState extends BaseModuleState = BaseModuleState,
> = {
    /**
     * Состояние загрузки модуля
     */
    loadingState: LoadingState;
    /**
     * Экспорт модуля
     */
    module: ModuleExportType | undefined;
    /**
     * Полный ответ от модуля
     */
    resources: ModuleResources<ModuleState> | undefined;
};

export function useModuleLoader<
    ModuleExportType,
    GetResourcesParams,
    ModuleState extends BaseModuleState,
>(
    params: UseModuleLoaderParams<ModuleExportType, GetResourcesParams, ModuleState>,
): UseModuleLoaderResult<ModuleExportType, ModuleState>;
// При выборе между загрузчиками с разным состоянием гарантированы только общие поля.
export function useModuleLoader<ModuleExportType, GetResourcesParams>(
    params: UseModuleLoaderParams<ModuleExportType, GetResourcesParams>,
): UseModuleLoaderResult<ModuleExportType>;
export function useModuleLoader<ModuleExportType, GetResourcesParams>({
    loader,
    loaderParams,
}: UseModuleLoaderParams<
    ModuleExportType,
    GetResourcesParams
>): UseModuleLoaderResult<ModuleExportType> {
    const [loadingState, setLoadingState] = useState<LoadingState>('unknown');
    const [moduleAndResources, setModuleAndResources] = useState<
        { module: ModuleExportType; resources: ModuleResources } | undefined
    >();

    // Мы не хотим чтобы изменение этих параметров тригерило ререндер и перемонтирование модуля,
    // но не хотим ломать правила хуков
    const loaderParamsRef = useRef(loaderParams);
    const loadingStateRef = useRef(loadingState);

    loaderParamsRef.current = loaderParams;
    loadingStateRef.current = loadingState;

    useEffect(() => {
        let unmountFn: () => void | undefined;
        const abortController = new AbortController();

        async function run() {
            setLoadingState('pending');
            try {
                const result = await loader({
                    getResourcesParams: loaderParamsRef.current,
                    abortSignal: abortController.signal,
                });

                if (abortController.signal.aborted) {
                    return;
                }

                unmountFn = result.unmount;

                setModuleAndResources({
                    module: result.module,
                    resources: result.moduleResources,
                });

                setLoadingState('fulfilled');
            } catch (error) {
                if (abortController.signal.aborted) {
                    return;
                }
                setLoadingState('rejected');
                // eslint-disable-next-line no-console
                console.error(error);
            }
        }

        run();

        return function moduleCleanUp() {
            unmountFn?.();
            if (loadingStateRef.current === 'pending') {
                abortController.abort();
            }
        };
    }, [loader]);

    return {
        loadingState,
        module: moduleAndResources?.module,
        resources: moduleAndResources?.resources,
    };
}
