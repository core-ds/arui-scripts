import path from 'path';

import type * as TypeScript from 'typescript';

export const slash = (value: string) => value.split(path.sep).join('/');

/** Лежит ли файл внутри каталога (сам каталог тоже считается). */
export function isInside(directory: string, file: string) {
    const relative = path.relative(directory, file);

    return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function declarationPath(source: string, cwd: string, suffix: string) {
    if (!isInside(cwd, source)) {
        throw new Error(
            `modules.types: публичные типы ссылаются на файл за пределами проекта: ${source}`,
        );
    }

    const relative = path.relative(cwd, source);
    let extension = suffix;

    if (/\.(mts|mjs)$/.test(relative)) {
        extension = '.d.mts';
    }

    if (/\.(cts|cjs|json)$/.test(relative)) {
        extension = '.d.cts';
    }

    // Имя каталога включает расширение исходника: widget.ts и widget.mts не пересекаются.
    return `declarations/${slash(relative)}/index${extension}`;
}

export function createDeclarationPath(
    ts: typeof TypeScript,
    program: TypeScript.Program,
    cwd: string,
) {
    const { module } = program.getCompilerOptions();

    const nodeFormat =
        module !== undefined &&
        [
            ts.ModuleKind.Node16,
            ts.ModuleKind.Node18,
            ts.ModuleKind.Node20,
            ts.ModuleKind.NodeNext,
        ].includes(module);

    return (filename: string) => {
        let format = nodeFormat ? program.getSourceFile(filename)?.impliedNodeFormat : undefined;

        if (module === ts.ModuleKind.CommonJS) {
            format = module;
        }

        let suffix = '.d.ts';

        if (format === ts.ModuleKind.CommonJS) {
            suffix = '.d.cts';
        }

        if (format === ts.ModuleKind.ESNext) {
            suffix = '.d.mts';
        }

        return declarationPath(filename, cwd, suffix);
    };
}

export function importPath(from: string, to: string) {
    const relative = slash(path.relative(path.dirname(from), to))
        .replace(/\.d\.mts$/, '.mjs')
        .replace(/\.d\.cts$/, '.cjs')
        .replace(/\.d\.ts$/, '.js');

    return relative.startsWith('.') ? relative : `./${relative}`;
}
