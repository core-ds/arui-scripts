import path from 'path';

import type * as TypeScript from 'typescript';

import { packageForFile } from './contract-dependencies';
import { slash } from './declaration-paths';

type ImportedPackage = {
    specifier: string;
    mode: TypeScript.ResolutionMode;
    filename: string;
};

export type DeclarationReferences = {
    /** Исходные пути файлов проекта, чьи глобальные типы или дополнения модулей использует файл. */
    declarations: Set<string>;
    /** Файлы импортируемых пакетов, чьи глобальные типы использует файл. */
    globalTypes: Set<ImportedPackage>;
};

/** Объявление в глобальной области: в скрипте или в `declare global`, но не в `declare module "x"`. */
function isGlobalDeclaration(ts: typeof TypeScript, declaration: TypeScript.Declaration) {
    for (let node = declaration.parent; node; node = node.parent) {
        if (ts.isModuleDeclaration(node)) {
            // NodeFlags — битовая маска, публичного хелпера для `declare global` в API нет
            // eslint-disable-next-line no-bitwise
            if (node.flags & ts.NodeFlags.GlobalAugmentation) {
                return true;
            }

            if (ts.isStringLiteral(node.name)) {
                return false;
            }
        }
    }

    return !ts.isExternalModule(declaration.getSourceFile());
}

/** Объявление внутри `declare module "x"`: его типы видны без импорта файла. */
const isModuleAugmentation = (ts: typeof TypeScript, declaration: TypeScript.Declaration) =>
    ts.findAncestor(
        declaration,
        (node) => ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name),
    ) !== undefined;

const getBaseTypes = (declaration: TypeScript.InterfaceDeclaration) =>
    (declaration.heritageClauses ?? []).flatMap(({ types }) =>
        types.map(({ expression }) => expression),
    );

/** Путь в `import`, `export … from`, `import x = require()` или `import('x').Type`. */
export function isModuleSpecifier(ts: typeof TypeScript, node: TypeScript.StringLiteralLike) {
    const { parent } = node;

    return (
        ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
            parent.moduleSpecifier === node) ||
        ts.isExternalModuleReference(parent) ||
        // У `import('x').Type<'y'>` путь только `x`, а `y` — обычный литерал в аргументе типа.
        (ts.isLiteralTypeNode(parent) &&
            ts.isImportTypeNode(parent.parent) &&
            parent.parent.argument === parent)
    );
}

/** То же и вызовы `import()` и `require()`, которые встречаются только в исходниках. */
function isImportSpecifier(ts: typeof TypeScript, node: TypeScript.StringLiteralLike) {
    const { parent } = node;

    if (ts.isCallExpression(parent) && parent.arguments[0] === node) {
        const { expression } = parent;

        return (
            expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(expression) && expression.text === 'require')
        );
    }

    return isModuleSpecifier(ts, node);
}

/**
 * Пакеты, которые импортирует код проекта. Их глобальные типы (как JSX в `@types/react`)
 * приходят к хосту вместе с импортом. Пакеты только из `types` — окружение поставщика:
 * их глобалы не публикуются, и декларации с ними не проходят проверку.
 */
function getImportedPackages(
    ts: typeof TypeScript,
    program: TypeScript.Program,
    host: TypeScript.ModuleResolutionHost,
) {
    const options = program.getCompilerOptions();
    const packages = new Map<string, ImportedPackage[]>();

    const automaticJsx =
        options.jsx === ts.JsxEmit.ReactJSX || options.jsx === ts.JsxEmit.ReactJSXDev;

    const resolutionCache = ts.createModuleResolutionCache(
        program.getCurrentDirectory(),
        (filename) => filename,
        options,
    );

    program
        .getSourceFiles()
        .filter(
            (file) =>
                !program.isSourceFileFromExternalLibrary(file) &&
                !program.isSourceFileDefaultLibrary(file),
        )
        .forEach((file) => {
            const addImport = (specifier: string, mode: TypeScript.ResolutionMode) => {
                const resolved = ts.resolveModuleName(
                    specifier,
                    file.fileName,
                    options,
                    host,
                    resolutionCache,
                    undefined,
                    mode,
                ).resolvedModule;

                if (!resolved?.isExternalLibraryImport) {
                    return;
                }

                const filename = resolved.resolvedFileName;
                const owner = packageForFile(filename);

                if (!owner) {
                    return;
                }

                const imports = packages.get(owner.name) ?? [];

                imports.push({ specifier, mode, filename });
                packages.set(owner.name, imports);
            };

            const visit = (node: TypeScript.Node) => {
                if (ts.isStringLiteralLike(node) && isImportSpecifier(ts, node)) {
                    addImport(node.text, ts.getModeForUsageLocation(file, node, options));
                }

                ts.forEachChild(node, visit);
            };

            visit(file);

            // Импорт автоматического JSX runtime добавляет сам TypeScript, в исходнике его нет.
            if (automaticJsx && /\.[jt]sx$/.test(file.fileName)) {
                addImport(
                    `${options.jsxImportSource ?? 'react'}/jsx-runtime`,
                    file.impliedNodeFormat,
                );
            }
        });

    return packages;
}

export function createDeclarationReferences(
    ts: typeof TypeScript,
    producer: TypeScript.Program,
    declarations: ReadonlyMap<string, string>,
) {
    const producerFiles = producer
        .getSourceFiles()
        .filter((file) => !producer.isSourceFileDefaultLibrary(file));

    const externalFiles = new Set(
        producerFiles
            .filter((file) => producer.isSourceFileFromExternalLibrary(file))
            .map((file) => file.fileName),
    );

    const options = producer.getCompilerOptions();
    const host = ts.createCompilerHost(options, true);
    const { getSourceFile } = host;
    const importedPackages = getImportedPackages(ts, producer, host);

    const findImportedGlobal = (declaration: TypeScript.Declaration) => {
        const { fileName } = declaration.getSourceFile();
        const owner = externalFiles.has(fileName) ? packageForFile(fileName) : undefined;

        if (!owner || !isGlobalDeclaration(ts, declaration)) {
            return undefined;
        }

        const imports = importedPackages.get(owner.name);

        return imports?.find(({ filename }) => filename === fileName) ?? imports?.[0];
    };

    // Связываем выпущенные сигнатуры по исходным путям в том же наборе файлов, что у проекта:
    // так находятся и ambient-символы проекта, и глобалы пакетов, импорт которых пропал из деклараций.
    // Остальные файлы (lib, @types, пакеты) берём из программы проекта, чтобы не разбирать их заново.
    host.getSourceFile = (filename, languageVersion, onError, shouldCreateNewSourceFile) => {
        const original = producer.getSourceFile(filename);
        const emitted = original?.isDeclarationFile ? undefined : declarations.get(filename);

        if (emitted !== undefined) {
            return ts.createSourceFile(filename, emitted, languageVersion, true, ts.ScriptKind.TS);
        }

        return (
            original ?? getSourceFile(filename, languageVersion, onError, shouldCreateNewSourceFile)
        );
    };

    const program = ts.createProgram(
        producerFiles.map((file) => file.fileName),
        options,
        host,
    );

    const checker = program.getTypeChecker();

    // Дополнения типа хранит сам тип, а не имя, под которым его импортировали.
    const getSymbol = (node: TypeScript.Node) => {
        const symbol = checker.getSymbolAtLocation(node);

        // SymbolFlags — битовая маска, публичного хелпера для алиаса в API нет
        // eslint-disable-next-line no-bitwise
        return symbol && symbol.flags & ts.SymbolFlags.Alias
            ? checker.getAliasedSymbol(symbol)
            : symbol;
    };

    const isLibSymbol = (symbol: TypeScript.Symbol | undefined) =>
        !!symbol?.declarations?.some((declaration) =>
            program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
        );

    /** `interface HTMLElement extends Element {}` из `@types/react` ничего не добавляет к DOM. */
    const repeatsLibType = (declaration: TypeScript.Declaration) =>
        ts.isInterfaceDeclaration(declaration) &&
        !declaration.members.length &&
        [declaration.name, ...getBaseTypes(declaration)].every((node) =>
            isLibSymbol(getSymbol(node)),
        );

    return (sourceFile: string): DeclarationReferences => {
        const boundSource = program.getSourceFile(sourceFile);

        const references: DeclarationReferences = {
            declarations: new Set(),
            globalTypes: new Set(),
        };

        const visit = (node: TypeScript.Node) => {
            if (ts.isIdentifier(node) || ts.isStringLiteral(node)) {
                getSymbol(node)?.declarations?.forEach((declaration) => {
                    const owner = declaration.getSourceFile();

                    if (
                        (isGlobalDeclaration(ts, declaration) ||
                            isModuleAugmentation(ts, declaration)) &&
                        owner !== boundSource &&
                        declarations.has(owner.fileName)
                    ) {
                        references.declarations.add(owner.fileName);
                    } else if (!repeatsLibType(declaration)) {
                        const imported = findImportedGlobal(declaration);

                        if (imported) {
                            references.globalTypes.add(imported);
                        }
                    }
                });
            }

            ts.forEachChild(node, visit);
        };

        if (boundSource) {
            visit(boundSource);
        }

        return references;
    };
}

/** Заменяет пути `/// <reference path>` по позициям из парсера, не трогая остальной текст. */
export function rewriteReferencePaths(
    ts: typeof TypeScript,
    text: string,
    rewrite: (fileName: string) => string,
) {
    const { referencedFiles } = ts.createSourceFile(
        'references.d.ts',
        text,
        ts.ScriptTarget.Latest,
    );

    return [...referencedFiles]
        .sort((a, b) => b.pos - a.pos)
        .reduce(
            (result, { pos, end, fileName }) =>
                `${result.slice(0, pos)}${rewrite(fileName)}${result.slice(end)}`,
            text,
        );
}

export function referencePaths(from: string, targets: Iterable<string>) {
    return Array.from(
        targets,
        (target) =>
            `/// <reference path=${JSON.stringify(
                slash(path.relative(path.dirname(from), target)),
            )} />\n`,
    ).join('');
}
