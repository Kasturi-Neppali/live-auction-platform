import type { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import { z, type ZodTypeAny } from 'zod';
import { badRequest } from '../utils/errors.js';

export const objectId = z.string().refine((v) => Types.ObjectId.isValid(v) && /^[a-f\d]{24}$/i.test(v), 'Invalid id');

/** Parse with Zod and throw a uniform 400 on failure. */
export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const fields = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw badRequest(fields[0]?.message ? `Invalid input: ${fields[0].path || 'request'} - ${fields[0].message}` : 'Invalid input', { fields });
  }
  return result.data;
}

export const idParam = z.object({ id: objectId });

/** Recursively strips keys that could be interpreted as MongoDB operators ("$gt", "a.b"). */
export function stripOperators(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripOperators);
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (key.startsWith('$') || key.includes('.')) delete (value as Record<string, unknown>)[key];
      else (value as Record<string, unknown>)[key] = stripOperators((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

export function sanitizeInput(req: Request, _res: Response, next: NextFunction) {
  if (req.body) stripOperators(req.body);
  if (req.params) stripOperators(req.params);
  // Express 5 exposes req.query as a getter; mutate the parsed object in place.
  if (req.query) stripOperators(req.query);
  next();
}
