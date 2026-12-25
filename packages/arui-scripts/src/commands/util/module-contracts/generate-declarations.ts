import { isBuiltin } from 'module';
import path from 'path';

import type * as TypeScript from 'typescript';

import {
    checkPackageImport,
    createContractDependencies,
    typeReferenceName,
} from './contract-dependencies';
import { createDeclarationPath, importPath, slash } from './declaration-paths';
import {
    createDeclarationReferences,
    isModuleSpecifier,
    referencePaths,
    rewriteReferencePaths,
} from './declaration-references';
import {
    createDeclarationProgram,
    type DeclarationProgramOptions,
    emitDeclarations,
} from './emit-declarations';
import { formatDiagnostics } from './format-diagnostics';
import {
    type DeclarationResolution,
    type ExternalDeclarationResolutions,
} from './validate-declarations';

export type ModuleDeclarations = {
    files: Map<string, string>;
    peerDependencies: Record<string, string>;
    external: ExternalDeclarationResolutions;
};

function rememberResolution(
    resolutions: DeclarationResolution,
    specifier: string,
    mode: TypeScript.ResolutionMode,
    source: string,
) {
    const modes = resolutions.get(specifier) ?? new Map<TypeScript.ResolutionMode, string>();

    modes.set(mode, source);
    resolutions.set(specifier, modes);
}

/** Выпускает замкнутое дерево declarations; не меняет output приложения. */
export function generateModuleDeclarations(
    settings: DeclarationProgramOptions,
): ModuleDeclarations {
    const { ts, cwd } = settings;

    const { program, entrySources, canonicalPath, resolveModule, host } =
        createDeclarationProgram(settings);

    const options = program.getCompilerOptions();

    const declarationPath = createDeclarationPath(ts, program, cwd);

    const entries = Object.fromEntries(
        Array.from(entrySources).map(([id, filename]) => [id, declarationPath(filename)]),
    );

    const { declarations, diagnostics } = emitDeclarations(ts, program, resolveModule);

    const { peerDependencies, addDependency } = createContractDependencies();
    const files = new Map<string, string>();
    const typeReferences = new Set<string>();
    const external: ExternalDeclarationResolutions = { imports: new Map(), references: new Map() };
    const globalResolutions: DeclarationResolution = new Map();
    // Очередь исходных файлов, достижимых из контракта: путь в пакете получают только они.
    const included = new Set<string>();
    const queue = [...entrySources.values()];
    const getDeclarationReferences = createDeclarationReferences(ts, program, declarations);

    const ambientModules = new Set(
        program
            .getTypeChecker()
            .getAmbientModules()
            .map(({ name }) => name),
    );

    // Имя встроенного модуля может занимать и модуль проекта, например `events` через `paths`.
    const isNodeModule = (specifier: string) =>
        isBuiltin(specifier) && ambientModules.has(JSON.stringify(specifier));

    const addTypeReference = (
        specifier: string,
        resolvedFile: string | undefined,
        mode?: TypeScript.ResolutionMode,
    ) => {
        const owner = addDependency(specifier, resolvedFile);
        const name = typeReferenceName(specifier);

        const attribute =
            mode === undefined
                ? ''
                : ` resolution-mode="${mode === ts.ModuleKind.CommonJS ? 'require' : 'import'}"`;

        if (specifier !== owner) {
            checkPackageImport(specifier, owner);
        }

        if (resolvedFile) {
            rememberResolution(globalResolutions, name, mode, resolvedFile);
        }

        typeReferences.add(`/// <reference types=${JSON.stringify(name)}${attribute} />\n`);
    };

    const addNodeTypes = () =>
        addTypeReference(
            '@types/node',
            ts.resolveTypeReferenceDirective('node', path.join(cwd, '__entry__.ts'), options, host)
                .resolvedTypeReferenceDirective?.resolvedFileName,
        );

    const includeDeclaration = (sourceFile: string) => {
        if (included.has(sourceFile)) {
            return;
        }

        included.add(sourceFile);

        const errors = diagnostics.filter(({ file }) => file?.fileName === sourceFile);

        if (errors.length) {
            throw new Error(formatDiagnostics(ts, cwd, errors));
        }

        const declaration = declarations.get(sourceFile);

        if (declaration === undefined) {
            throw new Error(`modules.types: отсутствует декларация ${sourceFile}`);
        }

        const filename = declarationPath(sourceFile);
        const original = program.getSourceFile(sourceFile);
        const { declarations: references, globalTypes } = getDeclarationReferences(sourceFile);

        globalTypes.forEach(({ specifier, filename: resolved, mode }) =>
            addTypeReference(specifier, resolved, mode),
        );

        const imports: DeclarationResolution = new Map();
        const typeResolutions: DeclarationResolution = new Map();

        queue.push(...references);

        const text = rewriteReferencePaths(ts, declaration, (reference) => {
            const target = canonicalPath(path.resolve(path.dirname(sourceFile), reference));

            queue.push(target);
            references.delete(target);

            return slash(path.relative(path.dirname(filename), declarationPath(target)));
        });

        const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);

        const resolveImport = (usage: TypeScript.StringLiteral) => {
            const specifier = usage.text;

            if (isNodeModule(specifier)) {
                addNodeTypes();

                return specifier;
            }

            const mode = original && ts.getModeForUsageLocation(original, usage, options);
            const resolved = resolveModule(specifier, sourceFile, mode);

            // Ambient-модуль: проверяется на готовом пакете.
            if (!resolved) {
                return specifier;
            }

            if (!resolved.isExternalLibraryImport) {
                const target = resolved.resolvedFileName;

                queue.push(target);
                references.delete(target);

                return importPath(filename, declarationPath(target));
            }

            if (
                specifier.startsWith('.') ||
                path.isAbsolute(specifier) ||
                specifier.startsWith('#')
            ) {
                throw new Error(
                    `modules.types: используйте публичный npm import вместо ${specifier}`,
                );
            }

            checkPackageImport(specifier, addDependency(specifier, resolved.resolvedFileName));
            rememberResolution(imports, specifier, mode, resolved.resolvedFileName);

            return specifier;
        };

        const transformed = ts.transform(source, [
            (context) => {
                const visit: TypeScript.Visitor = (node) => {
                    if (ts.isStringLiteral(node)) {
                        const { parent } = node;

                        if (
                            isModuleSpecifier(ts, node) ||
                            (ts.isModuleDeclaration(parent) && parent.name === node)
                        ) {
                            return ts.factory.createStringLiteral(resolveImport(node));
                        }
                    }

                    return ts.visitEachChild(node, visit, context);
                };

                return (node) => ts.visitNode(node, visit) as TypeScript.SourceFile;
            },
        ]);

        try {
            source.typeReferenceDirectives.forEach((reference) => {
                const mode = reference.resolutionMode ?? original?.impliedNodeFormat;

                const resolved = ts.resolveTypeReferenceDirective(
                    reference.fileName,
                    sourceFile,
                    options,
                    host,
                    undefined,
                    undefined,
                    mode,
                ).resolvedTypeReferenceDirective;

                if (resolved?.resolvedFileName) {
                    const { fileName } = reference;
                    const dependency = resolved.resolvedFileName;

                    checkPackageImport(fileName, addDependency(fileName, dependency));
                    rememberResolution(typeResolutions, fileName, mode, dependency);
                }
            });

            files.set(
                filename,
                `${referencePaths(filename, Array.from(references, declarationPath))}${ts
                    .createPrinter()
                    .printFile(transformed.transformed[0])}`,
            );

            if (imports.size) {
                external.imports.set(filename, imports);
            }

            if (typeResolutions.size) {
                external.references.set(filename, typeResolutions);
            }
        } finally {
            transformed.dispose();
        }
    };

    while (queue.length) {
        includeDeclaration(queue.shift() as string);
    }

    const references = [...typeReferences].sort().join('');

    // Set: несколько exposes могут указывать на один файл.
    new Set(Object.values(entries)).forEach((filename) => {
        files.set(filename, `${references}${files.get(filename)}`);

        if (globalResolutions.size) {
            external.references.set(
                filename,
                new Map([...globalResolutions, ...(external.references.get(filename) ?? [])]),
            );
        }
    });

    if (globalResolutions.size) {
        external.references.set('index.d.ts', globalResolutions);
    }

    const contracts = Object.entries(entries).map(([id, filename]) => {
        const specifier = JSON.stringify(importPath('index.d.ts', filename));
        const member = settings.compatEntries?.has(id) ? '.default' : '';

        return `    ${JSON.stringify(id)}: typeof import(${specifier})${member};`;
    });

    const index = `export type ModuleContracts = {\n${contracts.join('\n')}\n};\n`;

    files.set('index.d.ts', references + index);

    return { files, peerDependencies, external };
}
