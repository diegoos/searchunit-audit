import type { CheckStatus } from '../lib/output';

export type { CheckStatus };

export const STATUS_WEIGHT: Record<CheckStatus, number> = { pass: 1, warn: 0.5, fail: 0 };

/** Maps a 0–100 score to pass/warn/fail using the standard 80/50 thresholds. */
export function scoreToCheckStatus(score: number): CheckStatus {
  if (score >= 80) {
    return 'pass';
  }

  if (score >= 50) {
    return 'warn';
  }

  return 'fail';
}

/** Weighted average of pass/warn/fail checks as a 0–100 score. `info` rows are ignored. Empty input is 0. */
export function statusWeightedScore(checks: readonly { status: CheckStatus | 'info' }[]): number {
  const scored = checks.filter(
    (check): check is { status: CheckStatus } => check.status !== 'info',
  );

  if (scored.length === 0) {
    return 0;
  }

  const sum = scored.reduce((total, check) => total + STATUS_WEIGHT[check.status], 0);

  return Math.round((sum / scored.length) * 100);
}

/** One deterministic value behind a check. Site text in it stays untrusted. */
export type CheckDataValue =
  | string
  | number
  | boolean
  | null
  | string[]
  | number[]
  | Record<string, unknown>
  | Record<string, unknown>[];

/** Values behind a check, under camelCase keys. A finding built from the check copies them. */
export type CheckData = Record<string, CheckDataValue>;

export interface Check {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  value?: string;
  /** Stable dotted code of the condition. A finding built from the check copies it. */
  code?: string;
  data?: CheckData;
}
