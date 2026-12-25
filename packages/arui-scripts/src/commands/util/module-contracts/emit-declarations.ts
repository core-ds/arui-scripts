import path from 'path';

import type * as TypeScript from 'typescript';

import { formatDiagnostics } from './format-diagnostics';

export type DeclarationProgramOptions = {
    ts: typeof TypeScript;
    cwd: string;
    tsconfig: string;
    /** Точки входа, найденные Rspack при сборке модулей. */
    entries: ReadonlyMap<string, string>;
    compatEntries?: ReadonlyMap<string, string>;
};

function checkCompatExport(
    ts: typeof TypeScript,
    program: TypeScript.Program,
    id: string,
    filename?: string,
) {
    const source = filename && program.getSourceFile(filename);

    if (!source) {
        throw new Error(`compatModules.types: не найдена точка входа для ${id}.`);
    }

    const checker = program.getTypeChecker();
    const symbol = checker.getSymbolAtLocation(source);
    // Учитываем только значения. В getExportsOfModule попадают и type-only реэкспорты.
    const value =
        symbol && checker.getTypeOfSymbolAtLocation(symbol, source).getProperty('default');

    if (!value) {
        throw new Error(
            `compatModules.types: ${id} должен экспортировать значение через export default.`,
        );
    }

    const type = checker.getTypeOfSymbolAtLocation(value, source);
    const variants = type.isUnion() ? type.types : [type];
    const { Any, Unknown, Never, Void, Undefined, Null } = ts.TypeFlags;
    const invalid = [Any, Unknown, Never, Void, Undefined, Null];

    // getCompatModule считает любое ложное значение отсутствующим модулем.
    const unavailable = variants.some((variant) => {
        if (
            invalid.includes(variant.flags) ||
            checker.isTypeAssignableTo(variant, checker.getFalseType())
        ) {
            return true;
        }

        if (!variant.isLiteral()) {
            return false;
        }

        const literal = variant.value;

        return typeof literal === 'object' ? literal.base10Value === '0' : !literal;
    });

    if (unavailable) {
        throw new Error(
            `compatModules.types: ${id} должен экспортировать типизированное значение, доступное загрузчику.`,
        );
    }
}

type ResolveModule = (
    specifier: string,
    containingFile: string,
    mode?: TypeScript.ResolutionMode,
) => TypeScript.ResolvedModuleFull | undefined;

export function createDeclarationProgram({
    ts,
    cwd,
    tsconfig,
    entries,
    compatEntries,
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

    if (configErrors.length) {
        throw new Error(format(configErrors));
    }

    if (parsed.projectReferences?.length) {
        throw new Error('modules.types: project references пока не поддерживаются.');
    }

    const options: TypeScript.CompilerOptions = {
        ...parsed.options,
        declaration: true,
        emitDeclarationOnly: true,
        noEmit: false,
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

    const resolveModule: ResolveModule = (specifier, containingFile, mode) =>
        ts.resolveModuleName(specifier, containingFile, options, host, undefined, undefined, mode)
            .resolvedModule;

    entries.forEach((source, id) => {
        if (!/\.(ts|tsx|mts|cts)$/.test(source) || /\.d\.(ts|mts|cts)$/.test(source)) {
            const field = compatEntries?.has(id) ? 'compatModules.types' : 'modules.types';

            throw new Error(`${field}: ${id}: не найдена TypeScript-точка входа ${source}`);
        }
    });

    // Глобальные типы и дополнения модулей действуют на проект, даже если их файл никто не импортирует.
    const program = ts.createProgram([...entries.values(), ...parsed.fileNames], options);

    // Без getPreEmitDiagnostics: он требует деклараций и от файлов, которых нет в контракте.
    const diagnostics = [
        ...program.getOptionsDiagnostics(),
        ...program.getSyntacticDiagnostics(),
        ...program.getGlobalDiagnostics(),
        ...program.getSemanticDiagnostics(),
    ];

    // Декларации хранятся под путями TypeScript, а Rspack на Windows отдаёт пути с `\\`.
    const canonicalPath = (filename: string) =>
        program.getSourceFile(filename)?.fileName ?? filename;

    if (diagnostics.some((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)) {
        throw new Error(format(diagnostics));
    }

    compatEntries?.forEach((_, id) => checkCompatExport(ts, program, id, entries.get(id)));

    return {
        program,
        entrySources: new Map(Array.from(entries, ([id, source]) => [id, canonicalPath(source)])),
        canonicalPath,
        resolveModule,
        host,
    };
}

/**
 * Убирает из деклараций `import './styles.css'` и импорты JS-полифилов: типов они не несут,
 * а у хоста требуют лишних пакетов и деклараций. Импорты файлов с типами (`declare global`,
 * дополнения модулей) остаются.
 */
function removeUntypedSideEffectImports(
    ts: typeof TypeScript,
    hasTypes: (specifier: string, sourceFile: string) => boolean,
): TypeScript.TransformerFactory<TypeScript.SourceFile | TypeScript.Bundle> {
    return ({ factory }) =>
        (node) => {
            if (!ts.isSourceFile(node)) {
                return node;
            }

            const statements = node.statements.filter(
                (statement) =>
                    !ts.isImportDeclaration(statement) ||
                    statement.importClause ||
                    !ts.isStringLiteral(statement.moduleSpecifier) ||
                    hasTypes(statement.moduleSpecifier.text, node.fileName),
            );

            if (statements.length === node.statements.length) {
                return node;
            }

            // Удалённый импорт мог быть единственным признаком модуля, без него `declare global`
            // недопустим. С `export =` признак уже есть, и `export {}` несовместим.
            if (!statements.some(ts.isExportAssignment)) {
                statements.push(
                    factory.createExportDeclaration(
                        undefined,
                        false,
                        factory.createNamedExports([]),
                    ),
                );
            }

            return factory.updateSourceFile(node, statements);
        };
}

/**
 * Выпускает декларации всех файлов проекта и возвращает их по исходному пути.
 * Пути в пакете назначает вызывающий код и только файлам, достижимым из контракта.
 */
export function emitDeclarations(
    ts: typeof TypeScript,
    program: TypeScript.Program,
    resolveModule: ResolveModule,
) {
    const declarations = new Map<string, string>();

    const hasTypes = (specifier: string, sourceFile: string) => {
        const resolved = resolveModule(
            specifier,
            sourceFile,
            program.getSourceFile(sourceFile)?.impliedNodeFormat,
        );

        return resolved !== undefined && !!program.getSourceFile(resolved.resolvedFileName);
    };

    const emitted = program.emit(
        undefined,
        (_file, text, _bom, _error, sources) => {
            const source = sources?.[0]?.fileName;

            if (source) {
                declarations.set(source, text);
            }
        },
        undefined,
        undefined,
        { afterDeclarations: [removeUntypedSideEffectImports(ts, hasTypes)] },
    );

    const checker = program.getTypeChecker();

    program.getSourceFiles().forEach((source) => {
        if (source.fileName.endsWith('.json') && !program.isSourceFileFromExternalLibrary(source)) {
            const statement = source.statements[0];

            if (!statement || !ts.isExpressionStatement(statement)) {
                throw new Error(`modules.types: не удалось получить тип JSON ${source.fileName}`);
            }

            const type = checker.typeToTypeNode(
                checker.getWidenedType(checker.getTypeAtLocation(statement.expression)),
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
    // Диагностики важны только для файлов контракта, поэтому их проверяет вызывающий код.
    return { declarations, diagnostics: emitted.diagnostics };
}
