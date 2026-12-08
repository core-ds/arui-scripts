import { spawnSync } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import { type Configuration, rspack, type RuleSetRule } from '@rspack/core';

import { HEADER } from '../constants';
import { enableTypedCssModules, generateCssTypes, scanCssFiles } from '..';

let root: string;
const stylesheet = () => path.join(root, 'styles.module.css');
const typesFile = () => `${stylesheet()}.d.ts`;

function configuration(namedExport = false): Configuration {
    return {
        mode: 'development',
        context: root,
        entry: stylesheet(),
        output: { path: path.join(root, 'output') },
        module: {
            rules: [
                {
                    test: /\.module\.css$/,
                    use: [
                        {
                            loader: require.resolve('css-loader'),
                            options: {
                                modules: {
                                    namedExport,
                                    exportLocalsConvention: namedExport ? 'camelCaseOnly' : 'asIs',
                                },
                            },
                        },
                        {
                            loader: require.resolve('postcss-loader'),
                            options: {
                                postcssOptions: {
                                    plugins: [
                                        require.resolve('postcss-nested'),
                                        require.resolve('postcss-mixins'),
                                    ],
                                },
                            },
                        },
                    ],
                },
            ],
        },
    };
}
beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'arui-css-test-'));
});
afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
});

it('uses PostCSS output, composed classes and ICSS exports; keeps global classes out', async () => {
    await fs.writeFile(path.join(root, 'base.module.css'), '.base { color: red }');
    await fs.writeFile(
        stylesheet(),
        '@define-mixin sample { & .nested { color: blue } }\n.foo-bar { composes: base from "./base.module.css"; @mixin sample; }\n:global(.external) { color: red }\n:export { token: red }',
    );
    await generateCssTypes(configuration(), root);
    const result = await fs.readFile(typesFile(), 'utf8');

    expect(result).toContain('readonly "foo-bar": string');
    expect(result).toContain('readonly "nested": string');
    expect(result).toContain('readonly "token": string');
    expect(result).not.toContain('"external"');
    const before = (await fs.stat(typesFile())).mtimeMs;

    await generateCssTypes(configuration(), root);
    expect((await fs.stat(typesFile())).mtimeMs).toBe(before);
}, 30_000);

it('generates before standalone TypeScript checking and catches typos despite wildcard declarations', async () => {
    await fs.writeFile(stylesheet(), '.button { color: red }');
    await fs.writeFile(
        path.join(root, 'app.ts'),
        'import styles from "./styles.module.css"; console.log(styles.buton);',
    );
    await fs.writeFile(
        path.join(root, 'global.d.ts'),
        'declare module "*.module.css" { const styles: Record<string,string>; export default styles; }',
    );
    await generateCssTypes(configuration(), root);
    const check = () =>
        spawnSync(
            process.execPath,
            [
                require.resolve('typescript/bin/tsc'),
                '--noEmit',
                '--skipLibCheck',
                '--module',
                'Node16',
                '--moduleResolution',
                'Node16',
                path.join(root, 'app.ts'),
                path.join(root, 'global.d.ts'),
            ],
            { encoding: 'utf8', cwd: root },
        );

    expect(check().stdout).toContain("Property 'buton' does not exist");
    await fs.writeFile(
        path.join(root, 'app.ts'),
        'import styles from "./styles.module.css"; console.log(styles.button);',
    );
    const valid = check();

    expect(valid.stdout + valid.stderr).toBe('');
    expect(valid.status).toBe(0);
}, 30_000);

it('supports named exports and their actual css-loader naming convention', async () => {
    await fs.writeFile(stylesheet(), '.foo-bar { color: red }');
    await generateCssTypes(configuration(true), root);
    expect(await fs.readFile(typesFile(), 'utf8')).toBe(`${HEADER}export const fooBar: string;\n`);
}, 30_000);

it('uses the first matching CSS Modules rule in oneOf and falls back for other files', async () => {
    const components = path.join(root, 'components');
    const button = path.join(components, 'button.module.css');

    await fs.mkdir(components);
    await fs.writeFile(button, '.foo-bar { color: red }');
    await fs.writeFile(stylesheet(), '.foo-bar { color: red }');

    const config = configuration();
    const fallback = config.module!.rules![0] as RuleSetRule;
    const named = configuration(true).module!.rules![0] as RuleSetRule;

    config.module!.rules = [{ oneOf: [{ ...named, include: /[\\/]components[\\/]/ }, fallback] }];

    await generateCssTypes(config, root);

    expect(await fs.readFile(`${button}.d.ts`, 'utf8')).toBe(
        `${HEADER}export const fooBar: string;\n`,
    );
    expect(await fs.readFile(typesFile(), 'utf8')).toContain('readonly "foo-bar": string');
}, 30_000);

it('cleans orphaned generated declarations and preserves handwritten declarations', async () => {
    await fs.writeFile(typesFile(), `${HEADER}export {};\n`);
    const handwritten = path.join(root, 'manual.module.css.d.ts');

    await fs.writeFile(handwritten, 'export {};\n');
    await scanCssFiles(root);
    await expect(fs.access(typesFile())).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(handwritten, 'utf8')).toBe('export {};\n');
    await fs.writeFile(stylesheet(), '.button {}');
    await fs.writeFile(typesFile(), 'export {};\n');
    await expect(generateCssTypes(configuration(), root)).rejects.toThrow('Refusing to overwrite');
}, 30_000);

it('updates declarations after a real watch rebuild', async () => {
    await fs.writeFile(stylesheet(), '.button { color: red }');
    await generateCssTypes(configuration(), root);
    const config = configuration();

    enableTypedCssModules(config, root);
    const compiler = rspack(config);
    let watcher: ReturnType<typeof compiler.watch> | undefined;
    let requested = false;
    let completed = false;

    try {
        await new Promise<void>((resolve, reject) => {
            watcher = compiler.watch({}, (error, stats) => {
                if (completed) return;
                (async () => {
                    if (error || stats?.hasErrors()) throw error || new Error(stats?.toString());
                    const content = await fs.readFile(typesFile(), 'utf8');

                    if (content.includes('"next"')) {
                        completed = true;
                        resolve();
                    } else if (!requested) {
                        requested = true;
                        await fs.writeFile(stylesheet(), '.next { color: blue }');
                        watcher!.invalidate();
                    }
                })().catch(reject);
            });
        });
        expect(await fs.readFile(typesFile(), 'utf8')).not.toContain('"button"');
    } finally {
        if (watcher)
            await new Promise<void>((resolve) => {
                watcher!.close(resolve);
            });
        await new Promise<void>((resolve, reject) => {
            compiler.close((error) => {
                if (error) reject(error);
                else resolve();
            });
        });
    }
}, 30_000);

it('rejects conflicting export conventions across client configurations', async () => {
    await fs.writeFile(stylesheet(), '.foo-bar { color: red }');
    await expect(generateCssTypes([configuration(), configuration(true)], root)).rejects.toThrow(
        'Conflicting CSS Module exports',
    );
}, 30_000);

it('supports CommonJS and empty named-export modules', async () => {
    await fs.writeFile(stylesheet(), '.button { color: red }');
    const config = configuration();
    const rule = config.module!.rules![0] as RuleSetRule;
    const use = rule.use as Array<{ options: Record<string, unknown> }>;

    use[0].options.esModule = false;
    await generateCssTypes(config, root);
    expect(await fs.readFile(typesFile(), 'utf8')).toContain('export = styles;');
    await fs.writeFile(stylesheet(), ':global(.external) { color: red }');
    await generateCssTypes(configuration(true), root);
    expect(await fs.readFile(typesFile(), 'utf8')).toBe(`${HEADER}export {};\n`);
}, 30_000);
