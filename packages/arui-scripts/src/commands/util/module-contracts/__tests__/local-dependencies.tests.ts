import path from 'path';

import {
    checkPackedConsumer,
    createPortableProject,
    type PortableProject,
} from '../__fixtures__/portable-contract';

describe('local dependencies with separate declarations', () => {
    let project: PortableProject;

    beforeEach(() => {
        project = createPortableProject();
        project.write('../foo/package.json', '{"name":"foo","version":"1.2.3","main":"index.js"}');
        project.write('../foo/index.js', 'module.exports = {};');

        project.write(
            '../foo-types/package.json',
            '{"name":"@types/foo","version":"1.2.4","types":"index.d.ts"}',
        );

        project.write('../foo-types/index.d.ts', 'export type DTO = { account: string };');
        project.link(path.join(project.root, 'foo'), 'foo');
        project.link(path.join(project.root, 'foo-types'), '@types/foo');

        project.write(
            'src/index.ts',
            "import type { DTO } from 'foo'; export function factory(params: DTO) { return params.account; }",
        );
    });

    it('requires only the installed package that provides the declarations', async () => {
        project.write(
            'package.json',
            JSON.stringify({
                name: 'provider',
                version: '1.0.0',
                dependencies: { foo: 'workspace:*' },
                devDependencies: { '@types/foo': '1.2.4' },
            }),
        );

        const manifest = await checkPackedConsumer(
            project,
            `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            const account: string = widget.factory({ account: '123' });
            // @ts-expect-error The separately published DTO must retain its fields.
            widget.factory({ account: 123 });
        `,
            { '@types/foo': path.join(project.root, 'foo-types') },
        );

        expect(manifest.peerDependencies).toEqual({ '@types/foo': '^1.2.4' });
    }, 30000);
});

describe('source files outside the project', () => {
    let project: PortableProject;

    beforeEach(() => {
        // Соседний пакет монорепы, подключённый исходниками через paths.
        project = createPortableProject({ paths: { '@shared/*': ['../shared/*'] } });

        project.write(
            '../shared/format.ts',
            'export type Amount = { value: number }; export const format = (amount: Amount) => amount.value.toFixed(2);',
        );
    });

    it('allows imports used only by the implementation', async () => {
        project.write(
            'src/index.ts',
            "import { format } from '@shared/format'; export const factory = (value: number): string => format({ value });",
        );

        await checkPackedConsumer(
            project,
            `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            const text: string = widget.factory(1);
            // @ts-expect-error The implementation-only import keeps the public signature.
            widget.factory('1');
        `,
        );
    }, 30000);

    it('rejects public types declared outside the project', () => {
        project.write(
            'src/index.ts',
            "import type { Amount } from '@shared/format'; export const factory = (amount: Amount) => amount.value;",
        );

        expect(() => project.build()).toThrow('за пределами проекта');
    }, 30000);
});

describe('local modules named like Node.js builtins', () => {
    it('publishes the local module instead of the Node.js one', async () => {
        const project = createPortableProject({ paths: { events: ['./src/events'] } });

        // @types/node установлен, но в типы проекта не подключён.
        project.link(path.dirname(require.resolve('@types/node/package.json')), '@types/node');

        project.write(
            'src/events.ts',
            'export type EventEmitter = { fire: (id: number) => void };',
        );

        project.write(
            'src/index.ts',
            "import type { EventEmitter } from 'events'; export const factory = (emitter: EventEmitter) => emitter.fire(1);",
        );

        const manifest = await checkPackedConsumer(
            project,
            `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            widget.factory({ fire: (id: number) => undefined });
            // @ts-expect-error The local emitter has no Node.js methods.
            widget.factory({ emit: () => true });
        `,
        );

        expect(manifest.peerDependencies).toEqual({});
    }, 30000);

    it('keeps a string type argument that matches a module name', async () => {
        const project = createPortableProject({ paths: { '*': ['./src/*'] } });

        project.write('src/user/index.ts', 'export const loadUser = (id: number) => String(id);');

        project.write(
            'src/handler.ts',
            `
            export type Params<Kind extends string> = { type: Kind; id: number };
            export const createHandler =
                <Kind extends string>(type: Kind, load: (id: number) => string) =>
                (params: Params<Kind>) => load(params.id);
        `,
        );

        project.write(
            'src/index.ts',
            "import { createHandler } from 'handler'; import { loadUser } from 'user'; export const factory = createHandler('user', loadUser);",
        );

        await checkPackedConsumer(
            project,
            `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            widget.factory({ type: 'user', id: 1 });
            // @ts-expect-error The literal keeps its value.
            widget.factory({ type: 'account', id: 1 });
        `,
        );
    }, 30000);
});
