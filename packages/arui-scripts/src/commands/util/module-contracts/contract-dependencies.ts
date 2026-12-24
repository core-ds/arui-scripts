import fs from 'fs';
import path from 'path';

import { parse } from 'semver';

type PackageMetadata = {
    name: string;
    version: string;
};

export function packageForFile(filename: string): PackageMetadata | undefined {
    let directory = path.dirname(filename);

    while (directory !== path.dirname(directory)) {
        const metadata = path.join(directory, 'package.json');

        if (fs.existsSync(metadata)) {
            const { name, version } = JSON.parse(
                fs.readFileSync(metadata, 'utf8'),
            ) as Partial<PackageMetadata>;

            if (name && version) {
                return {
                    name,
                    version,
                };
            }
        }

        directory = path.dirname(directory);
    }

    return undefined;
}

// строит диапазон совместимости по версии пакета в проекте микрофронта
function compatibleRange({ name, version }: PackageMetadata) {
    const parsed = parse(version);

    if (!parsed) {
        throw new Error(`modules.types: некорректная версия ${name}@${version}.`);
    }

    return `^${parsed.version}`;
}

// Собирает peerDependencies пакета контрактов: npm пакеты, которые отдают декларации,
// используемые публичными типами. Хост устанавливает их сам, поэтому копии типов не дублируются.
export function createContractDependencies() {
    const dependencies = new Map<string, string>();
    const peerDependencies: Record<string, string> = Object.create(null);

    const addDependency = (specifier: string, resolvedFile: string | undefined) => {
        const owner = resolvedFile ? packageForFile(resolvedFile) : undefined;

        if (!owner) {
            throw new Error(
                `modules.types: не удалось определить npm-пакет с типами ${specifier}.`,
            );
        }

        const previous = dependencies.get(owner.name);

        if (previous && previous !== owner.version) {
            throw new Error(
                `modules.types: публичные типы используют разные версии ${owner.name}: ${previous} и ${owner.version}.`,
            );
        }

        dependencies.set(owner.name, owner.version);
        peerDependencies[owner.name] = compatibleRange(owner);

        return owner.name;
    };

    return {
        peerDependencies,
        addDependency,
    };
}

// имя для `/// <reference types>`: пакет `@types/foo` подключается как `foo`
export const typeReferenceName = (packageName: string) => packageName.replace(/^@types\//, '');

/** Для обычного импорта допустимы имя пакета или его декларации из DefinitelyTyped. */
export function checkPackageImport(specifier: string, owner: string) {
    const segments = specifier.split('/');
    const name = segments.slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
    const typesName = `@types/${name.replace(/^@/, '').replace('/', '__')}`;

    if (owner !== name && owner !== typesName) {
        throw new Error(
            `modules.types: публичный импорт ${specifier} использует алиас пакета ${owner}. Используйте имя npm-пакета, а для пакета воркспейса укажите version в его package.json.`,
        );
    }
}
