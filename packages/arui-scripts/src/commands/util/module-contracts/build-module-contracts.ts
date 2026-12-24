import fs from 'fs';
import path from 'path';

import { satisfies, valid } from 'semver';

import { type AppContextWithConfigs } from '../../../configs/app-configs/types';
import { validateModuleTypes } from '../../../configs/app-configs/validate-module-types';
import { getProjectTypeScript, requireProjectTypeScript } from '../../../configs/util/typescript';

import { isInside } from './declaration-paths';
import { generateModuleDeclarations } from './generate-declarations';
import { validateDeclarations } from './validate-declarations';

/** Каталог пакета контрактов внутри buildPath: отдельно от ассетов, очищается каждой сборкой. */
const MODULE_CONTRACTS_DIRECTORY = 'module-contracts';

/**
 * TypeScript с JS Compiler API: нативный TypeScript 7 его не даёт,
 * а версии ниже 5.3 генератор не поддерживает.
 */
const SUPPORTED_TYPESCRIPT = '>=5.3.0 <7.0.0-0';

function requireCompilerApi(cwd: string) {
    const { version } = getProjectTypeScript(cwd);

    if (!satisfies(version, SUPPORTED_TYPESCRIPT, { includePrerelease: true })) {
        throw new Error(
            `modules.types: генерации нужен TypeScript 5.3–6.x с JS Compiler API, в проекте ${version}.`,
        );
    }

    return requireProjectTypeScript(cwd);
}

function moduleContractsPath(config: AppContextWithConfigs) {
    return path.join(config.serverOutputPath, MODULE_CONTRACTS_DIRECTORY);
}

export function checkModuleContractsOutput(
    config: AppContextWithConfigs,
    outputs = [
        config.clientOutputPath,
        config.statsOutputPath,
        path.resolve(config.serverOutputPath, config.serverOutput),
    ],
) {
    if (!config.modules?.types) {
        return;
    }

    const directory = moduleContractsPath(config);

    const overlap = outputs.filter(Boolean).find((output) => isInside(directory, output));

    if (overlap) {
        throw new Error(
            `modules.types: каталог пакета контрактов ${directory} пересекается с выходом сборки ${overlap}.`,
        );
    }
}

/** Готовит npm-пакет контрактов; при ошибке генерации или проверки не оставляет файлов. */
export function buildModuleContracts(
    config: AppContextWithConfigs,
    entries: ReadonlyMap<string, string>,
) {
    const settings = validateModuleTypes(config);

    if (!settings) {
        return undefined;
    }

    const version = valid(settings.version ?? config.version);

    if (!version) {
        throw new Error(
            'modules.types: укажите SemVer-версию в modules.types.version или в package.json приложения.',
        );
    }

    const directory = moduleContractsPath(config);

    // Пакет прошлого запуска не должен пережить неудачную генерацию.
    fs.rmSync(directory, { recursive: true, force: true });

    const ts = requireCompilerApi(config.cwd);

    const { files, peerDependencies, external } = generateModuleDeclarations({
        ts,
        cwd: config.cwd,
        tsconfig: settings.tsconfig,
        entries,
    });

    files.set(
        'package.json',
        `${JSON.stringify(
            {
                name: settings.packageName,
                version,
                type: 'module',
                types: './index.d.ts',
                exports: { '.': { types: './index.d.ts' } },
                files: ['**/*.d.ts', '**/*.d.mts', '**/*.d.cts'],
                peerDependencies: Object.fromEntries(
                    Object.entries(peerDependencies).sort(([a], [b]) => a.localeCompare(b)),
                ),
            },
            null,
            2,
        )}\n`,
    );

    try {
        files.forEach((text, filename) => {
            const target = path.join(directory, filename);

            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, text);
        });

        validateDeclarations(ts, config.cwd, directory, external);
    } catch (error) {
        fs.rmSync(directory, { recursive: true, force: true });

        throw error;
    }

    console.log(`Module contracts: ${settings.packageName}@${version} → ${directory}`);

    return directory;
}
