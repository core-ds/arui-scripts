import path from 'path';

import {
    checkPackedConsumer,
    createPortableProject,
    type PortableProject,
} from '../__fixtures__/portable-contract';

describe('npm packages used by public types', () => {
    let project: PortableProject;
    let ui: string;

    beforeEach(() => {
        project = createPortableProject();
        ui = path.join(project.root, 'ui');
        project.write('../ui/package.json', '{"name":"ui","version":"1.0.0","types":"index.d.ts"}');
        project.write('../ui/index.d.ts', 'export interface Theme { base: string }');
        project.link(ui, 'ui');
    });

    it('accepts a subpath of a package without exports', async () => {
        project.write('../ui/button/index.d.ts', 'export type ButtonProps = { size: number };');

        project.write(
            'src/index.ts',
            "import type { ButtonProps } from 'ui/button'; export const factory = (props: ButtonProps) => props.size;",
        );

        const manifest = await checkPackedConsumer(
            project,
            `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            const size: number = widget.factory({ size: 48 });
            // @ts-expect-error The subpath type keeps its fields.
            widget.factory({ size: '48' });
        `,
            { ui },
            'bundler',
        );

        expect(manifest.peerDependencies).toEqual({ ui: '^1.0.0' });
    }, 30000);

    it('ignores errors inside declarations of the packages themselves', () => {
        project.write(
            '../ui/index.d.ts',
            '/// <reference types="not-installed" />\nimport type { Gone } from \'not-installed\'; export type Size = number; export type Lost = Gone;',
        );

        project.write(
            'src/index.ts',
            "import type { Size } from 'ui'; export const factory = (size: Size) => size;",
        );

        expect(() => project.build()).not.toThrow();
    }, 30000);

    it('publishes package augmentations written in project .ts files', async () => {
        project.write(
            'src/theme.ts',
            "import 'ui'; declare module 'ui' { interface Theme { brand: number } }",
        );

        project.write('src/implementation.ts', "import './theme'; export const scale = 1;");

        project.write(
            'src/index.ts',
            "import type { Theme } from 'ui'; import { scale } from './implementation'; export const factory = (theme: Theme) => theme.brand * scale;",
        );

        await checkPackedConsumer(
            project,
            `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            widget.factory({ base: 'red', brand: 1 });
            // @ts-expect-error The augmented field is required by the contract.
            widget.factory({ base: 'red' });
        `,
            { ui },
        );
    }, 30000);

    it('asks for a version of an unversioned workspace package', () => {
        project.write('../ui/package.json', '{"name":"ui","private":true,"types":"index.d.ts"}');
        project.write('../package.json', '{"name":"monorepo","version":"1.0.0"}');

        project.write(
            'src/index.ts',
            "import type { Theme } from 'ui'; export const factory = (theme: Theme) => theme.base;",
        );

        expect(() => project.build()).toThrow('укажите version');
    }, 30000);

    it('references global JSX types of the automatic runtime', async () => {
        const jsx = path.join(project.root, 'jsx');

        project.setCompilerOptions({ jsx: 'react-jsx', jsxImportSource: '@fixture/jsx' });

        project.write(
            '../jsx/package.json',
            '{"name":"@fixture/jsx","version":"1.0.0","exports":{"./jsx-runtime":"./jsx-runtime.d.ts"}}',
        );

        project.write(
            '../jsx/jsx-runtime.d.ts',
            'export {}; declare global { namespace JSX { interface Element { tag: string } interface IntrinsicElements { b: {} } } }',
        );

        project.link(jsx, '@fixture/jsx');
        // Явного импорта пакета с JSX в проекте нет: его добавляет сам TypeScript.
        project.write('src/index.tsx', 'export const factory = (): JSX.Element => <b />;');

        await checkPackedConsumer(
            project,
            `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            const tag: string = widget.factory().tag;
            // @ts-expect-error The JSX element keeps its type.
            const wrong: number = widget.factory().tag;
        `,
            { '@fixture/jsx': jsx },
        );
    }, 30000);

    it.each([
        [
            'an export assignment',
            'export = Ui; declare namespace Ui { interface Theme { base: string } }',
            'ui',
        ],
        ['a re-export', "export { Theme } from './theme';", 'ui/theme'],
    ])(
        'publishes augmentations of a type imported by name from %s',
        async (_name, declaration, augmented) => {
            project.write('../ui/index.d.ts', declaration);
            project.write('../ui/theme.d.ts', 'export interface Theme { base: string }');

            project.write(
                'src/theme.ts',
                `import '${augmented}'; declare module '${augmented}' { interface Theme { brand: number } }`,
            );

            project.write(
                'src/index.ts',
                "import type { Theme } from 'ui'; export const factory = (theme: Theme) => theme.brand;",
            );

            await checkPackedConsumer(
                project,
                `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            widget.factory({ base: 'red', brand: 1 });
            // @ts-expect-error The augmented field is required by the contract.
            widget.factory({ base: 'red' });
        `,
                { ui },
                'bundler',
            );
        },
        30000,
    );

    it('does not require a package that only repeats DOM interfaces', async () => {
        project.write(
            '../ui/index.d.ts',
            'export const render: (id: string) => void; declare global { interface Element {} interface HTMLElement extends Element {} }',
        );

        project.write(
            'src/index.ts',
            "import { render } from 'ui'; export const mount = (target: HTMLElement, params: { width: number }) => render(target.id + params.width);",
        );

        const manifest = await checkPackedConsumer(
            project,
            `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            widget.mount(document.body, { width: 1 });
            // @ts-expect-error The parameters keep their types.
            widget.mount(document.body, { width: '1' });
        `,
        );

        expect(manifest.peerDependencies).toEqual({});
    }, 30000);

    it.each([
        ['a member', 'interface HTMLElement { widgetId: string }'],
        [
            'a base type',
            'interface Widget { widgetId: string } interface HTMLElement extends Widget {}',
        ],
    ])(
        'requires a package that adds %s to a DOM interface',
        async (_name, declaration) => {
            project.write('../ui/index.d.ts', `export {}; declare global { ${declaration} }`);

            project.write(
                'src/index.ts',
                "import 'ui'; export const factory = (target: HTMLElement) => target.widgetId;",
            );

            const manifest = await checkPackedConsumer(
                project,
                `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            const id: string = widget.factory(document.body);
            const own: string = document.body.widgetId;
        `,
                { ui },
            );

            expect(manifest.peerDependencies).toEqual({ ui: '^1.0.0' });
        },
        30000,
    );
});
