import { type Compilation, type RspackPluginInstance } from '@rspack/core';

import { getModuleManifestKeys } from '../../../configs/app-configs/validate-module-types';

export function collectModuleEntries(
    containerName: string,
    exposes: Record<string, string>,
    compatEntries: ReadonlyMap<string, string> = new Map(),
) {
    const entries = new Map<string, string>();
    const compatSources = new Map<string, string>();
    const chunkOwners = new Map<string, string | undefined>();
    const idsByRequest = new Map<string, string[]>();

    Object.entries(exposes).forEach(([id, request]) => {
        const ids = idsByRequest.get(request);

        if (ids) {
            ids.push(id);
        } else {
            idsByRequest.set(request, [id]);
        }
    });

    function rememberSource(sources: Map<string, string>, id: string, source: string) {
        const previous = sources.get(id);

        if (previous && previous !== source) {
            throw new Error(`modules.types: Rspack использует разные точки входа для ${id}.`);
        }

        sources.set(id, source);
    }

    function collectCompat(compilation: Compilation) {
        const id = compilation.name;
        const request = id && compatEntries.get(id);

        if (!id || !request) {
            return;
        }

        // У compat-модуля своя сборка. В её entry перед модулем могут быть полифилы.
        const dependency = compilation.entries
            .get(id)
            ?.dependencies.find((entry) => entry.request === request);
        const entry = dependency && compilation.moduleGraph.getModule(dependency);

        if (!entry) {
            return;
        }

        if (!entry.type.startsWith('javascript/')) {
            throw new Error(
                `compatModules.types: ${id}: Rspack обрабатывает ${request} как ${entry.type}. Нужен исполняемый JavaScript-модуль.`,
            );
        }

        const source = entry.nameForCondition();

        if (source) {
            rememberSource(compatSources, id, source);
        }
    }

    function collectFederation(compilation: Compilation) {
        const dependency = compilation.entries
            .get(containerName)
            ?.dependencies.find(({ type }) => type === 'container entry');

        const container = dependency && compilation.moduleGraph.getModule(dependency);

        if (!container) {
            return;
        }

        (container.blocks ?? []).forEach((block) => {
            block.dependencies.forEach((exposed) => {
                const ids = exposed.request && idsByRequest.get(exposed.request);

                if (!ids) {
                    return;
                }

                const source = compilation.moduleGraph.getModule(exposed)?.nameForCondition();

                if (!source) {
                    return;
                }

                ids.forEach((id) => rememberSource(entries, id, source));
            });
        });
    }

    function collectChunkOwners(compilation: Compilation) {
        compilation.namedChunks.forEach((chunk, key) => {
            if (!chunk.files.size) {
                return;
            }

            // Сборки пишут в общий манифест. У повторного ключа нет однозначного владельца.
            chunkOwners.set(key, chunkOwners.has(key) ? undefined : compilation.name);
        });
    }

    const plugin: RspackPluginInstance = {
        apply(compiler) {
            compiler.hooks.thisCompilation.tap('ModuleContracts', (compilation) => {
                compilation.hooks.finishModules.tap('ModuleContracts', () => {
                    collectFederation(compilation);
                    collectCompat(compilation);
                });

                if (compatEntries.size) {
                    compilation.hooks.afterProcessAssets.tap('ModuleContracts', () =>
                        collectChunkOwners(compilation),
                    );
                }
            });
        },
    };

    return {
        plugin,
        getEntries() {
            const missing = Object.keys(exposes).filter((id) => !entries.has(id));

            if (missing.length) {
                throw new Error(
                    `modules.types: в контейнере Rspack не найдены экспоузы ${missing.join(', ')}.`,
                );
            }

            // Сборки завершаются параллельно, порядок в контракте задаёт конфиг.
            const result = new Map(entries);

            compatEntries.forEach((request, id) => {
                const source = compatSources.get(id);

                if (!source || !chunkOwners.has(id)) {
                    throw new Error(`compatModules.types: Rspack не нашёл ${request} для ${id}.`);
                }

                const conflict = getModuleManifestKeys(id).find(
                    (key) => chunkOwners.has(key) && chunkOwners.get(key) !== id,
                );

                if (conflict) {
                    throw new Error(
                        `compatModules.types: ключ ${conflict} в манифесте занят другой сборкой.`,
                    );
                }

                result.set(id, source);
            });

            return result;
        },
    };
}
