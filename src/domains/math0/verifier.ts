// math0/verifier.ts — the ECN-Math-0 DENOTATIONAL verifier (Phase 1b, OI-ECN-083).
//
// THE load-bearing contract of the math port (math-port/02 R2, Phase 0 §2):
// a denotational Z3-ARITHMETIC equivalence/entailment oracle. It answers one
// question — does  (∧ premises) → conclusion  hold for ALL real assignments —
// by checking whether the negation is unsatisfiable over the theory of reals.
// It holds arithmetic SEMANTICS, not algebraic rewrite rules, so there is no
// rule (distributivity etc.) inside it to leak: it is a JUDGE, never a SOLVER.
// It returns a label (+ countermodel on reject), NEVER a transformation path.
//
// Fail-loud (VER-1): Z3 unavailable / unknown -> UNKNOWN-verifier, never a guess.
// Separate file from core/verifiers/z3.ts (that one is FOL-entailment-fused);
// reuses the same z3-solver init pattern, pointed at real arithmetic.
//
// This is the TypeScript promotion of math-port/spikes/denotational_oracle_spike.py.

import type { DomainVerifier, VerificationOutcome } from '../../core/domainPack';
import { MathExpr, MathEquation, parseEquation, freeVars } from './ast';
import { NativeLifetime } from './nativeLifetime';

// Known domain refusal, distinct from unexpected exceptions in native work.
class UnsupportedVerifierExpression extends Error {}

export class Math0Verifier implements DomainVerifier {
  private z3: any = null;
  private initialized = false;
  private lifetime: NativeLifetime | null = null;
  private serial: Promise<unknown> = Promise.resolve();
  // Exists before any import/init/context allocation; prevents partial-init retry.
  private failure: Error | null = null;

  private failNative(cause: unknown): Error {
    if (this.failure === null) {
      this.failure = this.lifetime ? this.lifetime.fail(cause)
        : cause instanceof Error ? cause : Error(String(cause));
    }
    this.lifetime?.fail(this.failure);
    return this.failure;
  }

  private async ensureInitialized(): Promise<void> {
    if (this.failure) throw this.failure;
    this.lifetime?.assertUsable();
    if (this.initialized) return;
    try {
      // @ts-ignore — z3-solver is an optional runtime dependency (WASM build).
      const { init } = await import('z3-solver');
      const { Context, Z3 } = await init();
      this.lifetime = new NativeLifetime(Z3 as any);
      this.z3 = new Context('math0');
      this.initialized = true;
    } catch (err) {
      throw this.failNative(err);
    }
  }

  /** Build a Z3 real arithmetic term from a math AST node. */
  private toZ3(e: MathExpr, vars: Map<string, any>): any {
    const z3 = this.z3;
    switch (e.kind) {
      case 'var': {
        let c = vars.get(e.name);
        if (!c) { c = z3.Real.const(e.name); vars.set(e.name, c); }
        return c;
      }
      case 'const': return z3.Real.val(e.value);
      case 'add': return this.toZ3(e.left, vars).add(this.toZ3(e.right, vars));
      case 'sub': return this.toZ3(e.left, vars).sub(this.toZ3(e.right, vars));
      case 'mul': return this.toZ3(e.left, vars).mul(this.toZ3(e.right, vars));
      case 'pow': {
        // VERIFIER-ONLY pow with CONCRETE positive-integer exponent: unfold to repeated
        // multiplication (stays inside decidable NRA). Symbolic/non-integer exponent is an
        // induction claim, not an NRA query — fail loud (caught -> UNKNOWN-verifier).
        if (e.right.kind !== 'const' || !Number.isInteger(e.right.value) || e.right.value < 1 || e.right.value > 32) {
          throw new UnsupportedVerifierExpression('math0 verifier: pow requires a concrete integer exponent in [1,32]');
        }
        const base = this.toZ3(e.left, vars);
        let acc = base;
        for (let i = 1; i < e.right.value; i++) acc = acc.mul(base);
        return acc;
      }
    }
  }

  private eqToBool(eq: MathEquation, vars: Map<string, any>): any {
    return this.toZ3(eq.left, vars).eq(this.toZ3(eq.right, vars));
  }

  /**
   * verify(premises, conclusion): does (∧ premises) → conclusion hold for all
   * real assignments? premises/conclusion are equation strings ("x + 0 = x").
   * Free vars are uninterpreted reals shared by name across premises+conclusion.
   */
  verify(premises: string[], conclusion: string): Promise<VerificationOutcome> {
    // One caller-owned context, one ordered native transaction. Snapshot inputs
    // before queuing; concurrent callers cannot mutate an in-flight assertion.
    const captured=[...premises];
    const result=this.serial.then(()=>this.verifySerial(captured,conclusion));
    this.serial=result.then(()=>undefined,()=>undefined);
    return result;
  }

  private async verifySerial(premises: string[], conclusion: string): Promise<VerificationOutcome> {
    try {
      await this.ensureInitialized();
      this.lifetime?.assertUsable();
    } catch (err) {
      this.failNative(err);
      return { ok: false, decider: 'halted', label: 'UNKNOWN-verifier' };
    }
    // Parse failure does not imply a damaged native instance. Keep it outside
    // the native transaction catch, which conservatively treats exceptions as fatal.
    let premEqs: MathEquation[], conclEq: MathEquation;
    try {
      premEqs = premises.map(parseEquation);
      conclEq = parseEquation(conclusion);
    } catch {
      return { ok: false, decider: 'halted', label: 'UNKNOWN-verifier' };
    }
    const z3 = this.z3;
    let solver: any = null;
    let model: any = null;
    try {
      const vars = new Map<string, any>();
      // Pre-register all free vars (shared consts across premises + conclusion).
      for (const name of freeVars(...premEqs, conclEq)) {
        vars.set(name, z3.Real.const(name));
      }
      const conclBool = this.eqToBool(conclEq, vars);
      const premBools = premEqs.map(eq => this.eqToBool(eq, vars));
      // goal = premises ? Implies(And(premises), concl) : concl
      const goal = premBools.length
        ? z3.Implies(premBools.length === 1 ? premBools[0] : z3.And(...premBools), conclBool)
        : conclBool;

      solver = new z3.Solver();
      solver.add(z3.Not(goal));            // a witness to NON-entailment
      const res = this.lifetime
        ? await this.lifetime.check(() => solver.check())
        : await solver.check(); // private injected fake contexts in unit controls only

      if (res === 'unsat') {
        return { ok: true, decider: 'z3', label: 'SOLVED-valid' };
      }
      if (res === 'sat') {
        model = solver.model();
        const countermodel: Record<string, string> = {};
        for (const [name, c] of vars) {
          countermodel[name] = model.eval(c, true).toString();
        }
        return { ok: false, decider: 'z3', label: 'REJECTED-invalid', countermodel };
      }
      // res === 'unknown' — fail loud, do NOT guess.
      return { ok: false, decider: 'unknown', label: 'UNKNOWN-verifier' };
    } catch (err) {
      // Only our explicit unsupported-expression refusal is nonfatal here.
      // Never return a partial model after any unexpected native/copy exception.
      if (!(err instanceof UnsupportedVerifierExpression)) this.failNative(err);
      return { ok: false, decider: 'halted', label: 'UNKNOWN-verifier' };
    } finally {
      // Healthy path: copy, then model release, then solver release. Fatal path:
      // no further native access, including cleanup; finalizers are quarantined
      // by the poisoned lifetime. A cleanup error suppresses the proposed result.
      if (!this.failure) {
        try {
          if (model !== null) model.release();
          if (solver !== null) solver.release();
        } catch (err) {
          throw this.failNative(err);
        }
      }
    }
  }
}
