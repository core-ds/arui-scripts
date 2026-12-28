import { appendFileSync } from 'node:fs';

export function reportFindings(source, severities, { blockCritical = true } = {}) {
    const levels = severities.map((severity) => severity.toUpperCase());
    const high = levels.filter((level) => level === 'HIGH').length;
    const critical = levels.filter((level) => level === 'CRITICAL').length;

    if (high) {
        console.log(`::warning::${source} — HIGH: ${high}.`);
    }
    if (critical && blockCritical) {
        console.log(`::error::${source} — CRITICAL: ${critical}. Publication blocked.`);
        process.exitCode = 1;
    } else if (critical) {
        console.log(`::warning::${source} — CRITICAL: ${critical}.`);
    }

    const summary = `${source} — HIGH: ${high}, CRITICAL: ${critical}`;
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY) {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n\n`);
    }
}
