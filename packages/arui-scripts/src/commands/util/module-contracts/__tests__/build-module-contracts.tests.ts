import fs from 'fs';
import path from 'path';

import { consumerSource, factorySources } from '../__fixtures__/consumer';
import {
    checkPackedConsumer,
    createPortableProject,
    type PortableProject,
    scriptsModulesDirectory,
} from '../__fixtures__/portable-contract';
import { buildModuleContracts } from '../build-module-contracts';

describe('module contracts', () => {
    let project: PortableProject;
    let dto: string;

    const output = () => path.join(project.cwd, '.build/module-contracts');
    const readPackage = () =>
        JSON.parse(fs.readFileSync(path.join(output(), 'package.json'), 'utf8'));

    beforeEach(() => {
        project = createPortableProject(
            { paths: { '#/*': ['./src/*'] } },
            { Credit: './src/credit', ReactCredit: './src/default', Factory: './src/factory' },
        );
        dto = path.join(project.root, 'dto');
        project.write(
            '../dto/package.json',
            JSON.stringify({ name: '@fixture/dto', version: '2.0.1', types: './index.d.ts' }),
        );
        project.write('../dto/index.d.ts', 'export type Credit = { balance: number };');
        project.link(dto, '@fixture/dto');
        project.link(scriptsModulesDirectory, '@alfalab/scripts-modules');
        project.write('src/global.d.ts', 'declare module "*.css";');
        project.write('src/params.ts', 'export type Params = { clientId: string; width: number };');
        project.write(
            'src/credit.ts',
            `
            import type { Params } from '#/params';
            import type { Credit } from '@fixture/dto';
            import './styles.css';
            export function mount(target: HTMLElement, params: Params, state: { baseUrl: string; hostAppId: string; credit: Credit }): void {}
            export function unmount(): void {}
        `,
        );
        project.write(
            'src/default.ts',
            `
            import { createReactModule, type ReactModuleProps } from '@alfalab/scripts-modules/react';
            export default createReactModule({ Component: (props: ReactModuleProps<{ theme: 'light' | 'dark' }>) => null });
        `,
        );
        project.write('src/factory.ts', factorySources.default);
    });

    it.each(Object.entries(factorySources))(
        'checks a portable %s factory without producer sources',
        async (_kind, source) => {
            project.write('src/factory.ts', source);

            expect(buildModuleContracts(project.config)).toBe(output());
            expect(
                fs.readFileSync(
                    path.join(output(), 'declarations/src/credit.ts/index.d.ts'),
                    'utf8',
                ),
            ).not.toContain('#/');

            // Повторная генерация внутри проверки заодно проверяет, что каталог пересоздаётся.
            const manifest = await checkPackedConsumer(project, consumerSource, {
                '@fixture/dto': dto,
                '@alfalab/scripts-modules': scriptsModulesDirectory,
            });

            expect(manifest).toMatchObject({
                name: '@fixture/contracts',
                version: '1.0.0',
                peerDependencies: { '@fixture/dto': '^2.0.1' },
            });
            expect(manifest).not.toHaveProperty('dependencies');
            expect(manifest.peerDependencies['@alfalab/scripts-modules']).toMatch(
                /^\^\d+\.\d+\.\d+$/,
            );
        },
        60000,
    );

    it('names createReactModule types without the main package entry in the program', () => {
        project.config.modules.exposes = { ReactCredit: './src/default' };

        expect(buildModuleContracts(project.config)).toBe(output());
    }, 30000);

    it('validates a package written outside the project against its dependencies', () => {
        project.config.serverOutputPath = path.join(project.root, 'dist');

        expect(buildModuleContracts(project.config)).toBe(
            path.join(project.root, 'dist/module-contracts'),
        );
    }, 30000);

    it('keeps build assets when the contract output collides with assetsPath', () => {
        project.config.clientOutputPath = path.join(output(), 'assets');
        project.write('.build/module-contracts/assets/remoteEntry.js', 'runtime');

        expect(() => buildModuleContracts(project.config)).toThrow('пересекается с выходом');
        expect(fs.readFileSync(path.join(output(), 'assets/remoteEntry.js'), 'utf8')).toBe(
            'runtime',
        );
    });

    it('removes a previous package when generation fails', () => {
        buildModuleContracts(project.config);
        project.write('src/credit.ts', 'export const broken: number = "text";');

        expect(() => buildModuleContracts(project.config)).toThrow('not assignable');
        expect(fs.existsSync(output())).toBe(false);
    }, 30000);

    it('uses modules.types.version instead of the application version', () => {
        project.config.modules.types.version = '2.0.0-rc.1';
        project.config.version = 'next';
        buildModuleContracts(project.config);

        expect(readPackage().version).toBe('2.0.0-rc.1');
    }, 30000);

    it('requires a SemVer package version', () => {
        project.config.version = 'next';

        expect(() => buildModuleContracts(project.config)).toThrow('SemVer');
    });

    it('rejects a non-SemVer override even if the application version is valid', () => {
        project.config.modules.types.version = 'next';

        expect(() => buildModuleContracts(project.config)).toThrow('SemVer');
    });

    it.each(['5.2.2', '7.0.2'])(
        'rejects TypeScript %s without the needed Compiler API',
        (version) => {
            const typescript = path.join(project.cwd, 'node_modules/typescript');

            fs.unlinkSync(typescript);
            project.write(
                'node_modules/typescript/package.json',
                JSON.stringify({ name: 'typescript', version }),
            );

            expect(() => buildModuleContracts(project.config)).toThrow('TypeScript 5.3–6.x');
        },
    );

    it('ignores unrelated declaration conflicts in provider environment types', () => {
        project.setCompilerOptions({ types: ['@fixture/environment'] });
        project.write(
            'node_modules/@fixture/environment/package.json',
            JSON.stringify({
                name: '@fixture/environment',
                version: '1.0.0',
                types: './index.d.ts',
            }),
        );
        project.write(
            'node_modules/@fixture/environment/index.d.ts',
            `
            interface EnvironmentBase { version: string }
            interface LegacyEnvironment extends EnvironmentBase { version: number }
        `,
        );

        expect(() => buildModuleContracts(project.config)).not.toThrow();
    }, 30000);

    it('does not read or generate anything when disabled', () => {
        fs.rmSync(project.cwd, { recursive: true, force: true });

        expect(
            buildModuleContracts({
                ...project.config,
                modules: { ...project.config.modules, types: false },
            }),
        ).toBeUndefined();
    });

    it('still rejects invalid declarations included in the public contract', () => {
        project.write(
            'src/params.d.ts',
            `
            interface BaseParams { clientId: string }
            export interface Params extends BaseParams { clientId: number; width: number }
        `,
        );
        fs.rmSync(path.join(project.cwd, 'src/params.ts'));

        expect(() => buildModuleContracts(project.config)).toThrow('incorrectly extends');
        expect(fs.existsSync(output())).toBe(false);
    }, 30000);

    it('rejects declarations relying on unexported provider globals and removes them', () => {
        project.setCompilerOptions({ types: ['node'] });
        project.link(path.dirname(require.resolve('@types/node/package.json')), '@types/node');
        project.write('src/credit.ts', 'export type State = NodeJS.Process;');

        expect(() => buildModuleContracts(project.config)).toThrow(
            'без настроек проекта микрофронта',
        );
        expect(fs.existsSync(output())).toBe(false);
    }, 30000);
});
