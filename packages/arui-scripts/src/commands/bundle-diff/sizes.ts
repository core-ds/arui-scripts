import { Graph } from '@rsdoctor/utils/common';

import { type EntrySize, getInitialJs } from './initial-js';
import { type Bundle } from './snapshot';

export type Sizes = {
    total: number;
    js: number;
    css: number;
    html: number;
    other: number;
    initialJs?: number;
    initialJsByEntry?: EntrySize[];
};

// Предсжатые копии дублируют те же JS и CSS, поэтому не входят в размеры.
const PRECOMPRESSED_ASSET = /\.(gz|br)$/;

export function getSizes(bundles: Bundle[]): Sizes {
    const sizes: Sizes = { total: 0, js: 0, css: 0, html: 0, other: 0 };
    const entries: EntrySize[] = [];
    let initialJs: number | undefined = 0;

    for (const bundle of bundles) {
        const { assets, chunks } = bundle.data.chunkGraph;
        const summary = Graph.getAssetsSummary(
            assets.filter((asset) => !PRECOMPRESSED_ASSET.test(asset.path)),
            chunks,
            { withFileContent: false },
        );

        sizes.total += summary.all.total.size;
        sizes.js += summary.js.total.size;
        sizes.css += summary.css.total.size;
        sizes.html += summary.html.total.size;

        const scripts = new Map(summary.js.total.files.map(({ path, size }) => [path, size]));
        const initial = getInitialJs(bundle, scripts, summary.js.initial.size);

        if (initial) {
            entries.push(...initial.entries);
        }
        // Неполную сумму нельзя сравнивать с полным размером другой сборки.
        initialJs =
            initial?.size !== undefined && initialJs !== undefined
                ? initialJs + initial.size
                : undefined;
    }

    sizes.other = sizes.total - sizes.js - sizes.css - sizes.html;
    if (initialJs !== undefined) {
        sizes.initialJs = initialJs;
    }
    if (entries.length) {
        sizes.initialJsByEntry = entries;
    }

    return sizes;
}
