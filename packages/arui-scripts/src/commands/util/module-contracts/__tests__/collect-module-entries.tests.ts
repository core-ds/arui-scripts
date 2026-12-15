import fs from 'fs';
import path from 'path';

import { container, rspack } from '@rspack/core';

import { createPortableProject } from '../__fixtures__/portable-contract';
import { buildModuleContracts } from '../build-module-contracts';
import { collectModuleEntries } from '../collect-module-entries';

it('uses the JavaScript expose selected by Rspack when a TypeScript sibling exists', async () => {
    const project = createPortableProject();
    const { config, cwd } = project;
    const expose = collectModuleEntries('provider', ['Widget']);

    project.write('src/index.ts', 'export const factory = (width: number) => width;');
    project.write('src/index.js', 'export const factory = (label) => label.trim();');

    const compiler = rspack({
        context: cwd,
        mode: 'production',
        entry: {},
        output: { path: path.join(cwd, 'assets') },
        resolve: { extensions: ['.js', '.ts'] },
        plugins: [
            new container.ModuleFederationPluginV1({
                name: 'provider',
                filename: 'remoteEntry.js',
                exposes: config.modules.exposes,
            }),
            expose.plugin,
        ],
    });

    await new Promise<void>((resolve, reject) => {
        compiler.run((error, stats) => {
            compiler.close((closeError) => {
                if (error || closeError) reject(error ?? closeError);
                else if (stats?.hasErrors()) reject(new Error(stats.toString()));
                else resolve();
            });
        });
    });

    expect(expose.getEntries().get('Widget')).toBe(fs.realpathSync(path.join(cwd, 'src/index.js')));
    expect(() => buildModuleContracts(config, expose.getEntries())).toThrow(
        'не найдена TypeScript-точка входа',
    );
});
