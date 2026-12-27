import filesize from 'filesize';

import { rsdoctorVersion } from '../util/rsdoctor-snapshot';

import { type BundleComparison } from './artifacts';
import { type Sizes } from './sizes';

export type BaselineIssue = 'missing' | 'incompatible';

type CommentOptions = {
    current: Sizes;
    baseline?: Sizes;
    baselineIssue?: BaselineIssue;
    comparisons: BundleComparison[];
    reportUrl?: string;
    currentLabel?: string;
    baselineLabel?: string;
};

const baselineIssueMessages: Record<BaselineIssue, string> = {
    missing:
        'Baseline для точного коммита целевой ветки отсутствует. Запустите ее сборку с rsdoctor и повторите сборку PR. Сравнение и HTML diff пока недоступны.',
    incompatible:
        'Baseline несовместим с текущей сборкой (версия Rsdoctor или формат snapshot). ' +
        `Текущая версия Rsdoctor: ${rsdoctorVersion}. ` +
        'Для сравнения необходимо пересобрать baseline с совместимой версией Rsdoctor и форматом snapshot.',
};

export function formatChange(current: number, baseline: number): string {
    const delta = current - baseline;

    if (!delta) {
        return '⚪ 0 B (0.0%)';
    }

    // filesize сам добавляет минус к отрицательным значениям
    const sign = delta > 0 ? '+' : '';
    const percent = baseline > 0 ? `${sign}${((delta / baseline) * 100).toFixed(1)}%` : 'new';
    const marker = delta > 0 ? '🔴' : '🟢';

    return `${marker} ${sign}${filesize(delta)} (${percent})`;
}

function escapeMarkdown(text: string): string {
    return text.replace(/[\\`*_{}[\]<>|]/g, '\\$&').replace(/[\r\n]/g, ' ');
}

// Кодовый фрагмент отключает автоссылки GFM. Разделитель длиннее любой серии
// обратных кавычек внутри имени, в том числе в начале и конце.
function codeName(name: string, inTable = false): string {
    const text = name.replace(/[\r\n]/g, ' ');
    const ticks = text.match(/`+/g) ?? [];
    const fence = '`'.repeat(1 + ticks.reduce((max, run) => Math.max(max, run.length), 0));
    const padding = /^`|`$/.test(text) ? ' ' : '';
    const value = inTable ? text.replace(/(\\*)\|/g, '$1$1\\|') : text;

    return `${fence}${padding}${value}${padding}${fence}`;
}

export function createComment(options: CommentOptions): string {
    const { current, baseline, comparisons, reportUrl } = options;
    const lines = [
        '## 📦 Bundle Size Report',
        '',
        `Current: ${escapeMarkdown(options.currentLabel || 'current build')}`,
        `Baseline: ${escapeMarkdown(options.baselineLabel || 'target branch')}`,
        '',
        ...(baseline
            ? ['| Metric | Current | Baseline | Change |', '| --- | ---: | ---: | ---: |']
            : ['| Metric | Current |', '| --- | ---: |']),
    ];

    function addRow(label: string, value: number, previous?: number) {
        const row = `| ${label} | ${filesize(value)} |`;

        if (!baseline) {
            lines.push(row);
        } else if (previous === undefined) {
            lines.push(`${row} — | — |`);
        } else {
            lines.push(`${row} ${filesize(previous)} | ${formatChange(value, previous)} |`);
        }
    }

    addRow('📊 Total Size', current.total, baseline?.total);
    addRow('📄 JavaScript', current.js, baseline?.js);

    const entries = current.initialJsByEntry;
    const previousEntries = baseline?.initialJsByEntry;
    const initialLabel = '🚀 Initial JavaScript';

    if (entries) {
        const multiple =
            current.initialJs === undefined ||
            entries.length > 1 ||
            (previousEntries?.length ?? 0) > 1;

        entries.forEach(({ client, entry, size }) => {
            const previous = previousEntries?.find(
                (item) => item.client === client && item.entry === entry,
            );
            const suffix = entry === null ? '' : ` / ${codeName(entry, true)}`;
            const name = multiple ? ` · ${codeName(client, true)}${suffix}` : '';

            addRow(initialLabel + name, size, previous?.size);
        });
    } else if (current.initialJs !== undefined) {
        addRow(initialLabel, current.initialJs, baseline?.initialJs);
    }

    addRow('🎨 CSS', current.css, baseline?.css);
    addRow('🌐 HTML', current.html, baseline?.html);
    addRow('📁 Other Assets', current.other, baseline?.other);
    lines.push('', '*ℹ️ Размеры файлов до сжатия, без source maps.*');

    if (baseline === undefined) {
        lines.push('', baselineIssueMessages[options.baselineIssue ?? 'missing']);
    } else {
        comparisons.forEach((comparison) => {
            const name = codeName(comparison.name);

            if (comparison.status === 'added') {
                lines.push(
                    '',
                    `Новая клиентская конфигурация: ${name}. Размер включен в таблицу; HTML diff для нее недоступен.`,
                );
            } else if (comparison.status === 'removed') {
                lines.push(
                    '',
                    `Удаленная клиентская конфигурация: ${name}. Размер включен в изменение таблицы.`,
                );
            } else {
                const link = reportUrl
                    ? new URL(comparison.htmlFile, `${reportUrl.replace(/\/$/, '')}/`).href
                    : comparison.htmlFile;

                lines.push('');
                if (comparisons.length > 1) {
                    lines.push(`${name}  `);
                }
                lines.push(`[📦 Открыть HTML отчет Rsdoctor](${link})`);
            }
        });
    }

    lines.push('');

    return lines.join('\n');
}
