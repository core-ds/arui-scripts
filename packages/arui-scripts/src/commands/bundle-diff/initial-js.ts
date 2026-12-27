import { type SDK } from '@rsdoctor/types';

import { type Bundle } from './snapshot';

export type EntrySize = { client: string; entry: string | null; size: number };

type Chunk = {
    data: SDK.ChunkData;
    files: Set<string>;
};

// У скопированного скрипта может не быть чанка. Проверяем связи в обе стороны,
// чтобы отличить его от потерянной ссылки на стартовый файл.
function indexChunks(graph: SDK.ChunkGraphData, scripts: Map<string, number>) {
    const chunks = new Map<string, Chunk>();

    for (const data of graph.chunks) {
        if (
            !data ||
            chunks.has(data.id) ||
            typeof data.initial !== 'boolean' ||
            (data.imported !== undefined && !Array.isArray(data.imported))
        ) {
            return undefined;
        }
        chunks.set(data.id, { data, files: new Set() });
    }

    const assets = graph.assets.filter((asset) => scripts.has(asset.path));

    for (const asset of assets) {
        if (!Array.isArray(asset.chunks)) {
            return undefined;
        }
        for (const id of asset.chunks) {
            const chunk = chunks.get(id);

            if (!chunk) {
                return undefined;
            }
            chunk.files.add(asset.path);
        }
    }

    return chunks;
}

function matchesScripts(
    files: Set<string>,
    paths: string[] | undefined,
    scripts: Map<string, number>,
) {
    if (paths === undefined) {
        return true;
    }
    if (!Array.isArray(paths)) {
        return false;
    }

    const listed = new Set(paths.filter((file) => scripts.has(file)));

    return files.size === listed.size && [...files].every((file) => listed.has(file));
}

function entrySize(
    entry: SDK.EntryPointData,
    chunks: Map<string, Chunk>,
    scripts: Map<string, number>,
) {
    if (!Array.isArray(entry.chunks) || !entry.chunks.length) {
        return undefined;
    }

    const files = new Set<string>();
    const pending = new Set<Chunk>();

    for (const id of entry.chunks) {
        const chunk = chunks.get(id);

        if (!chunk?.data.initial) {
            return undefined;
        }
        pending.add(chunk);
        chunk.files.forEach((file) => files.add(file));
    }
    // В entry.assets перечислены собственные файлы точки входа без dependOn.
    if (!matchesScripts(files, entry.assets, scripts)) {
        return undefined;
    }

    // Set обходит и добавленные элементы. Общие родители и циклы посещаются один раз.
    for (const chunk of pending) {
        for (const parent of chunk.data.imported ?? []) {
            const dependency = chunks.get(parent);

            if (!dependency) {
                return undefined;
            }
            if (dependency.data.initial && !pending.has(dependency)) {
                pending.add(dependency);
                dependency.files.forEach((file) => files.add(file));
            }
        }
    }

    return [...files].reduce((sum, file) => sum + scripts.get(file)!, 0);
}

export function getInitialJs(bundle: Bundle, scripts: Map<string, number>, total: number) {
    const {
        name: client,
        data: { chunkGraph },
    } = bundle;
    const chunks = indexChunks(chunkGraph, scripts);

    if (!chunks || (!chunks.size && scripts.size)) {
        return undefined;
    }

    for (const { data, files } of chunks.values()) {
        if (!matchesScripts(files, data.assets, scripts)) {
            return undefined;
        }
    }

    const { entrypoints } = chunkGraph;
    const entries: EntrySize[] = [];

    if (entrypoints != null && !Array.isArray(entrypoints)) {
        return undefined;
    }
    if (!entrypoints?.length) {
        entries.push({ client, entry: null, size: total });

        return { size: total, entries };
    }

    const names = new Set<string>();

    for (const entry of entrypoints) {
        if (!entry || typeof entry.name !== 'string' || !entry.name || names.has(entry.name)) {
            return undefined;
        }
        names.add(entry.name);
        const size = entrySize(entry, chunks, scripts);

        if (size !== undefined) {
            entries.push({ client, entry: entry.name, size });
        }
    }

    return { size: entries.length === entrypoints.length ? total : undefined, entries };
}
