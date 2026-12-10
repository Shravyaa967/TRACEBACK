import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { ZodError, type ZodType } from 'zod';
import { AppError, isAppError, serverError, validationFailed } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';

/** Wrap an async route handler so rejections reach the error middleware. */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

/** Standard success envelope: { ok:true, data } */
export const ok = (res: Response, data: unknown, status = 200): Response =>
  res.status(status).json({ ok: true, data });

export const created = (res: Response, data: unknown): Response => ok(res, data, 201);

/** Standard error envelope: { ok:false, error:{ code, message, details? } } */
export const fail = (res: Response, error: AppError): Response =>
  res.status(error.status).json({
    ok: false,
    error: {
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    },
  });

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, 'NOT_FOUND', 'No route matched this request.'));
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (res.headersSent) return;

  let appError: AppError;
  if (isAppError(err)) {
    appError = err;
  } else if (err instanceof ZodError) {
    appError = validationFailed(formatZod(err));
  } else if (isBodyParserError(err)) {
    appError =
      err.type === 'entity.too.large'
        ? new AppError(413, 'PAYLOAD_TOO_LARGE', 'That request body is larger than the 1 MB limit.')
        : new AppError(400, 'MALFORMED_JSON', 'The request body is not valid JSON.');
  } else if (err instanceof Error && err.name === 'MulterError') {
    const msg = err.message.includes('size') ? 'That file is larger than the 5 MB limit.' : 'File upload failed.';
    appError = new AppError(400, 'UPLOAD_ERROR', msg);
  } else {
    const message = err instanceof Error ? err.message : String(err);
    // Record the real cause server-side even though the client-facing text is
    // masked in production — otherwise a 500 is impossible to diagnose from
    // the logs alone.
    logger.error('unhandled error', {
      path: req.originalUrl,
      cause: message,
      ...(err instanceof Error && err.stack
        ? { stack: err.stack.split('\n').slice(0, 6).join('\n') }
        : {}),
    });
    appError = serverError(
      env.NODE_ENV === 'production' ? 'Something went wrong on our side. Please try again.' : message,
    );
  }

  const meta = {
    method: req.method,
    path: req.originalUrl,
    status: appError.status,
    code: appError.code,
    message: appError.message,
  };
  if (appError.status >= 500) logger.error('request failed', meta);
  else logger.warn('request rejected', meta);

  fail(res, appError);
}

function formatZod(err: ZodError): Array<{ path: string; message: string }> {
  return err.issues.map((i) => ({ path: i.path.join('.') || '(root)', message: i.message }));
}

/**
 * body-parser / express.json failures arrive as plain `SyntaxError`s carrying
 * `type` and `status`. They are client mistakes, never server faults, so they
 * must not be reported as 500s.
 */
interface BodyParserError extends SyntaxError {
  type?: string;
  status?: number;
  statusCode?: number;
}

function isBodyParserError(err: unknown): err is BodyParserError {
  if (!(err instanceof SyntaxError)) return false;
  const e = err as BodyParserError;
  return typeof e.type === 'string' && e.type.startsWith('entity.');
}

/** Parse with a Zod schema; throws a 422 AppError with field-level details. */
export function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw validationFailed(formatZod(result.error));
  return result.data;
}

/**
 * Read a single-segment path parameter as a string.
 * Express 5 types `req.params.x` as `string | string[] | undefined`; route
 * handlers always want one plain string, and a missing param should fail as an
 * empty string that the route's own validation rejects.
 */
export const pathParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
