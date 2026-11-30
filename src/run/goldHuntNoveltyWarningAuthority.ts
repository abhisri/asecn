// Closed warning policy for the Gold Hunt novelty authority.
//
// Warnings remain visible evidence. Only these governed receipt species are
// informational; every other warning blocks mechanical novelty readiness and
// LIVE publication. This dependency-light module is shared by the generator,
// bundle constructor, and commissioned evaluator so they cannot disagree.

export const NONBLOCKING_NOVELTY_WARNING_PREFIXES: ReadonlyArray<string> = Object.freeze([
  'NONBLOCKING:S11-G6-G7:',
  'NONBLOCKING:R-H-SCANNER:',
]);

export function isGovernedNonblockingNoveltyWarning(warning: string): boolean {
  return NONBLOCKING_NOVELTY_WARNING_PREFIXES.some((prefix) => warning.startsWith(prefix));
}

export function blockingNoveltyWarnings(warnings: ReadonlyArray<string>): string[] {
  return warnings.filter((warning) => !isGovernedNonblockingNoveltyWarning(warning));
}
