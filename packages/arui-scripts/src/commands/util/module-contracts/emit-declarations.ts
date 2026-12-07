import path from 'path';

import type * as TypeScript from 'typescript';

import { formatDiagnostics } from './format-diagnostics';

export type DeclarationProgramOptions = {
    ts: typeof TypeScript;
    cwd: string;
    tsconfig: string;
    exposes: Record<string, string>;
    entries?: ReadonlyMap<string, string>;
};

export function createDeclarationProgram({
    ts,
    cwd,
    tsconfig,
    exposes,
    entries: compiledEntries,
}: DeclarationProgramOptions) {
    const configFile = ts.readConfigFile(tsconfig, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(
        configFile.config || {},
        ts.sys,
        path.dirname(tsconfig),
        undefined,
        tsconfig,
    );
    const format = (diagnostics: readonly TypeScript.Diagnostic[]) =>
        formatDiagnostics(ts, cwd, diagnostics);
    const configErrors = [...(configFile.error ? [configFile.error] : []), ...parsed.errors];

    if (configErrors.length) throw new Error(format(configErrors));
    if (parsed.projectReferences?.length) {
        throw new Error('modules.types: project references пока не поддерживаются.');
    }

    const options: TypeScript.CompilerOptions = {
        ...parsed.options,
        declaration: true,
        emitDeclarationOnly: true,
        noEmit: false,
        noEmitOnError: true,
        noCheck: false,
        // Типы окружения поставщика могут конфликтовать с версиями DOM/Node в проекте.
        // Выпущенное дерево деклараций отдельно проверяется с выключенным skipLibCheck.
        skipLibCheck: true,
        declarationMap: false,
        incremental: false,
        composite: false,
        outFile: undefined,
        declarationDir: undefined,
        tsBuildInfoFile: undefined,
        // Файлы вне проекта (соседние пакеты монорепы через `paths`) допустимы, пока их нет
        // в публичных типах: это проверяет declarationPath при сборке пакета. Вывод виртуальный
        // (перехватывается в emitDeclarations), поэтому rootDir — корень файловой системы.
        rootDir: path.parse(cwd).root,
        outDir: path.join(cwd, '.arui-contract-declarations'),
    };
    const host = ts.createCompilerHost(options);
    const resolveModule = (
        specifier: string,
        containingFile: string,
        mode?: TypeScript.ResolutionMode,
    ) =>
        ts.resolveModuleName(specifier, containingFile, options, host, undefined, undefined, mode)
            .resolvedModule;
    const entrySources = new Map(
        Object.entries(exposes).map(([id, entry]) => {
            const source = compiledEntries
                ? compiledEntries.get(id)
                : resolveModule(entry, path.join(cwd, '__entry__.ts'))?.resolvedFileName;

            if (
                !source ||
                !/\.(ts|tsx|mts|cts)$/.test(source) ||
                /\.d\.(ts|mts|cts)$/.test(source)
            ) {
                throw new Error(
                    `modules.types: ${id}: не найдена TypeScript-точка входа ${source ?? entry}`,
                );
            }

            return [id, source] as const;
        }),
    );
    const roots = [...entrySources.values()];
    const ambientRoots = parsed.fileNames.filter((file) => /\.d\.(ts|mts|cts)$/.test(file));
    const program = ts.createProgram([...roots, ...ambientRoots], options);
    const diagnostics = ts.getPreEmitDiagnostics(program);

    if (diagnostics.some((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)) {
        throw new Error(format(diagnostics));
    }

    return { program, entrySources, resolveModule, host };
}

/**
 * Выпускает декларации всех файлов проекта и возвращает их по исходному пути.
 * Пути в пакете назначает вызывающий код и только файлам, достижимым из контракта.
 */
export function emitDeclarations(ts: typeof TypeScript, program: TypeScript.Program) {
    const declarations = new Map<string, string>();
    const emitted = program.emit(undefined, (_file, text, _bom, _error, sources) => {
        const source = sources?.[0]?.fileName;

        if (source) declarations.set(source, text);
    });
    const checker = program.getTypeChecker();

    program.getSourceFiles().forEach((source) => {
        if (source.fileName.endsWith('.json') && !program.isSourceFileFromExternalLibrary(source)) {
            const statement = source.statements[0];

            if (!statement || !ts.isExpressionStatement(statement)) {
                throw new Error(`modules.types: не удалось получить тип JSON ${source.fileName}`);
            }
            const type = checker.typeToTypeNode(
                checker.getTypeAtLocation(statement.expression),
                undefined,
                ts.NodeBuilderFlags.NoTruncation,
            );

            if (!type) {
                throw new Error(`modules.types: отсутствует тип JSON ${source.fileName}`);
            }

            const text = ts.createPrinter().printNode(ts.EmitHint.Unspecified, type, source);

            declarations.set(source.fileName, `declare const value: ${text};\nexport = value;\n`);
        } else if (
            source.isDeclarationFile &&
            !program.isSourceFileDefaultLibrary(source) &&
            !program.isSourceFileFromExternalLibrary(source)
        ) {
            declarations.set(source.fileName, source.text);
        }
    });

    // Из-за JSON emitSkipped бывает true, даже если все нужные декларации выпущены.
    // Вызывающий код проверяет диагностики и требует декларацию для каждого достижимого файла.
    return { declarations, diagnostics: emitted.diagnostics };
}
