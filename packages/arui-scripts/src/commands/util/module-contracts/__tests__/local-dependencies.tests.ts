import path from 'path';

import {
    checkPackedConsumer,
    createPortableProject,
    type PortableProject,
} from '../__fixtures__/portable-contract';
import { buildModuleContracts } from '../build-module-contracts';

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

        expect(() => buildModuleContracts(project.config)).toThrow('за пределами проекта');
    }, 30000);
});
