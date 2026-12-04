import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

import { compareVersions } from './compare-versions.mjs';

const ROOT = new URL('../', import.meta.url);

const DOWNLOAD_PAGE = 'https://nginx.org/en/download.html';

const DOWNLOAD_TIMEOUT_MS = 30_000;

// <h4>Mainline version</h4><table>...</table><h4>Stable version</h4>
const MAINLINE_DOWNLOAD_SECTION_PATTERN =
    /<h4\b[^>]*>\s*Mainline version\s*<\/h4>([\s\S]*?)<h4\b[^>]*>\s*Stable version\s*<\/h4>/i;

// href="/download/nginx-1.31.10.tar.gz
const SOURCE_ARCHIVE_LINK_PATTERN =
    /\bhref\s*=\s*['"](?:https:\/\/nginx\.org)?\/download\/nginx-(\d+\.\d+\.\d+)\.tar\.gz['"]/g;

// 1.31.10
const RELEASE_VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

// ENV NGINX_VERSION 1.31.10
const DOCKERFILE_VERSION_PATTERN =
    /^([ \t]*ENV[ \t]+NGINX_VERSION(?:[ \t]+|=))(\d+\.\d+\.\d+)([ \t]*\r?)$/gm;

// nginx-1.31.10-slim
const WORKFLOW_IMAGE_TAG_PATTERN = /(\btag:\s*['"]nginx-)(\d+\.\d+\.\d+)(-slim['"])/g;

// nginx-1.31.10-slim
const README_IMAGE_TAG_PATTERN = /(^- nginx-)(\d+\.\d+\.\d+)(-slim[ \t]*\r?)$/gm;

const VERSION_FILES = [
    ['packages/alpine-node-nginx/Dockerfile', DOCKERFILE_VERSION_PATTERN],
    ['packages/alpine-node-nginx/Dockerfile-slim', DOCKERFILE_VERSION_PATTERN],
    ['packages/alpine-node-nginx/Dockerfile-nginx-slim', DOCKERFILE_VERSION_PATTERN],
    ['.github/workflows/alpine-nginx-slim.yml', WORKFLOW_IMAGE_TAG_PATTERN],
    ['packages/alpine-node-nginx/README.md', README_IMAGE_TAG_PATTERN],
];

export function readMainlineVersion(html) {
    const section = html.match(MAINLINE_DOWNLOAD_SECTION_PATTERN)?.[1];

    const archives = [...(section ?? '').matchAll(SOURCE_ARCHIVE_LINK_PATTERN)];

    if (archives.length !== 1) {
        throw new Error('Expected one nginx mainline source archive on the download page.');
    }

    const mainlineVersion = archives[0][1];

    return mainlineVersion;
}

export function planVersionUpdate(sources, latest) {
    if (!RELEASE_VERSION_PATTERN.test(latest)) {
        throw new Error(`Invalid nginx version: ${latest}`);
    }

    const pins = VERSION_FILES.map(([path, pattern]) => {
        const source = sources.get(path) ?? '';
        const matches = [...source.matchAll(pattern)];

        if (matches.length !== 1) {
            throw new Error(`Expected one nginx version in ${path}.`);
        }

        const version = matches[0][2];

        return {
            path,
            source,
            pattern,
            version,
        };
    });

    const current = pins[0].version;

    for (const { path, version } of pins) {
        if (version !== current) {
            throw new Error(`nginx version in ${path} is ${version}, expected ${current}.`);
        }
    }

    const changes = new Map();

    if (compareVersions(latest, current) > 0) {
        for (const { path, source, pattern } of pins) {
            const updatedSource = source.replace(
                pattern,
                (_, prefix, version, suffix) => `${prefix}${latest}${suffix}`,
            );

            changes.set(path, updatedSource);
        }
    }

    return {
        current,
        changes,
    };
}

export async function updateFiles(root, latest, { dryRun = false } = {}) {
    const sourceEntryPromises = VERSION_FILES.map(async ([path]) => {
        const fileUrl = new URL(path, root);
        const source = await readFile(fileUrl, 'utf8');

        return [path, source];
    });
    const sourceEntries = await Promise.all(sourceEntryPromises);

    const sources = new Map(sourceEntries);
    const { current, changes } = planVersionUpdate(sources, latest);

    if (!dryRun) {
        for (const [path, source] of changes) {
            const fileUrl = new URL(path, root);

            await writeFile(fileUrl, source);
        }
    }

    return {
        current,
        latest,
        files: [...changes.keys()],
    };
}

async function main(args) {
    const dryRun = args.length === 1 && args[0] === '--dry-run';

    if (args.length > 0 && !dryRun) {
        throw new Error('Usage: node scripts/update-nginx-version.mjs [--dry-run]');
    }

    const response = await fetch(DOWNLOAD_PAGE, {
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });

    if (!response.ok) {
        throw new Error(`nginx download page returned HTTP ${response.status}.`);
    }

    const { current, latest, files } = await updateFiles(
        ROOT,
        readMainlineVersion(await response.text()),
        { dryRun },
    );
    const summary = files.length
        ? `nginx ${current} → ${latest}\n\n${files.map((path) => `- \`${path}\``).join('\n')}\n`
        : `No newer nginx mainline release (current: ${current}, latest: ${latest}).\n`;

    console.log(summary);

    if (process.env.GITHUB_STEP_SUMMARY) {
        await writeFile(process.env.GITHUB_STEP_SUMMARY, summary, { flag: 'a' });
    }

    if (!dryRun && files.length && process.env.GITHUB_OUTPUT) {
        const githubOutput = [
            `current=${current}`,
            `latest=${latest}`,
            'files<<FILES',
            ...files,
            'FILES',
            '',
        ].join('\n');

        // пописываем в конец файла, сохраняя уже записанные выходные параметры шага
        await writeFile(process.env.GITHUB_OUTPUT, githubOutput, { flag: 'a' });
    }
}

const entryScriptPath = process.argv[1];

if (entryScriptPath && import.meta.url === pathToFileURL(entryScriptPath).href) {
    const args = process.argv.slice(2);

    await main(args);
}
