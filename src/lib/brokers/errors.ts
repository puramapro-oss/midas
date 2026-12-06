// =============================================================================
// MIDAS — Broker connectors: typed error taxonomy
// Never embeds raw exchange payloads (may contain echoed credentials).
// =============================================================================

export class BrokerError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = 'BrokerError';
    this.code = code;
    this.retryable = retryable;
  }
}

export class BrokerValidationError extends BrokerError {
  constructor(message: string) {
    super('BROKER_VALIDATION', message, false);
    this.name = 'BrokerValidationError';
  }
}

export class BrokerAuthError extends BrokerError {
  constructor(message = 'Broker credentials rejected') {
    super('BROKER_AUTH', message, false);
    this.name = 'BrokerAuthError';
  }
}

export class BrokerConnectionError extends BrokerError {
  constructor(message = 'Broker connection unavailable') {
    super('BROKER_CONNECTION', message, true);
    this.name = 'BrokerConnectionError';
  }
}

export class BrokerTimeoutError extends BrokerError {
  constructor(message = 'Broker call timed out') {
    super('BROKER_TIMEOUT', message, true);
    this.name = 'BrokerTimeoutError';
  }
}

export class BrokerRateLimitError extends BrokerError {
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number, message = 'Broker rate limit exceeded') {
    super('BROKER_RATE_LIMIT', message, true);
    this.name = 'BrokerRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

export class DuplicateOrderError extends BrokerError {
  readonly clientOrderId: string;

  constructor(clientOrderId: string) {
    super('BROKER_DUPLICATE_ORDER', `Duplicate clientOrderId: ${clientOrderId}`, false);
    this.name = 'DuplicateOrderError';
    this.clientOrderId = clientOrderId;
  }
}

export class BrokerPrecisionError extends BrokerError {
  constructor(message: string) {
    super('BROKER_PRECISION', message, false);
    this.name = 'BrokerPrecisionError';
  }
}

export class PropFirmRuleViolationError extends BrokerError {
  readonly rule: string;

  constructor(rule: string, message: string) {
    super('PROP_FIRM_RULE_VIOLATION', message, false);
    this.name = 'PropFirmRuleViolationError';
    this.rule = rule;
  }
}
