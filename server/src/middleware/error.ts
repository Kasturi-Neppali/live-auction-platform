import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.path} not found.` } });
}

/** One error shape for every failure. Stack traces are logged, never sent. */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    if (err.status >= 500) logger.warn(err.message, { code: err.code, path: req.path });
    res.status(err.status).json({ error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } });
    return;
  }
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Each image must be 5 MB or smaller.' : err.code === 'LIMIT_FILE_COUNT' ? 'Too many files.' : 'Upload failed.';
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message } });
    return;
  }
  const e = err as { type?: string; name?: string; code?: number; status?: number; message?: string; stack?: string };
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Malformed JSON body.' } });
    return;
  }
  if (e?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'VALIDATION_ERROR', message: 'Request body too large.' } });
    return;
  }
  if (e?.name === 'CastError') {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid identifier.' } });
    return;
  }
  if (e?.code === 11000) {
    res.status(409).json({ error: { code: 'CONFLICT', message: 'That record already exists.' } });
    return;
  }
  logger.error('unhandled error', { path: req.path, message: e?.message, stack: e?.stack });
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } });
}
