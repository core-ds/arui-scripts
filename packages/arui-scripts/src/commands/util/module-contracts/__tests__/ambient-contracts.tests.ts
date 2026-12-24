import path from 'path';

import { checkPackedConsumer, createPortableProject } from '../__fixtures__/portable-contract';

it('includes ambient types used by the contract without changing unrelated host globals', async () => {
    const project = createPortableProject();

    project.write('src/dto.d.ts', 'type ContractWidth = number;');

    project.write(
        'src/globals.d.ts',
        'export {}; declare global { interface ContractParams { width: ContractWidth } }',
    );

    project.write('src/local.d.ts', 'interface Window { widgetLocalFlags: string }');

    project.write(
        'src/index.ts',
        'export const factory = (params: ContractParams) => params.width;',
    );

    await checkPackedConsumer(
        project,
        `
            import type { ModuleContracts } from '@fixture/contracts';
            declare global { interface Window { widgetLocalFlags: number } }
            const local: number = window.widgetLocalFlags;
            declare const widget: ModuleContracts['Widget'];
            const width: number = widget.factory({ width: 123 });
            // @ts-expect-error The reachable ambient types retain their field types.
            widget.factory({ width: '123' });
        `,
    );
}, 30000);

it.each(['bundler', 'nodenext'])(
    'references globals from imported packages with moduleResolution=%s',
    async (mode) => {
        const nodeNext = mode === 'nodenext';

        const project = createPortableProject(
            nodeNext ? { module: 'nodenext', moduleResolution: 'nodenext' } : {},
        );

        const view = path.join(project.root, 'view');

        if (nodeNext) {
            project.write('package.json', '{"name":"provider","type":"module"}');
        }

        project.write(
            '../view/package.json',
            JSON.stringify({
                name: '@fixture/view',
                version: '3.1.4',
                ...(nodeNext ? { exports: { import: './index.d.mts' } } : { types: 'index.d.ts' }),
            }),
        );

        project.write(
            nodeNext ? '../view/index.d.mts' : '../view/index.d.ts',
            'export declare function render(): ViewNode.Element;\ndeclare global { namespace ViewNode { interface Element { tag: string } } }',
        );

        project.link(view, '@fixture/view');

        // Импорт нужен только значению, поэтому из декларации он пропадает.
        project.write(
            'src/index.ts',
            "import { render } from '@fixture/view'; export const factory = (): ViewNode.Element => render();",
        );

        const manifest = await checkPackedConsumer(
            project,
            `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            const tag: string = widget.factory().tag;
            // @ts-expect-error The global type retains its fields.
            const wrong: number = widget.factory().tag;
        `,
            { '@fixture/view': view },
        );

        expect(manifest.peerDependencies).toEqual({ '@fixture/view': '^3.1.4' });
    },
    30000,
);

it('keeps reference paths when one of them is a substring of another', async () => {
    const project = createPortableProject();

    project.write('src/a.d.ts', 'type ContractWidth = number;');
    project.write('src/dto/a.d.ts', 'type ContractHeight = string;');

    project.write(
        'src/dto/index.d.ts',
        [
            '/// <reference path="../a.d.ts" />',
            '/// <reference path="./a.d.ts" />',
            'export type Size = { width: ContractWidth; height: ContractHeight };',
        ].join('\n'),
    );

    project.write(
        'src/index.ts',
        "import type { Size } from './dto'; export const factory = (size: Size) => size;",
    );

    await checkPackedConsumer(
        project,
        `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            widget.factory({ width: 1, height: '1' });
            // @ts-expect-error Both referenced declarations retain their types.
            widget.factory({ width: '1', height: 1 });
        `,
    );
}, 30000);

it('publishes global types declared in project .ts files next to styles', async () => {
    const project = createPortableProject();

    project.write('src/global-definitions.d.ts', "declare module '*.css';");
    project.write('src/theme.css', '');

    // Без импорта стилей файл остаётся модулем: иначе `declare global` в нём недопустим.
    project.write(
        'src/theme.ts',
        "import './theme.css'; declare global { interface WidgetTheme { color: string } }",
    );

    project.write('src/implementation.ts', "import './theme'; export const suffix = '!';");

    project.write(
        'src/index.ts',
        "import { suffix } from './implementation'; export const factory = (theme: WidgetTheme) => theme.color + suffix;",
    );

    await checkPackedConsumer(
        project,
        `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            widget.factory({ color: 'red' });
            // @ts-expect-error The global type keeps its fields.
            widget.factory({ color: 1 });
        `,
    );
}, 30000);

it('publishes global types from project .ts files that nothing imports', async () => {
    const project = createPortableProject();

    project.write('src/params.d.ts', 'interface WidgetParams { width: number }');

    project.write(
        'src/extra.ts',
        'export {}; declare global { interface WidgetParams { title: string } }',
    );

    project.write('src/index.ts', 'export const factory = (params: WidgetParams) => params.title;');

    await checkPackedConsumer(
        project,
        `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            widget.factory({ width: 1, title: '' });
            // @ts-expect-error The field from the unimported file is required.
            widget.factory({ width: 1 });
        `,
    );
}, 30000);
