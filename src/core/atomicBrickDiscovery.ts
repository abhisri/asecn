/**
 * Barrel re-export for domain-agnostic atomic brick discovery, EUCE policy,
 * macro compression, and guided brick chaining.
 *
 * Preserves 100% backward compatibility for all existing callers while keeping
 * each subsystem in its own focused, domain-agnostic module.
 */

export {
  BrickUndecidedError,
  ProofStep,
  BrickExperience,
  BrickExperienceMap,
  AtomicBrick,
  extractProblemContextFeatures,
} from './brickTypes';
export { computeBrickUtility, selectStratifiedBeam } from './eucePolicy';
export { discoverAtomicBricksFromProblem } from './brickSynthesis';
export { compressProofTraceMacros } from './macroCompression';
export { solveByBrickChaining } from './brickSearch';
