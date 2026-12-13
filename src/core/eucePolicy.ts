/**
 * Domain-Agnostic EUCE Experience Policy for Guided Brick Chaining.
 *
 * ZERO domain imports. Computes bounded context-conditioned brick utility
 * and stratified exploitation/exploration beam selection.
 */

import { BrickExperienceMap } from './brickTypes';

/**
 * Compute bounded context-conditioned EUCE utility in [0, 1] from accumulated brick experience.
 * Returns `null` when no experience has been recorded (pure static heuristic).
 */
export function computeBrickUtility(
  brickId: string,
  experience: BrickExperienceMap | undefined,
  contextFeatures: readonly string[] = [],
): { utility: number; chronicDeadEnd: boolean } | null {
  if (!experience) return null;
  const entries = Object.values(experience);
  if (entries.length === 0) return null;
  const totalWins = entries.reduce((acc, e) => acc + e.proofWins, 0);
  if (totalWins === 0) return null;

  const rec = experience[brickId];
  // Optimism / neutral prior for unobserved bricks (never pessimistically starve rare bricks)
  if (!rec) return { utility: 0.5, chronicDeadEnd: false };

  const winShare = (rec.proofWins + 1) / (totalWins + entries.length);
  const precision = (rec.proofSteps + 0.5) / (rec.expansions + 2);
  const uGlobal = Math.min(1, 0.35 + 0.45 * Math.min(1, winShare * 3) + 0.2 * Math.min(1, precision * 20));

  // Context-conditioned affinity (neutral 0.5 prior if context unseen)
  let ctxSum = 0;
  let ctxCount = 0;
  for (const feat of contextFeatures) {
    let featTotal = 0;
    for (const e of entries) {
      featTotal += e.contextWins?.[feat] ?? 0;
    }
    if (featTotal > 0) {
      const mine = rec.contextWins?.[feat] ?? 0;
      ctxSum += Math.min(1, 0.35 + 0.65 * Math.min(1, ((mine + 0.5) / (featTotal + 2)) * 3));
      ctxCount++;
    }
  }
  const utility = ctxCount > 0 ? 0.6 * (ctxSum / ctxCount) + 0.4 * uGlobal : uGlobal;
  const chronicDeadEnd = rec.proofWins === 0 && rec.expansions >= 15;
  return { utility, chronicDeadEnd };
}

/**
 * Stratified EUCE beam selection:
 *   - Without experience: pure structural distance.
 *   - With experience: 75% exploitation by EUCE priority + 25% exploration by pure distance
 *     so high-frequency bricks never starve rare/under-explored bricks out of the beam.
 */
export function selectStratifiedBeam<T extends { dist: number; priority: number }>(
  frontier: readonly T[],
  beamWidth: number,
  hasActiveExp: boolean,
): T[] {
  if (frontier.length <= beamWidth) {
    return [...frontier].sort((a, b) => a.priority - b.priority || a.dist - b.dist);
  }
  if (!hasActiveExp) {
    return [...frontier].sort((a, b) => a.dist - b.dist).slice(0, beamWidth);
  }
  const exploitCap = Math.floor(beamWidth * 0.75);
  const byPrio = [...frontier].sort((a, b) => a.priority - b.priority || a.dist - b.dist);
  const chosen = byPrio.slice(0, exploitCap);
  const chosenSet = new Set(chosen);
  const remaining = frontier.filter((n) => !chosenSet.has(n)).sort((a, b) => a.dist - b.dist);
  return [...chosen, ...remaining.slice(0, beamWidth - exploitCap)];
}
