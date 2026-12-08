// core/audit/costCounterSink.ts — shared ADDITIVE observation sink for
// §1.4 cost counting. This lives below both core and domain engines so they
// never depend upward on a run-layer module. Engines call the sink adjacent
// to the measured operation; with no sink supplied, behavior and public
// outcomes are unchanged. The sink returns no value into engine logic.

export interface CostCounterSink {
  /** one (or n) actual enumeration/search step(s) just occurred */
  enumerationStep(n?: number): void;
  /** one (or n) governed judge/verification call(s) just occurred */
  judgeCall(n?: number): void;
}

/** Standard accumulator used by the paired family runners. */
export class AccumulatingCostSink implements CostCounterSink {
  enumerationSteps = 0;
  judgeCalls = 0;
  enumerationStep(n = 1): void { this.enumerationSteps += n; }
  judgeCall(n = 1): void { this.judgeCalls += n; }
  reset(): void { this.enumerationSteps = 0; this.judgeCalls = 0; }
}
