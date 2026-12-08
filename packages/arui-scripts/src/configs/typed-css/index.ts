import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import {
    type Compiler,
    type Configuration,
    rspack,
    type RuleSetRule,
    type Stats,
} from '@rspack/core';

import { HEADER } from './constants';

const loaderPath = require.resolve('./loader');

type UseItem = { loader: string; options?: Record<string, unknown> };

export function cssModuleRules(
    rules: NonNullable<Configuration['module']>['rules'],
): RuleSetRule[] {
    return (rules || []).flatMap((rule) => {
        if (!rule || typeof rule !== 'object') return [];
        const use = Array.isArray(rule.use) ? rule.use : [];
        const moduleLoader = use.find(
            (item) =>
                typeof item === 'object' &&
                item?.loader?.includes('css-loader') &&
                (item.options as { modules?: unknown })?.modules,
        );

        return [
            ...(moduleLoader ? [rule] : []),
            ...cssModuleRules(rule.oneOf),
            ...cssModuleRules(rule.rules),
        ];
    });
}

export async function scanCssFiles(root: string): Promise<string[]> {
    const entries = await fs.readdir(root, { withFileTypes: true });
    const result = await Promise.all(
        entries.map(async (entry) => {
            const filename = path.join(root, entry.name);

            if (entry.isDirectory() && entry.name !== 'node_modules') return scanCssFiles(filename);
            if (!entry.isFile()) return [];
            if (entry.name.endsWith('.module.css')) return [filename];
            if (entry.name.endsWith('.module.css.d.ts')) {
                try {
                    await fs.access(filename.slice(0, -5));
                } catch (error) {
                    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
                    if ((await fs.readFile(filename, 'utf8')).startsWith(HEADER))
                        await fs.unlink(filename);
                }
            }

            return [];
        }),
    );

    return result.flat();
}

export function enableTypedCssModules(
    configuration: Configuration | Configuration[],
    root: string,
) {
    const configurations = Array.isArray(configuration) ? configuration : [configuration];

    configurations.forEach((config) => {
        cssModuleRules(config.module?.rules).forEach((rule) => {
            const use = rule.use as UseItem[];
            const index = use.findIndex((item) => item?.loader?.includes('css-loader'));

            if (!use.some((item) => item?.loader === loaderPath))
                use.splice(index, 0, {
                    loader: loaderPath,
                    options: {
                        namedExport: (use[index].options?.modules as { namedExport?: boolean })
                            ?.namedExport,
                        esModule: use[index].options?.esModule,
                    },
                });
        });
        // eslint-disable-next-line no-param-reassign
        config.plugins = [
            ...(config.plugins || []),
            {
                apply(compiler: Compiler) {
                    compiler.hooks.watchRun.tapPromise('TypedCssCleanup', async () => {
                        await scanCssFiles(root);
                    });
                },
            },
        ];
    });

    return configuration;
}

// A CSS-only pass runs before TypeScript or either application compiler starts.
// It reuses the effective client rules (including overrides and PostCSS), but emits no application assets.
export async function generateCssTypes(
    configuration: Configuration | Configuration[],
    root: string,
) {
    const files = await scanCssFiles(root);

    if (!files.length) return;
    const output = await fs.mkdtemp(path.join(os.tmpdir(), 'arui-css-types-'));

    try {
        const configurations = Array.isArray(configuration) ? configuration : [configuration];
        const declarations = new Map<string, string>();

        for (const config of configurations) {
            const rules = cssModuleRules(config.module?.rules).map((rule) => {
                const use = rule.use as UseItem[];
                const index = use.findIndex((item) => item?.loader?.includes('css-loader'));
                const css = use[index];
                const options = css.options || {};
                let modules: object = {};

                if (options.modules && typeof options.modules === 'object')
                    modules = options.modules;
                else if (typeof options.modules === 'string') modules = { mode: options.modules };

                return {
                    ...rule,
                    use: [
                        {
                            loader: loaderPath,
                            options: {
                                namedExport: (modules as { namedExport?: boolean }).namedExport,
                                esModule: options.esModule,
                            },
                        },
                        {
                            ...css,
                            options: {
                                ...options,
                                modules: { ...modules, exportOnlyLocals: true },
                            },
                        },
                        ...use.slice(index + 1),
                    ],
                } as RuleSetRule;
            });

            if (!rules.length)
                throw new Error('typedCssModules requires a css-loader modules rule.');
            const compiler = rspack({
                mode: 'development',
                context: config.context,
                target: config.target,
                resolve: config.resolve,
                resolveLoader: config.resolveLoader,
                entry: Object.fromEntries(files.map((file, index) => [`css-${index}`, file])),
                output: { path: output },
                module: { rules },
                optimization: { minimize: false },
            });

            try {
                // eslint-disable-next-line no-await-in-loop
                const stats = await new Promise<Stats>((resolve, reject) => {
                    compiler.run((error, result) => {
                        if (error) reject(error);
                        else resolve(result!);
                    });
                });

                if (stats.hasErrors())
                    throw new Error(stats.toString({ all: false, errors: true }));
                // A single declaration cannot describe conflicting client export conventions.
                // eslint-disable-next-line no-await-in-loop
                await Promise.all(
                    files.map(async (file) => {
                        const content = await fs.readFile(`${file}.d.ts`, 'utf8');
                        const previous = declarations.get(file);

                        if (previous !== undefined && previous !== content) {
                            throw new Error(
                                `Conflicting CSS Module exports between client configurations: ${file}`,
                            );
                        }
                        declarations.set(file, content);
                    }),
                );
            } finally {
                // eslint-disable-next-line no-await-in-loop
                await new Promise<void>((resolve, reject) => {
                    compiler.close((error) => {
                        if (error) reject(error);
                        else resolve();
                    });
                });
            }
        }
    } finally {
        await fs.rm(output, { recursive: true, force: true });
    }
}
