import fs from 'fs';
import path from 'path';

import {
    checkPackedConsumer,
    createPortableProject,
    type PortableProject,
} from '../__fixtures__/portable-contract';

describe('side-effect imports of an exposed module', () => {
    let project: PortableProject;

    const publishedFiles = () => {
        const directory = project.build();

        if (!directory) {
            throw new Error('Expected contract package');
        }

        return fs
            .readdirSync(directory, { recursive: true, encoding: 'utf8' })
            .filter((file) => fs.statSync(path.join(directory, file)).isFile())
            .sort();
    };

    const packageWithoutDependencies = [
        'declarations/src/index.ts/index.d.ts',
        'index.d.ts',
        'package.json',
    ];

    beforeEach(() => {
        project = createPortableProject();
        project.write('src/styles.css', '');

        project.write(
            'src/index.ts',
            "import './styles.css'; export const factory = (width: number) => width;",
        );
    });

    // global-definitions.d.ts из шаблона есть и у хоста: вторая копия ломает его проверку типов.
    it('does not publish ambient declarations of styles', () => {
        project.write(
            'src/global-definitions.d.ts',
            "declare module '*.css'; declare module '*.png' { const url: string; export default url; }",
        );

        expect(publishedFiles()).toEqual(packageWithoutDependencies);
    }, 30000);

    it('allows styles typed by an environment package', () => {
        project.setCompilerOptions({ types: ['styles-environment'] });

        project.write(
            'node_modules/styles-environment/package.json',
            '{"name":"styles-environment","version":"1.0.0","types":"index.d.ts"}',
        );

        project.write('node_modules/styles-environment/index.d.ts', "declare module '*.css';");

        expect(publishedFiles()).toEqual(packageWithoutDependencies);
    }, 30000);

    it('does not require JavaScript polyfills from the host', () => {
        project.write('src/local-polyfill.js', '');

        project.write(
            'node_modules/polyfill/package.json',
            '{"name":"polyfill","version":"1.0.0","main":"index.js"}',
        );

        project.write('node_modules/polyfill/index.js', '');
        project.setCompilerOptions({ noUncheckedSideEffectImports: false });

        project.write(
            'src/index.ts',
            "import 'polyfill'; import './local-polyfill'; export const factory = (width: number) => width;",
        );

        expect(publishedFiles()).toEqual(packageWithoutDependencies);

        expect(
            JSON.parse(
                fs.readFileSync(
                    path.join(project.cwd, '.build/module-contracts/package.json'),
                    'utf8',
                ),
            ).peerDependencies,
        ).toEqual({});
    }, 30000);

    it('keeps imports that bring global types', async () => {
        project.write('src/params.ts', 'export {}; declare global { type WidgetWidth = number }');

        project.write(
            'src/index.ts',
            "import './params'; export const factory = (width: WidgetWidth) => width;",
        );

        await checkPackedConsumer(
            project,
            `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            widget.factory(1);
            // @ts-expect-error The global type is published with the contract.
            widget.factory('1');
        `,
        );
    }, 30000);
});
