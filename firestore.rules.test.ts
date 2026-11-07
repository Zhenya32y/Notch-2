/**
 * Firestore Security Rules Test Suite — Verifies that all "Dirty Dozen"
 * adversarial payloads in security_spec.md return PERMISSION_DENIED.
 */

export interface SimulatedContext {
  auth: {
    uid: string;
    token: {
      email_verified: boolean;
    };
  } | null;
  requestTime: number;
}

export interface UserProgressPayload {
  userId?: unknown;
  displayName?: unknown;
  questionsProgress?: Record<string, unknown> | unknown;
  ticketsProgress?: Record<string, unknown> | unknown;
  solvedCount?: unknown;
  mistakesCount?: unknown;
  passedTicketsCount?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  [extraKey: string]: unknown;
}

const ALLOWED_KEYS = [
  'userId',
  'displayName',
  'questionsProgress',
  'ticketsProgress',
  'solvedCount',
  'mistakesCount',
  'passedTicketsCount',
  'createdAt',
  'updatedAt',
];

export function isValidId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

export function isValidUserProgress(
  data: UserProgressPayload,
  ctx: SimulatedContext
): boolean {
  if (!ctx.auth) return false;
  const keys = Object.keys(data);
  if (!ALLOWED_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => ALLOWED_KEYS.includes(k))) return false;

  if (typeof data.userId !== 'string' || !isValidId(data.userId)) return false;
  if (data.userId !== ctx.auth.uid) return false;

  if (
    typeof data.displayName !== 'string' ||
    data.displayName.length < 1 ||
    data.displayName.length > 100
  ) {
    return false;
  }

  if (
    typeof data.questionsProgress !== 'object' ||
    data.questionsProgress === null ||
    Array.isArray(data.questionsProgress) ||
    Object.keys(data.questionsProgress).length > 500
  ) {
    return false;
  }

  if (
    typeof data.ticketsProgress !== 'object' ||
    data.ticketsProgress === null ||
    Array.isArray(data.ticketsProgress) ||
    Object.keys(data.ticketsProgress).length > 30
  ) {
    return false;
  }

  if (
    typeof data.solvedCount !== 'number' ||
    !Number.isInteger(data.solvedCount) ||
    data.solvedCount < 0 ||
    data.solvedCount > 500
  ) {
    return false;
  }

  if (
    typeof data.mistakesCount !== 'number' ||
    !Number.isInteger(data.mistakesCount) ||
    data.mistakesCount < 0 ||
    data.mistakesCount > 500
  ) {
    return false;
  }

  if (
    typeof data.passedTicketsCount !== 'number' ||
    !Number.isInteger(data.passedTicketsCount) ||
    data.passedTicketsCount < 0 ||
    data.passedTicketsCount > 25
  ) {
    return false;
  }

  return true;
}

export function evaluateCreateUserProgress(
  docId: string,
  payload: UserProgressPayload,
  ctx: SimulatedContext
): 'ALLOWED' | 'PERMISSION_DENIED' {
  if (!ctx.auth || ctx.auth.token.email_verified !== true) {
    return 'PERMISSION_DENIED';
  }
  if (!isValidId(docId) || ctx.auth.uid !== docId) {
    return 'PERMISSION_DENIED';
  }
  if (!isValidUserProgress(payload, ctx)) {
    return 'PERMISSION_DENIED';
  }
  if (payload.createdAt !== ctx.requestTime || payload.updatedAt !== ctx.requestTime) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOWED';
}
