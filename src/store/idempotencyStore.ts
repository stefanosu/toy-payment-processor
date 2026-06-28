import { IdempotencyRecord } from '../models/idempotency';

class IdempotencyStore {
  private readonly records = new Map<string, IdempotencyRecord>();

  get(key: string): IdempotencyRecord | undefined {
    return this.records.get(key);
  }

  set(record: IdempotencyRecord): void {
    this.records.set(record.key, record);
  }

  _reset(): void {
    this.records.clear();
  }
}

export const idempotencyStore = new IdempotencyStore();
