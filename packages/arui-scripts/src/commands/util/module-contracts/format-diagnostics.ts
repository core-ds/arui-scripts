import type * as TypeScript from 'typescript';

/** Диагностики TypeScript в привычном виде `tsc`, с путями относительно проекта. */
export function formatDiagnostics(
    ts: typeof TypeScript,
    cwd: string,
    diagnostics: readonly TypeScript.Diagnostic[],
) {
    return ts.formatDiagnosticsWithColorAndContext(diagnostics, {
        getCanonicalFileName: (file) => file,
        getCurrentDirectory: () => cwd,
        getNewLine: () => '\n',
    });
}
