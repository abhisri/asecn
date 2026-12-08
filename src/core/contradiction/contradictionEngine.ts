/**
 * Contradiction-Driven Evolution (CDE) Engine
 *
 * Tracks contradictions between rules, ranks their instability, and proposes
 * resolution pathways. This is the "Engine" of the evolutionary process.
 *
 * VV.28 extension: `recordContradictionEvidence` builds a structured
 * ContradictionVector via the new taxonomy classifier + CIS scorer
 * (Gap #10 + Gap #23). Maintains a per-signature frequency / recency
 * counter so the vector's `frequency` and `recency` fields are
 * meaningful when called repeatedly. Pure metadata; consumers (CWE,
 * RSG, failureMemory) read the vector but do not steer solving on it.
 */

import { PatternTemplate } from '../primitiveDSL';
import {
    classifyContradiction,
    ContradictionEvidence,
} from './contradictionTaxonomy';
import {
    buildContradictionVector,
    ContradictionVector,
    ContradictionVectorSource,
    ContradictionScope,
    GoalSafetyTriValue,
} from './contradictionVector';

export interface Contradiction {
  id: string;
  sourceRuleId: string;
  conflictingRuleId: string;
  contestedConclusion: string; // The statement that is disputed (e.g. "Q" vs "¬Q")
  severity: number;           // 0.0 to 1.0
  timestamp: number;
  status: 'active' | 'resolved' | 'expired';
  resolvedAt?: number;
  resolutionNote?: string;
}

export interface ResolutionStrategy {
  type: 'REWRITE' | 'RESTRICT' | 'DEPRECATE';
  targetRuleId: string;
  description: string;
}

export class ContradictionEngine {
  private contradictions: Contradiction[] = [];

  /**
   * VV.28: per-signature frequency + recency tracker for the
   * contradiction-vector chain (Gap #10 + Gap #23 CIS feeds).
   * Signature = `${type}|${candidateId}|${techniqueId ?? '-'}|${source}|${scope}`
   * Map values: { count: how-many-times-seen, lastSeenRound: round counter
   * at most recent observation }.
   *
   * Used by `recordContradictionEvidence`. NOT consulted by solver
   * runtime decisions — only by the CIS impact-score formula.
   */
  private vectorSignatures: Map<string, { count: number; lastSeenRound: number }> = new Map();

  constructor() {}

  private serializePattern(pattern: PatternTemplate): string {
    switch (pattern.type) {
      case 'ATOM_VAR':
      case 'ANY_VAR':
        return pattern.variable ?? '?';
      case 'NEGATION':
        return `¬${pattern.inner ? this.serializePattern(pattern.inner) : '?'}`;
      case 'IMPLICATION':
        return `${pattern.left ? this.serializePattern(pattern.left) : '?'}→${pattern.right ? this.serializePattern(pattern.right) : '?'}`;
      case 'DISJUNCTION':
        return `${pattern.left ? this.serializePattern(pattern.left) : '?'}∨${pattern.right ? this.serializePattern(pattern.right) : '?'}`;
      case 'CONJUNCTION':
        return `${pattern.left ? this.serializePattern(pattern.left) : '?'}∧${pattern.right ? this.serializePattern(pattern.right) : '?'}`;
      case 'FALSUM':
        return '⊥';
      case 'ANY':
        return 'ANY';
      default:
        return `[${pattern.type}]`;
    }
  }

  private patternsStructurallyEqual(a: PatternTemplate, b: PatternTemplate): boolean {
    if (a.type !== b.type) return false;
    if (a.variable !== b.variable) return false;

    if (a.inner || b.inner) {
      if (!a.inner || !b.inner) return false;
      if (!this.patternsStructurallyEqual(a.inner, b.inner)) return false;
    }

    if (a.left || b.left) {
      if (!a.left || !b.left) return false;
      if (!this.patternsStructurallyEqual(a.left, b.left)) return false;
    }

    if (a.right || b.right) {
      if (!a.right || !b.right) return false;
      if (!this.patternsStructurallyEqual(a.right, b.right)) return false;
    }

    return true;
  }

  private patternsAreContradictory(a: PatternTemplate, b: PatternTemplate): boolean {
    return (
      (a.type === 'NEGATION' && !!a.inner && this.patternsStructurallyEqual(a.inner, b)) ||
      (b.type === 'NEGATION' && !!b.inner && this.patternsStructurallyEqual(b.inner, a))
    );
  }

  /**
   * Detects contradictions between two potential outcomes/rules
   * For the PoC, we mainly check if one rule claims P and another claims ¬P
   */
  public detectContradiction(
    ruleAId: string, 
    outcomeA: PatternTemplate, 
    ruleBId: string, 
    outcomeB: PatternTemplate
  ): Contradiction | null {
    if (this.patternsAreContradictory(outcomeA, outcomeB)) {
      const contestedConclusion = this.serializePattern(outcomeA);
      const existing = this.contradictions.find((entry) =>
        entry.status === 'active'
        && entry.sourceRuleId === ruleAId
        && entry.conflictingRuleId === ruleBId
        && entry.contestedConclusion === contestedConclusion,
      );
      if (existing) return structuredClone(existing);
      const contradiction: Contradiction = {
        id: `c_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        sourceRuleId: ruleAId,
        conflictingRuleId: ruleBId,
        contestedConclusion,
        severity: 1.0, // Logic contradictions are always max severity
        timestamp: Date.now(),
        status: 'active',
      };
      
      this.contradictions.push(contradiction);
      return structuredClone(contradiction);
    }
    return null;
  }

  /**
   * Returns all active contradictions
   */
  public getContradictions(): Contradiction[] {
    return this.contradictions
      .filter((entry) => entry.status === 'active')
      .map((entry) => structuredClone(entry));
  }

  /** Resolve one active contradiction; resolved entries leave CE immediately. */
  public resolveContradiction(id: string, note = 'resolved'): boolean {
    const entry = this.contradictions.find((candidate) =>
      candidate.id === id && candidate.status === 'active',
    );
    if (!entry) return false;
    entry.status = 'resolved';
    entry.resolvedAt = Date.now();
    entry.resolutionNote = note;
    return true;
  }

  /** Expire an active contradiction without claiming a semantic resolution. */
  public expireContradiction(id: string, note = 'expired'): boolean {
    const entry = this.contradictions.find((candidate) =>
      candidate.id === id && candidate.status === 'active',
    );
    if (!entry) return false;
    entry.status = 'expired';
    entry.resolvedAt = Date.now();
    entry.resolutionNote = note;
    return true;
  }

  /** Full detached audit history, including inactive entries. */
  public getContradictionHistory(): ReadonlyArray<Readonly<Contradiction>> {
    return this.contradictions.map((entry) => structuredClone(entry));
  }

  /**
   * Calculates the "Instability Index" for a given rule
   * (How many contradictions is it involved in?)
   */
  public getRuleInstability(ruleId: string): number {
    const involved = this.contradictions.filter(c =>
      c.status === 'active'
      && (c.sourceRuleId === ruleId || c.conflictingRuleId === ruleId)
    );
    return involved.length; // Simplest metric: count
  }

  /**
   * Proposes a strategy to resolve a contradiction
   */
  public proposeResolution(contradiction: Contradiction): ResolutionStrategy {
    // Basic heuristic: Propose deprecating the older rule?
    // Or maybe just generic 'REWRITE' for now.
    return {
      type: 'REWRITE',
      targetRuleId: contradiction.sourceRuleId,
      description: `Contradiction detected with ${contradiction.conflictingRuleId}. Consider adding conditions.`
    };
  }

  /**
   * VV.28: build a structured ContradictionVector from evidence.
   *
   * Combines the new taxonomy classifier (Gap #10) + the new CIS scorer
   * (Gap #23) + the per-signature frequency/recency tracker maintained
   * on this engine. Returns a Frozen vector that downstream consumers
   * (CWE in `contradictionWhitelistEngine`, RSG in
   * `resolutionStrategyGenerator`, failureMemory's `routeRejection`)
   * read for metadata routing.
   *
   * **Strict scope (per VV.28 directive)**:
   *   - Pure construction; no side effects on contradictions list.
   *   - Updates only the local `vectorSignatures` counter.
   *   - Does NOT add to the contradictions array (callers can do that
   *     separately if they detected a raw contradiction).
   *   - No benchmark labels; no problem IDs in routing inputs.
   */
  public recordContradictionEvidence(input: {
    evidence: ContradictionEvidence;
    candidateId: string;
    techniqueId?: string;
    source: ContradictionVectorSource;
    currentRound: number;
    /** Optional explicit override for the structuralDepth of the conflicting form. */
    structuralDepthOverride?: number;
    /** Optional explicit override for the scope (default 'local'). */
    scopeOverride?: ContradictionScope;
    /** Optional explicit override for goalSafe (default 'unknown'). */
    goalSafeOverride?: GoalSafetyTriValue;
    /** Optional audit evidence strings + tags propagated to the vector. */
    evidenceStrings?: ReadonlyArray<string>;
    extraTags?: ReadonlyArray<string>;
  }): ContradictionVector {
    // (1) Classify the evidence.
    const classification = classifyContradiction(input.evidence);

    // (2) Compute signature for frequency/recency tracking.
    const scope = input.scopeOverride ?? 'local';
    const signature = `${classification.type}|${input.candidateId}|${input.techniqueId ?? '-'}|${input.source}|${scope}`;
    const prev = this.vectorSignatures.get(signature);
    const frequency = (prev?.count ?? 0) + 1;
    const recency = prev !== undefined ? Math.max(0, input.currentRound - prev.lastSeenRound) : 0;

    // (3) Update the counter BEFORE building the vector so subsequent
    // calls see the new state.
    this.vectorSignatures.set(signature, {
      count: frequency,
      lastSeenRound: input.currentRound,
    });

    // (4) Build the vector (CIS scoring happens inside the builder).
    return buildContradictionVector({
      type: classification.type,
      severity: classification.severity,
      structuralDepth: input.structuralDepthOverride,
      frequency,
      recency,
      candidateId: input.candidateId,
      techniqueId: input.techniqueId,
      source: input.source,
      goalSafe: input.goalSafeOverride,
      scope,
      evidence: input.evidenceStrings ?? [classification.reason],
      tags: input.extraTags,
      currentRound: input.currentRound,
    });
  }

  /** Test/report-only: signature counter snapshot. */
  public getVectorSignatureCounts(): ReadonlyMap<string, Readonly<{ count: number; lastSeenRound: number }>> {
    return new Map(this.vectorSignatures);
  }

  /** Test helper: clear all signature tracking. */
  public clearVectorSignatures(): void {
    this.vectorSignatures.clear();
  }
}
