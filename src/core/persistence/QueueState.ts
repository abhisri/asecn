// core/persistence/QueueState.ts

/**
 * RNG state for reproducible evolution
 */
export type RNGState = {
  seed: number;
  state: number;
  callCount: number;
};

/**
 * Extended queue snapshot with RNG state for true resume
 */
export type QueueSnapshot = {
  version: 1 | 2;  // v2 adds RNG state
  generation: number;
  solvedProblemIds: string[];
  // v2 additions
  rngState?: RNGState;
  currentLevel?: number;
  pendingProblemIds?: string[];
  failedProblemIds?: string[];
  lastSaveTimestamp?: number;
};

export function makeQueueSnapshot(args: {
  generation: number;
  solvedProblemIds: Iterable<string>;
  rngState?: RNGState;
  currentLevel?: number;
  pendingProblemIds?: Iterable<string>;
  failedProblemIds?: Iterable<string>;
}): QueueSnapshot {
  return {
    version: 2,
    generation: args.generation,
    solvedProblemIds: Array.from(args.solvedProblemIds),
    rngState: args.rngState,
    currentLevel: args.currentLevel,
    pendingProblemIds: args.pendingProblemIds ? Array.from(args.pendingProblemIds) : undefined,
    failedProblemIds: args.failedProblemIds ? Array.from(args.failedProblemIds) : undefined,
    lastSaveTimestamp: Date.now(),
  };
}

export function applyQueueSnapshot(
  snap: QueueSnapshot | null | undefined,
  into: {
    setGeneration: (n: number) => void;
    solvedProblems: Set<string>;
    setRNGState?: (state: RNGState) => void;
    setCurrentLevel?: (level: number) => void;
    pendingProblems?: Set<string>;
    failedProblems?: Set<string>;
  }
): void {
  if (!snap) return;
  
  // Handle both v1 and v2 snapshots
  if (snap.version !== 1 && snap.version !== 2) return;
  
  into.setGeneration(snap.generation);
  into.solvedProblems.clear();
  for (const id of snap.solvedProblemIds) into.solvedProblems.add(id);
  
  // v2 additions
  if (snap.version === 2 || snap.rngState) {
    if (snap.rngState && into.setRNGState) {
      into.setRNGState(snap.rngState);
      console.log(`   🎲 RNG state restored: seed=${snap.rngState.seed}, calls=${snap.rngState.callCount}`);
    }
    
    if (snap.currentLevel !== undefined && into.setCurrentLevel) {
      into.setCurrentLevel(snap.currentLevel);
    }
    
    if (snap.pendingProblemIds && into.pendingProblems) {
      into.pendingProblems.clear();
      for (const id of snap.pendingProblemIds) into.pendingProblems.add(id);
    }
    
    if (snap.failedProblemIds && into.failedProblems) {
      into.failedProblems.clear();
      for (const id of snap.failedProblemIds) into.failedProblems.add(id);
    }
  }
}
