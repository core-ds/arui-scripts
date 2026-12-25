import { checkPackedConsumer, createPortableProject } from '../__fixtures__/portable-contract';

it('packs declarations for JS helpers and preserves their public types in an isolated consumer', async () => {
    const project = createPortableProject({ allowJs: true, checkJs: true });

    project.write(
        'src/helper.js',
        '/** @param {number} delta */ export const makeResult = (delta) => ({ balance: 42 + delta });',
    );

    project.write(
        'src/index.ts',
        "import { makeResult } from './helper.js'; export { makeResult } from './helper.js'; export const factory = (params: { account: string }) => makeResult(params.account.length);",
    );

    await checkPackedConsumer(
        project,
        `
            import type { ModuleContracts } from '@fixture/contracts';
            declare const widget: ModuleContracts['Widget'];
            const balance: number = widget.factory({ account: '123' }).balance;
            const helperBalance: number = widget.makeResult(1).balance;
            // @ts-expect-error The JS helper must not lose its inferred result.
            const invalid: string = widget.makeResult(1).balance;
            // @ts-expect-error JSDoc parameter types must survive publishing.
            widget.makeResult('1');
        `,
    );
}, 30000);
