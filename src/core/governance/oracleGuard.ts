/**
 * Bounded Plain-Data Oracle-Leak Guard (`assertNoOracleLeak`).
 *
 * ZERO domain imports. This is a bounded adaptation of canonical ECN's
 * anti-smuggling field guard (not a full GGMV GoalGuard port, and not a
 * semantic proof of absence of hints under arbitrary field names).
 *
 * Enforces a strict plain-data task boundary:
 *   - Fails closed on non-plain containers (Map, Set, custom class instances,
 *     non-Object.prototype prototypes) so metadata cannot be hidden in prototypes
 *     or container entries.
 *   - Inspects ALL own property names (including non-enumerable properties) and
 *     own symbols.
 *   - Keeps the forbidden-key policy private and runtime-immutable.
 */

const FORBIDDEN_KEY_LIST: readonly string[] = Object.freeze([
  'answer',
  'answerKey',
  'answer_key',
  'expected',
  'expectedAnswer',
  'expectedProof',
  'expectedRule',
  'expectedRules',
  'expectedSteps',
  'gold',
  'goldAnswer',
  'goldProof',
  'goldSolution',
  'groundTruth',
  'ground_truth',
  'hiddenAnswer',
  'hint',
  'hints',
  'label',
  'oracle',
  'oracleHint',
  'ruleLabel',
  'ruleLabels',
  'solutionHint',
  'targetRule',
  'targetRules',
]);

/** Private enforcement set — never exported directly so callers cannot mutate it. */
const FORBIDDEN_KEYS_INTERNAL: ReadonlySet<string> = new Set(FORBIDDEN_KEY_LIST);

/** Read-only frozen snapshot of the forbidden key names for inspection/documentation. */
export function getForbiddenOracleKeys(): readonly string[] {
  return FORBIDDEN_KEY_LIST;
}

export class OracleLeakError extends Error {
  constructor(
    readonly context: string,
    readonly path: string,
    readonly key: string,
    message?: string,
  ) {
    super(message ?? `Oracle leak refused in ${context}: forbidden key "${key}" at ${path}`);
    this.name = 'OracleLeakError';
  }
}

function isPlainObject(obj: object): boolean {
  const proto = Object.getPrototypeOf(obj);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively verify that `value` stays within the supported plain-data task boundary
 * and contains no forbidden oracle/answer-key fields (enumerable or non-enumerable).
 * Fails closed on Map, Set, custom prototypes, or symbol-keyed hidden metadata.
 */
export function assertNoOracleLeak(value: unknown, context = 'engine-input'): void {
  const seen = new WeakSet<object>();

  const walk = (node: unknown, path: string): void => {
    if (node === null || node === undefined) return;
    const t = typeof node;
    if (t === 'string' || t === 'number' || t === 'boolean') return;
    if (t !== 'object') {
      throw new OracleLeakError(
        context,
        path,
        `<non-plain:${t}>`,
        `Oracle guard refused unsupported ${t} value in ${context} at ${path}`,
      );
    }

    const obj = node as object;
    if (seen.has(obj)) return;
    seen.add(obj);

    if (Array.isArray(obj)) {
      // Enforce plain Array.prototype (reject subclassed/custom-prototype arrays)
      if (Object.getPrototypeOf(obj) !== Array.prototype) {
        const ctorName = (obj as { constructor?: { name?: string } }).constructor?.name ?? 'non-plain-array';
        throw new OracleLeakError(
          context,
          path,
          `<non-plain:${ctorName}>`,
          `Oracle guard refused non-plain array prototype (${ctorName}) in ${context} at ${path}`,
        );
      }
      if (Object.getOwnPropertySymbols(obj).length > 0) {
        throw new OracleLeakError(
          context,
          path,
          '<symbol>',
          `Oracle guard refused symbol property on array in ${context} at ${path}`,
        );
      }
      const ownProps = Object.getOwnPropertyNames(obj);
      for (const prop of ownProps) {
        if (prop === 'length') continue;
        if (FORBIDDEN_KEYS_INTERNAL.has(prop)) {
          throw new OracleLeakError(context, `${path}.${prop}`, prop);
        }
        const idx = Number(prop);
        const isArrayIndex = Number.isInteger(idx) && idx >= 0 && idx < obj.length && String(idx) === prop;
        if (!isArrayIndex) {
          throw new OracleLeakError(
            context,
            `${path}.${prop}`,
            prop,
            `Oracle guard refused non-index array property "${prop}" in ${context} at ${path}`,
          );
        }
        const desc = Object.getOwnPropertyDescriptor(obj, prop);
        if (!desc || desc.get !== undefined || desc.set !== undefined) {
          throw new OracleLeakError(
            context,
            `${path}[${prop}]`,
            prop,
            `Oracle guard refused accessor array element [${prop}] in ${context} at ${path}`,
          );
        }
      }
      // Reject sparse arrays (holes could fall through to prototypes) and traverse descriptor values only
      for (let i = 0; i < obj.length; i++) {
        const desc = Object.getOwnPropertyDescriptor(obj, String(i));
        if (!desc) {
          throw new OracleLeakError(
            context,
            `${path}[${i}]`,
            '<sparse-hole>',
            `Oracle guard refused sparse array hole at ${path}[${i}] in ${context}`,
          );
        }
        walk(desc.value, `${path}[${i}]`);
      }
      return;
    }

    // Fail closed on Map, Set, Date, RegExp, or any object with a non-plain prototype
    if (!isPlainObject(obj)) {
      const ctorName = (obj as { constructor?: { name?: string } }).constructor?.name ?? 'non-plain';
      throw new OracleLeakError(
        context,
        path,
        `<non-plain:${ctorName}>`,
        `Oracle guard refused non-plain object (${ctorName}) in ${context} at ${path}`,
      );
    }

    // Reject symbol-keyed hidden properties
    if (Object.getOwnPropertySymbols(obj).length > 0) {
      throw new OracleLeakError(
        context,
        path,
        '<symbol>',
        `Oracle guard refused symbol property in ${context} at ${path}`,
      );
    }

    // Inspect ALL own property names, including non-enumerable ones
    for (const key of Object.getOwnPropertyNames(obj)) {
      if (FORBIDDEN_KEYS_INTERNAL.has(key)) {
        throw new OracleLeakError(context, `${path}.${key}`, key);
      }
      const desc = Object.getOwnPropertyDescriptor(obj, key);
      if (!desc || desc.get !== undefined || desc.set !== undefined) {
        throw new OracleLeakError(
          context,
          `${path}.${key}`,
          key,
          `Oracle guard refused accessor property "${key}" in ${context} at ${path}`,
        );
      }
      walk(desc.value, `${path}.${key}`);
    }
  };

  walk(value, '$');
}
