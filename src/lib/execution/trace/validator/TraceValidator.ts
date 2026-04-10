// ============================================================
// Phoenix Trace Validator — Main Validator
//
// Pipeline-based trace validation engine.
// Applies rules in order, collects errors and warnings.
//
// Rule execution order matters:
//   1. Integrity     → reject malformed events first
//   2. Ordering      → verify sequence/timestamp order
//   3. Completeness  → check critical events present
//   4. Outcome       → validate outcome structure
//   5. Authority     → verify mutation authority
//   6. Lifecycle     → check state machine transitions
//   7. Invariant     → verify formal invariants (I1-I15)
//
// Reference: docs/phoenix-execution-trace-spec.md
//            docs/phoenix-invariants.md
//            docs/phoenix-architecture-fitness-functions.md
// ============================================================

import type {
  TraceEvent,
  TraceValidationResult,
  TraceRule,
} from "./types";

import { orderingRule } from "./rules/ordering.rule";
import { completenessRule } from "./rules/completeness.rule";
import { outcomeRule } from "./rules/outcome.rule";
import { authorityRule } from "./rules/authority.rule";
import { lifecycleRule } from "./rules/lifecycle.rule";
import { invariantRule } from "./rules/invariant.rule";
import { integrityRule } from "./rules/integrity.rule";

/**
 * TraceValidator — structural proof engine for execution traces.
 *
 * Validates that a trace conforms to:
 *   - Trace Spec (docs/phoenix-execution-trace-spec.md)
 *   - Invariant Catalog (docs/phoenix-invariants.md)
 *   - Failure Model (docs/phoenix-failure-model.md)
 *
 * Design rules:
 *   - NEVER knows about Brain, Tools, Memory, or concrete Policies
 *   - Validates structure, ordering, completeness, invariants only
 *   - Each rule is a pure function (trace → errors)
 *
 * @example
 * ```ts
 * const validator = new TraceValidator();
 * const result = validator.validate(executionTrace);
 *
 * if (!result.valid) {
 *   console.error(`Trace invalid: ${result.errors.length} violations`);
 *   for (const error of result.errors) {
 *     console.error(`  [${error.code}] ${error.message}`);
 *   }
 * }
 * ```
 */
export class TraceValidator {
  /** Ordered list of validation rules (order matters) */
  private rules: TraceRule[];

  /**
   * Create a new TraceValidator with default rules.
   *
   * Rules execute in this order:
   *   1. integrity     — reject malformed events first (fast fail)
   *   2. ordering      — verify sequence/timestamp monotonicity
   *   3. completeness  — check critical events present
   *   4. outcome       — validate outcome action/authority
   *   5. authority     — verify only engine mutates state
   *   6. lifecycle     — check state machine transitions
   *   7. invariant     — verify formal invariants I1-I15
   */
  constructor() {
    this.rules = [
      integrityRule,
      orderingRule,
      completenessRule,
      outcomeRule,
      authorityRule,
      lifecycleRule,
      invariantRule,
    ];
  }

  /**
   * Validate a trace against all rules.
   *
   * Returns a comprehensive result with:
   *   - valid: boolean (true if zero errors)
   *   - errors: array of structural violations
   *   - warnings: array of non-fatal issues
   *   - stats: event/outcome/violation counts
   *
   * @param trace - Array of trace events to validate
   * @returns Validation result with errors, warnings, and stats
   */
  validate(trace: TraceEvent[]): TraceValidationResult {
    const errors: TraceValidationResult["errors"] = [];
    const warnings: TraceValidationResult["warnings"] = [];

    for (const rule of this.rules) {
      const result = rule(trace);
      errors.push(...result.errors);
      if (result.warnings) {
        warnings.push(...result.warnings);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      stats: {
        events: trace.length,
        outcomes: trace.filter((e) => e.type === "execution.outcome").length,
        violations: errors.length,
      },
    };
  }

  /**
   * Register an additional validation rule.
   *
   * Rules are appended after built-in rules.
   * Custom rules must follow the TraceRule interface.
   *
   * @param rule - A validation rule function
   */
  addRule(rule: TraceRule): void {
    this.rules.push(rule);
  }

  /**
   * Get the list of registered rules (for introspection).
   *
   * @returns Copy of the current rule list
   */
  getRules(): TraceRule[] {
    return [...this.rules];
  }
}
