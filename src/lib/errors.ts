export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    statusCode: number,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("VALIDATION_ERROR", message, 400, details);
  }
}

export class AuthenticationError extends AppError {
  constructor(message = "Authentication required", code = "UNAUTHENTICATED") {
    super(code, message, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = "You do not have permission to perform this action",
    code = "FORBIDDEN",
    details?: Record<string, unknown>
  ) {
    super(code, message, 403, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found", details?: Record<string, unknown>) {
    super("NOT_FOUND", message, 404, details);
  }
}

export class InvalidStateTransitionError extends AppError {
  constructor(
    fromState: string,
    event: string,
    reason?: string,
    details?: Record<string, unknown>
  ) {
    super(
      "INVALID_STATE_TRANSITION",
      reason ?? `Cannot apply event "${event}" from state "${fromState}"`,
      409,
      { fromState, event, ...details }
    );
  }
}

export class VersionConflictError extends AppError {
  constructor(entity: string, expectedVersion: number) {
    super(
      "VERSION_CONFLICT",
      `${entity} was modified concurrently (expected version ${expectedVersion})`,
      409,
      { entity, expectedVersion }
    );
  }
}

export class IdempotencyConflictError extends AppError {
  constructor(idempotencyKey: string, message?: string) {
    super(
      "IDEMPOTENCY_CONFLICT",
      message ??
        `Idempotency key "${idempotencyKey}" was already used with a different payload`,
      409,
      { idempotencyKey }
    );
  }
}

export class BusinessRuleError extends AppError {
  constructor(
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(code, message, 422, details);
  }
}

export class LedgerInvariantError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super("LEDGER_INVARIANT_VIOLATION", message, 422, details);
  }
}

export class InsufficientEscrowError extends AppError {
  constructor(
    accountCode: string,
    availableCents: number,
    requestedCents: number
  ) {
    super(
      "INSUFFICIENT_ESCROW_BALANCE",
      `Account ${accountCode} has ${availableCents} cents available, cannot debit ${requestedCents} cents`,
      422,
      { accountCode, availableCents, requestedCents }
    );
  }
}
