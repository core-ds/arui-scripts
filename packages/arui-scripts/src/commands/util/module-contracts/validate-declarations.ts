import path from 'path';

import type * as TypeScript from 'typescript';

import { isInside, slash } from './declaration-paths';
import { formatDiagnostics } from './format-diagnostics';

export type DeclarationResolution = Map<string, Map<TypeScript.ResolutionMode, string>>;

export type ExternalDeclarationResolutions = {
    imports: Map<string, DeclarationResolution>;
    references: Map<string, DeclarationResolution>;
};

/**
 * Проверяет готовый пакет так, как его увидит хост: без настроек TypeScript проекта микрофронта,
 * с `moduleResolution: bundler` из базового tsconfig arui-scripts. NodeNext здесь не подходит:
 * он не находит подпути пакетов без `exports` (`@alfalab/core-components/button`).
 * Пакет может лежать вне проекта (`buildPath: '../dist'`), поэтому импорты из него, которые
 * не нашлись рядом с пакетом, ищутся от каталога проекта, где установлены peer-зависимости.
 */
export function validateDeclarations(
    ts: typeof TypeScript,
    cwd: string,
    directory: string,
    external: ExternalDeclarationResolutions,
) {
    const options: TypeScript.CompilerOptions = {
        noEmit: true,
        strict: true,
        skipLibCheck: false,
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        types: [],
        lib: ['lib.esnext.d.ts', 'lib.dom.d.ts'],
    };

    const host = ts.createCompilerHost(options);
    const projectFile = path.join(cwd, '__contracts__.ts');

    const fromPackage = (file: string) => isInside(directory, file);
    const realpath = (file: string) => ts.sys.realpath?.(file) ?? file;

    const checkResolution = (
        origins: Map<string, DeclarationResolution>,
        containingFile: string,
        specifier: string,
        mode: TypeScript.ResolutionMode,
        consumerFile: string | undefined,
    ) => {
        const file = slash(path.relative(directory, containingFile));
        const expected = origins.get(file)?.get(specifier);

        const producerFile =
            expected?.get(mode) ??
            expected?.get(undefined) ??
            (expected?.size === 1 ? expected.values().next().value : undefined);

        if (producerFile && (!consumerFile || realpath(producerFile) !== realpath(consumerFile))) {
            throw new Error(
                `modules.types: импорт ${specifier} из ${file} разрешается по-разному у микрофронта и хоста (${producerFile} и ${
                    consumerFile ?? 'не найден'
                }).`,
            );
        }
    };

    host.resolveModuleNameLiterals = (literals, containingFile, redirected, settings, source) =>
        literals.map((literal) => {
            const mode = ts.getModeForUsageLocation(source, literal, settings);

            const resolve = (from: string) =>
                ts.resolveModuleName(
                    literal.text,
                    from,
                    settings,
                    host,
                    undefined,
                    redirected,
                    mode,
                );

            const local = resolve(containingFile);

            const resolution =
                local.resolvedModule || !fromPackage(containingFile) ? local : resolve(projectFile);

            checkResolution(
                external.imports,
                containingFile,
                literal.text,
                mode,
                resolution.resolvedModule?.resolvedFileName,
            );

            return resolution;
        });

    host.resolveTypeReferenceDirectiveReferences = (
        references,
        containingFile,
        redirected,
        settings,
        source,
    ) =>
        references.map((reference) => {
            const name = typeof reference === 'string' ? reference : reference.fileName;

            const mode =
                (typeof reference === 'string' ? undefined : reference.resolutionMode) ??
                source?.impliedNodeFormat;

            const resolve = (from: string) =>
                ts.resolveTypeReferenceDirective(
                    name.toLowerCase(),
                    from,
                    settings,
                    host,
                    redirected,
                    undefined,
                    mode,
                );

            const local = resolve(containingFile);

            const resolution =
                local.resolvedTypeReferenceDirective || !fromPackage(containingFile)
                    ? local
                    : resolve(projectFile);

            checkResolution(
                external.references,
                containingFile,
                name,
                mode,
                resolution.resolvedTypeReferenceDirective?.resolvedFileName,
            );

            return resolution;
        });

    const program = ts.createProgram([path.join(directory, 'index.d.ts')], options, host);

    // Ошибки внутри деклараций самих npm-пакетов микрофронт исправить не может.
    const diagnostics = ts
        .getPreEmitDiagnostics(program)
        .filter(({ file }) => !file || fromPackage(file.fileName));

    if (diagnostics.length) {
        throw new Error(
            `modules.types: декларации не проходят проверку без настроек проекта микрофронта.\n${formatDiagnostics(
                ts,
                cwd,
                diagnostics,
            )}`,
        );
    }
}
