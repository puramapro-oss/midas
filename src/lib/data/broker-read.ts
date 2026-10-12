import { BrokerError } from '../brokers/errors.ts';
import type { ReadResult } from './read-transport.ts';

/** Read errors keep lifecycle evidence, never provider bodies or credentials. */
export class BrokerReadError extends BrokerError {
  readonly state: ReadResult['state'];
  readonly phases: ReadResult['phases'];
  readonly status: number;
  readonly retryAfterMs: number | undefined;
  constructor(result: ReadResult) {
    super(result.status === 401 || result.status === 403 ? 'BROKER_AUTH' :
      result.reason === 'timeout' ? 'BROKER_TIMEOUT' : 'BROKER_READ',
    `Broker read ${result.state}: ${result.reason ?? 'unavailable'}`, false);
    this.state = result.state;
    this.phases = result.phases;
    this.status = result.status;
    this.retryAfterMs = result.retry_after_ms;
  }
}
export function confirmedBody(result: ReadResult): unknown {
  if (result.state !== 'confirmed') throw new BrokerReadError(result);
  return result.body;
}
