// math0/ast.ts — the ECN-Math-0 substrate AST (Phase 1b, OI-ECN-083).
//
// The deliberately-small substrate the discovery loop sees: VAR | CONST | ADD | SUB | MUL.
//  - SUB is SEEDED (the numerate child has take-away) — enables additive solve-for-unknown.
//  - MUL is VERIFIER-SIDE OPAQUE syntax for the R-MUL quarantine track: Z3 can read `a*n`,
//    but there is NO MAKE_MUL program primitive and ARG0/ARG1 are opaque to `mul` (QA-093),
//    so the discovery loop can neither construct NOR decode a product — "multiplication"
//    must be DISCOVERED as iterated addition (ITERATE). That emergence remains
//    EMERGENCE_UNPROVEN / Tier-0.5 (see R_MUL_TIER2_ANTI_SMUGGLING_REDESIGN_REPORT.md).
//  The verifier is allowed to be stronger than the substrate; the PROGRAM vocabulary stays
//  minimal (no SOLVE/DISTRIBUTE/MAKE_MUL/…) so algebra cannot be smuggled in.
//
// Parser grammar:
//   equation := expr '=' expr
//   expr     := factor (('+' | '-') factor)*
//   factor   := term ('*' term)*          // MUL binds tighter; verifier-side syntax only
//   term     := VAR | CONST | '(' expr ')'
// VAR = a run of letters (x, y, c, ...). CONST = a run of digits.
//
// See: limo-populated/core/math-port/03_INTERFACE_SKETCHES.md,
//      math-port/spikes/ast_and_primitives_spike.py

export type MathExpr =
  | { kind: 'var'; name: string }
  | { kind: 'const'; value: number }
  | { kind: 'add'; left: MathExpr; right: MathExpr }
  | { kind: 'sub'; left: MathExpr; right: MathExpr }    // SUB: seed (the numerate child has take-away)
  | { kind: 'mul'; left: MathExpr; right: MathExpr }    // MUL: VERIFIER-ONLY representation. NO MAKE_MUL program op (see primitives.ts), so "multiplication" must be DISCOVERED as iterated addition, never emitted for free. (Post-Batch-2: an EARNED construct-license may build mul nodes — construction only, posed mul stays opaque. See core/governance/earnedVocabulary.ts.)
  | { kind: 'pow'; left: MathExpr; right: MathExpr };   // POW: VERIFIER-ONLY representation (Batch-3 capture). NO MAKE_POW; ARG0/ARG1 opaque to pow; no construct license until POW is itself defined+validated. Z3 side: concrete-integer exponent only (unfolds to products), else fail-loud.

export interface MathEquation {
  kind: 'eq';
  left: MathExpr;
  right: MathExpr;
}

// ─── constructors ──────────────────────────────────────────────────────────
export const V = (name: string): MathExpr => ({ kind: 'var', name });
export const C = (value: number): MathExpr => ({ kind: 'const', value });
export const Add = (left: MathExpr, right: MathExpr): MathExpr => ({ kind: 'add', left, right });
export const Sub = (left: MathExpr, right: MathExpr): MathExpr => ({ kind: 'sub', left, right });
export const Mul = (left: MathExpr, right: MathExpr): MathExpr => ({ kind: 'mul', left, right });
export const Pow = (left: MathExpr, right: MathExpr): MathExpr => ({ kind: 'pow', left, right });
export const Eq = (left: MathExpr, right: MathExpr): MathEquation => ({ kind: 'eq', left, right });

// ─── printer ───────────────────────────────────────────────────────────────
export function printExpr(e: MathExpr): string {
  switch (e.kind) {
    case 'var': return e.name;
    case 'const': return String(e.value);
    case 'add': return `(${printExpr(e.left)} + ${printExpr(e.right)})`;
    case 'sub': return `(${printExpr(e.left)} - ${printExpr(e.right)})`;
    case 'mul': return `(${printExpr(e.left)} * ${printExpr(e.right)})`;
    case 'pow': return `(${printExpr(e.left)} ^ ${printExpr(e.right)})`;
  }
}
export function printEquation(eq: MathEquation): string {
  return `${printExpr(eq.left)} = ${printExpr(eq.right)}`;
}

// ─── parser ──────────────────────────────────────────────────────────────────
type Tok = { t: 'var'; v: string } | { t: 'const'; v: number } | { t: '+' | '-' | '*' | '^' | '=' | '(' | ')' };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t') { i++; continue; }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '^' || ch === '=' || ch === '(' || ch === ')') { toks.push({ t: ch } as Tok); i++; continue; }
    if (ch >= '0' && ch <= '9') {
      let j = i; while (j < src.length && src[j] >= '0' && src[j] <= '9') j++;
      toks.push({ t: 'const', v: parseInt(src.slice(i, j), 10) }); i = j; continue;
    }
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      // identifier: letter-initial, then letters/digits (so x1, var_a-style subscripts
      // round-trip; digit-initial tokens stay CONST). Fixes alpha-variant renaming.
      let j = i + 1; while (j < src.length && /[a-zA-Z0-9]/.test(src[j])) j++;
      toks.push({ t: 'var', v: src.slice(i, j) }); i = j; continue;
    }
    throw new Error(`math0 parse: unexpected character '${ch}' in "${src}"`);
  }
  return toks;
}

class Parser {
  private pos = 0;
  constructor(private toks: Tok[], private src: string) {}
  private peek(): Tok | undefined { return this.toks[this.pos]; }
  private next(): Tok { const t = this.toks[this.pos++]; if (!t) throw new Error(`math0 parse: unexpected end of "${this.src}"`); return t; }

  parseEquation(): MathEquation {
    const left = this.parseExpr();
    const eq = this.next();
    if (eq.t !== '=') throw new Error(`math0 parse: expected '=' in "${this.src}"`);
    const right = this.parseExpr();
    if (this.pos !== this.toks.length) throw new Error(`math0 parse: trailing tokens in "${this.src}"`);
    return Eq(left, right);
  }
  private parseExpr(): MathExpr {
    let left = this.parseFactor();
    while (this.peek() && (this.peek()!.t === '+' || this.peek()!.t === '-')) {
      const op = this.next().t;
      const right = this.parseFactor();
      left = op === '+' ? Add(left, right) : Sub(left, right);
    }
    return left;
  }
  // MUL binds tighter than +/- (standard precedence). Verifier-side representation only.
  private parseFactor(): MathExpr {
    let left = this.parsePower();
    while (this.peek() && this.peek()!.t === '*') {
      this.next();
      const right = this.parsePower();
      left = Mul(left, right);
    }
    return left;
  }
  // POW binds tighter than '*', right-associative. Verifier-side representation only.
  private parsePower(): MathExpr {
    const base = this.parseTerm();
    if (this.peek() && this.peek()!.t === '^') {
      this.next();
      return Pow(base, this.parsePower());
    }
    return base;
  }
  private parseTerm(): MathExpr {
    const t = this.next();
    if (t.t === 'var') return V(t.v);
    if (t.t === 'const') return C(t.v);
    if (t.t === '(') { const e = this.parseExpr(); const close = this.next(); if (close.t !== ')') throw new Error(`math0 parse: expected ')' in "${this.src}"`); return e; }
    throw new Error(`math0 parse: expected term in "${this.src}"`);
  }
}

/** Parse an equation string like "x + 0 = x" or "x = y". */
export function parseEquation(src: string): MathEquation {
  return new Parser(tokenize(src), src).parseEquation();
}

/** Constant-arithmetic folding over the SEEDED ops only (Chunk A, Half-A extension):
 *  an add/sub of two consts evaluates to a const — the numerate child computes 2+3=5.
 *  Deliberately NOT folded: mul/pow (opaque-family; their arithmetic is not seeded —
 *  the child cannot compute 2*3 before multiplication is discovered/licensed). General,
 *  not distributivity-shaped; used driver-side + in ITERATE count resolution only. */
export function constFold(e: MathExpr): MathExpr {
  switch (e.kind) {
    case 'var': case 'const': return e;
    case 'add': case 'sub': {
      const l = constFold(e.left); const r = constFold(e.right);
      if (l.kind === 'const' && r.kind === 'const') {
        return { kind: 'const', value: e.kind === 'add' ? l.value + r.value : l.value - r.value };
      }
      return { kind: e.kind, left: l, right: r };
    }
    case 'mul': case 'pow': return e;   // opaque-family: never folded
  }
}

/** Collect free variable names (sorted, deduped) across one or more equations. */
export function freeVars(...eqs: MathEquation[]): string[] {
  const set = new Set<string>();
  const walk = (e: MathExpr) => {
    if (e.kind === 'var') set.add(e.name);
    else if (e.kind === 'add' || e.kind === 'sub' || e.kind === 'mul' || e.kind === 'pow') { walk(e.left); walk(e.right); }
  };
  for (const eq of eqs) { walk(eq.left); walk(eq.right); }
  return [...set].sort();
}
