import { type Compilation, type RspackPluginInstance } from '@rspack/core';

export function collectModuleEntries(containerName: string, exposes: Record<string, string>) {
    const entries = new Map<string, string>();
    const idsByRequest = new Map<string, string[]>();

    Object.entries(exposes).forEach(([id, request]) => {
        const ids = idsByRequest.get(request);

        if (ids) {
            ids.push(id);
        } else {
            idsByRequest.set(request, [id]);
        }
    });

    function collect(compilation: Compilation) {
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

                ids.forEach((id) => {
                    const previous = entries.get(id);

                    if (previous && previous !== source) {
                        throw new Error(
                            `modules.types: Rspack использует разные точки входа для ${id}.`,
                        );
                    }

                    entries.set(id, source);
                });
            });
        });
    }

    const plugin: RspackPluginInstance = {
        apply(compiler) {
            compiler.hooks.thisCompilation.tap('ModuleContracts', (compilation) => {
                compilation.hooks.finishModules.tap('ModuleContracts', () => collect(compilation));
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

            return entries;
        },
    };
}
