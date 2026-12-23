/**
 * Typed error classes for Twiggy Genie service layer.
 *
 * These are distinct from GuardrailError (in guardrails.ts) which covers
 * business-rule violations. These cover infrastructure/resource errors.
 */

/** Thrown when a requested resource does not exist in the database. */
export class NotFoundError extends Error {
  constructor(
    public readonly resource: string,
    public readonly id: string
  ) {
    super(`${resource} not found: ${id}`);
    this.name = "NotFoundError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Thrown by createUser when the email address is already registered. */
export class EmailTakenError extends Error {
  constructor(email: string) {
    super(`Email already taken: ${email}`);
    this.name = "EmailTakenError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Thrown by previewOrder when the active cart has no items. */
export class EmptyCartError extends Error {
  constructor() {
    super("Cannot preview an empty cart");
    this.name = "EmptyCartError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Thrown by cancelOrder when the order status does not allow cancellation. */
export class CancelNotAllowedError extends Error {
  constructor(public readonly currentStatus: string) {
    super(`Cannot cancel order in status: ${currentStatus}`);
    this.name = "CancelNotAllowedError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
