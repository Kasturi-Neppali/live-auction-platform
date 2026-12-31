export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'TOKEN_EXPIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'BID_REJECTED'
  | 'BUSY'
  | 'PAYMENT_ERROR'
  | 'INTERNAL';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, 'VALIDATION_ERROR', message, details);
export const unauthorized = (message = 'Please sign in to continue.') => new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'You do not have permission to do that.') => new AppError(403, 'FORBIDDEN', message);
export const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found.`);
export const conflict = (message: string, details?: unknown) => new AppError(409, 'CONFLICT', message, details);

/** Machine-readable reasons a bid can be refused. The client maps these to friendly copy. */
export type BidRejectReason =
  | 'AUCTION_NOT_FOUND'
  | 'AUCTION_NOT_STARTED'
  | 'AUCTION_ENDED'
  | 'AUCTION_NOT_LIVE'
  | 'OWN_AUCTION'
  | 'ALREADY_LEADING'
  | 'BID_TOO_LOW'
  | 'MAX_TOO_LOW'
  | 'MAX_NOT_INCREASED'
  | 'NO_AUTOBID'
  | 'ACCOUNT_SUSPENDED'
  | 'IDEMPOTENCY_MISMATCH';

export class BidRejectedError extends AppError {
  constructor(
    public readonly reason: BidRejectReason,
    message: string,
    extra?: Record<string, unknown>,
  ) {
    super(reason === 'AUCTION_NOT_FOUND' ? 404 : 422, 'BID_REJECTED', message, { reason, ...extra });
  }
}
