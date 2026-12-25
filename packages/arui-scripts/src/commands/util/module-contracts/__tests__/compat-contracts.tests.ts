import fs from 'fs';
import path from 'path';

import { type Configuration, container, rspack } from '@rspack/core';

import { validateModuleTypes } from '../../../../configs/app-configs/validate-module-types';
import { checkPackedConsumer, createPortableProject } from '../__fixtures__/portable-contract';
import { buildModuleContracts, checkModuleContractsOutput } from '../build-module-contracts';
import { collectModuleEntries } from '../collect-module-entries';

function compile(configs: Configuration[]) {
    return new Promise<void>((resolve, reject) => {
        rspack(configs, (error, stats) => {
            if (error || stats?.hasErrors()) {
                reject(error ?? new Error(stats?.toString('errors-only')));

                return;
            }

            resolve();
        });
    });
}

const compatModules = {
    types: { packageName: '@fixture/contracts' },
    exposes: {
        Balance: { entry: './src/index', contract: 'default' as const },
        Legacy: { entry: './src/legacy' },
    },
};

it('сохраняет экспорты Module Federation и значение compat-модуля из одного исходника в установленном пакете', async () => {
    const project = createPortableProject();
    const { cwd, config } = project;
    const provider = { ...config, compatModules };
    const collector = collectModuleEntries(
        'provider',
        config.modules.exposes,
        validateModuleTypes(provider)?.compatEntries,
    );
    const missing = collectModuleEntries('provider', {}, new Map([['Balance', './other']]));

    project.write('src/polyfill.js', 'window.ready = true;');
    project.write('src/legacy.js', 'window.Legacy = {};');
    project.write(
        'src/index.ts',
        `
        export const title = 'Balance';
        export default function balance(amount = 0) { return { amount }; }
        Object.assign(window, { Balance: balance });
    `,
    );

    const common = {
        context: cwd,
        resolve: { extensions: ['.ts', '.js'] },
        output: { path: path.join(cwd, 'assets') },
    };

    await compile([
        {
            ...common,
            mode: 'production',
            entry: {},
            plugins: [
                new container.ModuleFederationPluginV1({
                    name: 'provider',
                    filename: 'remoteEntry.js',
                    exposes: config.modules.exposes,
                }),
                collector.plugin,
            ],
        },
        {
            ...common,
            mode: 'production',
            name: 'Balance',
            entry: { Balance: ['./src/polyfill.js', compatModules.exposes.Balance.entry] },
            plugins: [collector.plugin, missing.plugin],
        },
    ]);

    expect(() => missing.getEntries()).toThrow('Balance');

    const build = () => buildModuleContracts(provider, collector.getEntries());

    await checkPackedConsumer(
        { ...project, build },
        `
        import type { ModuleContracts } from '@fixture/contracts';
        declare const modules: ModuleContracts;
        const title: string = modules.Widget.title;
        const result: number = modules.Widget.default(10).amount;
        const amount: number = modules.Balance(10).amount;
        // @ts-expect-error The argument must be a number.
        modules.Balance('10');
        // @ts-expect-error Only the value assigned to window is available.
        modules.Balance.title;
        // @ts-expect-error Side-effect entries without a contract are omitted.
        modules.Legacy;
    `,
    );
}, 30000);

it.each([
    ['index.mts', 'asset'],
    ['index.ts', 'asset/source'],
])('отклоняет точку входа %s, которую Rspack собирает как %s', async (file, type) => {
    const { cwd, write } = createPortableProject();
    const request = `./src/${file}`;
    const selected = collectModuleEntries('provider', {}, new Map([['Balance', request]]));

    write(request, 'const balance = () => 1; window.Balance = balance; export default balance;');
    await expect(
        compile([
            {
                context: cwd,
                mode: 'production',
                name: 'Balance',
                entry: { Balance: request },
                module: { rules: [{ test: /\.m?ts$/, type }] },
                output: { path: path.join(cwd, 'assets') },
                plugins: [selected.plugin],
            },
        ]),
    ).rejects.toThrow(`compatModules.types: Balance: Rspack обрабатывает ${request} как ${type}`);
});

it.each(['main', 'vendor-main'])(
    'отклоняет чужой чанк с ключом %s только для выбранного compat-модуля',
    async (key) => {
        const { cwd, write } = createPortableProject();
        const selected = collectModuleEntries(
            'provider',
            {},
            new Map([['main', './src/index.ts']]),
        );
        const disabled = collectModuleEntries('provider', {});
        const common = {
            context: cwd,
            output: { path: path.join(cwd, 'assets'), filename: '[name].[contenthash].js' },
            plugins: [selected.plugin, disabled.plugin],
        };

        write('src/client.js', 'window.ready = true;');
        write('src/index.ts', 'export default () => 1;');
        await compile([
            { ...common, mode: 'production', entry: { [key]: './src/client.js' } },
            { ...common, mode: 'production', name: 'main', entry: { main: './src/index.ts' } },
        ]);

        expect(() => selected.getEntries()).toThrow(`ключ ${key}`);
        expect(disabled.getEntries()).toEqual(new Map());
    },
);

it.each([
    'Object.assign(window, { Balance: {} });',
    'export default undefined;',
    'export default false;',
    'export default 0;',
    "export default '';",
    'export default 0n;',
    'export default JSON.parse("null");',
    'export type { default } from "./factory";',
    'export default Math.random() ? () => 1 : null;',
])(
    'отклоняет compat-модуль без типизированного значения по умолчанию (%s)',
    (source) => {
        const { config, cwd, write } = createPortableProject();
        const provider = { ...config, modules: null, compatModules };
        const entries = new Map([['Balance', path.join(cwd, 'src/index.ts')]]);
        const directory = path.join(config.serverOutputPath, 'module-contracts');

        write('src/factory.ts', 'export default () => 1;');
        write('src/index.ts', source);
        write('.build/module-contracts/index.d.ts', 'export type Old = string;');

        expect(() => buildModuleContracts(provider, entries)).toThrow(
            'compatModules.types: Balance',
        );
        expect(fs.existsSync(directory)).toBe(false);
    },
    30000,
);

it('проверяет выходные файлы и точки входа при генерации только для compat-модулей', () => {
    const { config, cwd, write } = createPortableProject();
    const provider = { ...config, modules: null, compatModules };
    const output = path.join(config.serverOutputPath, 'module-contracts/client.js');
    const javascript = new Map([['Balance', path.join(cwd, 'src/index.js')]]);

    write('src/index.ts', 'export default () => 1;');

    expect(() => checkModuleContractsOutput(provider, [output])).toThrow(
        /compatModules\.types: .*пересекается/,
    );
    expect(() => buildModuleContracts(provider, javascript)).toThrow(
        'compatModules.types: Balance',
    );
    expect(() => buildModuleContracts(provider, new Map())).toThrow('Balance');
});
