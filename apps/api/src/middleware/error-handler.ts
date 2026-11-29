import { ERROR_CODES } from '@mylab/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { errorBody, HttpError } from '../http/errors';

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json(errorBody(ERROR_CODES.NOT_FOUND, 'Not found'));
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json(errorBody(err.code, err.message, err.details));
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json(
      errorBody(
        ERROR_CODES.VALIDATION_ERROR,
        'Invalid request',
        err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      ),
    );
    return;
  }

  // body-parser errors (malformed JSON, payload too large) carry a 4xx status.
  const status = typeof err?.status === 'number' ? err.status : 500;
  if (status >= 400 && status < 500) {
    res.status(status).json(errorBody(ERROR_CODES.VALIDATION_ERROR, 'Invalid request body'));
    return;
  }

  console.error(err);
  res.status(500).json(errorBody(ERROR_CODES.INTERNAL_ERROR, 'Internal server error'));
};
