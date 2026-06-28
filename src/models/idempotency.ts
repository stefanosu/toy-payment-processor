export interface IdempotencyRecord {
  key: string;
  /** SHA-256 of method + path + serialised request body */
  requestFingerprint: string;
  responseStatus: number;
  responseBody: unknown;
  createdAt: string;
}
