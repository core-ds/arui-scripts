import { type Compilation, type RspackPluginInstance } from '@rspack/core';

type ContainerExpose = [id: string, options: { import: string[] }];

export function collectModuleEntries(containerName: string, ids: string[]) {
    const entries = new Map<string, string>();
    const expected = new Set(ids);

    function collect(compilation: Compilation) {
        const dependency = compilation.entries
            .get(containerName)
            ?.dependencies.find(({ type }) => type === 'container entry');
        const container = dependency && compilation.moduleGraph.getModule(dependency);

        if (!container) return;

        // Rspack 2 хранит фактические ID и запросы экспоузов в идентификаторе контейнера.
        // Блоки в том же порядке содержат зависимости, уже разрешенные Rspack.
        const identifier = container.identifier();
        const start = identifier.indexOf(' [');
        const exposes: ContainerExpose[] = start < 0 ? [] : JSON.parse(identifier.slice(start));
        const blocks = container.blocks ?? [];

        exposes.forEach(([id, options], index) => {
            if (!expected.has(id)) return;

            const dependencies = blocks[index]?.dependencies;
            const exposed = dependencies?.[0];

            if (
                options.import.length !== 1 ||
                dependencies?.length !== 1 ||
                exposed?.request !== options.import[0]
            ) {
                throw new Error(
                    `modules.types: не удалось однозначно определить экспоуз ${id} в Rspack.`,
                );
            }
            const source =
                exposed && compilation.moduleGraph.getModule(exposed)?.nameForCondition();

            if (!source) return;
            if (entries.has(id) && entries.get(id) !== source) {
                throw new Error(`modules.types: Rspack использует разные точки входа для ${id}.`);
            }
            entries.set(id, source);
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
            const missing = ids.filter((id) => !entries.has(id));

            if (missing.length) {
                throw new Error(
                    `modules.types: в контейнере Rspack не найдены экспоузы ${missing.join(', ')}.`,
                );
            }

            return entries;
        },
    };
}
