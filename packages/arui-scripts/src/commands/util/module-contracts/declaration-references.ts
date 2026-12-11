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
    /** Исходные пути ambient-деклараций проекта, на символы которых ссылается файл. */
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
            if (node.flags & ts.NodeFlags.GlobalAugmentation) return true;
            if (ts.isStringLiteral(node.name)) return false;
        }
    }

    return !ts.isExternalModule(declaration.getSourceFile());
}

function isImportSpecifier(ts: typeof TypeScript, node: TypeScript.StringLiteralLike) {
    const { parent } = node;

    if (ts.isCallExpression(parent) && parent.arguments[0] === node) {
        const { expression } = parent;

        return (
            expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(expression) && expression.text === 'require')
        );
    }

    return (
        ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
            parent.moduleSpecifier === node) ||
        ts.isExternalModuleReference(parent) ||
        (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent))
    );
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
            const visit = (node: TypeScript.Node) => {
                if (ts.isStringLiteralLike(node) && isImportSpecifier(ts, node)) {
                    const mode = ts.getModeForUsageLocation(file, node, options);
                    const resolved = ts.resolveModuleName(
                        node.text,
                        file.fileName,
                        options,
                        host,
                        resolutionCache,
                        undefined,
                        mode,
                    ).resolvedModule;

                    if (resolved?.isExternalLibraryImport) {
                        const filename = resolved.resolvedFileName;
                        const owner = packageForFile(filename);

                        if (owner) {
                            const imports = packages.get(owner.name) ?? [];

                            imports.push({ specifier: node.text, mode, filename });
                            packages.set(owner.name, imports);
                        }
                    }
                }
                ts.forEachChild(node, visit);
            };

            visit(file);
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

        if (!owner || !isGlobalDeclaration(ts, declaration)) return undefined;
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

    return (sourceFile: string): DeclarationReferences => {
        const boundSource = program.getSourceFile(sourceFile);
        const references: DeclarationReferences = {
            declarations: new Set(),
            globalTypes: new Set(),
        };
        const visit = (node: TypeScript.Node) => {
            if (ts.isIdentifier(node) || ts.isStringLiteral(node)) {
                checker.getSymbolAtLocation(node)?.declarations?.forEach((declaration) => {
                    const owner = declaration.getSourceFile();

                    if (
                        owner.isDeclarationFile &&
                        owner !== boundSource &&
                        declarations.has(owner.fileName)
                    ) {
                        references.declarations.add(owner.fileName);
                    } else {
                        const imported = findImportedGlobal(declaration);

                        if (imported) references.globalTypes.add(imported);
                    }
                });
            }
            ts.forEachChild(node, visit);
        };

        if (boundSource) visit(boundSource);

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
