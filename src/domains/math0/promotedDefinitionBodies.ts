// Canonical promoted Math0 definition bodies.
//
// These are executable definition data, not documentation labels. Keep one
// runtime authority so a later A-H loader cannot authenticate one body while
// live setup registers another.

import { DefExpr } from './definitionSynthesis';
import { EarnedVocabularyRegistry, VocabEntry, VocabProvenance } from '../../core/governance/earnedVocabulary';

function freezeDefinition<T extends DefExpr>(body: T): T {
  if (!Object.isFrozen(body)) {
    for (const child of Object.values(body)) {
      if (child !== null && typeof child === 'object') freezeDefinition(child as DefExpr);
    }
    Object.freeze(body);
  }
  return body;
}

/** MUL(P0,P1) := ITERATE(ADD,P0,P1). */
export const MUL_DEFINITION_BODY: DefExpr = freezeDefinition({
  op: 'diterate',
  combiner: 'add',
  base: { op: 'param', i: 0 },
  count: { op: 'param', i: 1 },
});

/** POW(P0,P1) := ITERATE(MUL,P0,P1), where MUL must be a live dependency. */
export const POW_DEFINITION_BODY: DefExpr = freezeDefinition({
  op: 'diterateOp',
  opName: 'mul',
  base: { op: 'param', i: 0 },
  count: { op: 'param', i: 1 },
});

export type PromotedMath0DefinitionName = 'mul' | 'pow';

/** Register exactly one canonical promoted definition. There is no caller
 * body parameter, so a live setup cannot accidentally register POW as MUL. */
export function registerPromotedMath0Definition(
  registry: EarnedVocabularyRegistry<DefExpr>,
  opName: PromotedMath0DefinitionName,
  provenance: VocabProvenance,
): VocabEntry<DefExpr> {
  return registry.registerDefinition({
    opName,
    arity: 2,
    body: opName === 'mul' ? MUL_DEFINITION_BODY : POW_DEFINITION_BODY,
    provenance,
  });
}

/** Register the promoted dependency chain in dependency order. */
export function registerPromotedMath0Definitions(
  registry: EarnedVocabularyRegistry<DefExpr>,
  provenance: VocabProvenance,
): Readonly<{ mul: VocabEntry<DefExpr>; pow: VocabEntry<DefExpr> }> {
  return Object.freeze({
    mul: registerPromotedMath0Definition(registry, 'mul', provenance),
    pow: registerPromotedMath0Definition(registry, 'pow', {
      ...provenance,
      dependencies: [...provenance.dependencies, 'mul'],
    }),
  });
}
