import fs from 'fs';
import path from 'path';

import type * as TypeScript from 'typescript';

export function getProjectTypeScript(cwd: string) {
    const packagePath = require.resolve('typescript/package.json', { paths: [cwd] });
    const metadata = JSON.parse(fs.readFileSync(packagePath, 'utf8')) as {
        version: string;
        bin: { tsc: string };
    };

    return { packagePath, ...metadata };
}

export function getProjectTscPath(cwd: string) {
    const { packagePath, bin } = getProjectTypeScript(cwd);

    return path.resolve(path.dirname(packagePath), bin.tsc);
}

/**
 * Compiler API из TypeScript проекта (peer-зависимость arui-scripts). Грузится лениво,
 * чтобы сборки без генерации контрактов не тянули пакет typescript.
 */
export function requireProjectTypeScript(cwd: string): typeof TypeScript {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    return require(path.dirname(getProjectTypeScript(cwd).packagePath));
}
