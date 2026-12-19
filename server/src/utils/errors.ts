export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function createNotFoundError(message = 'Resource not found', code = 'NOT_FOUND') {
  return new AppError(404, code, message);
}

export function createBadRequestError(message: string, details?: unknown, code = 'BAD_REQUEST') {
  return new AppError(400, code, message, details);
}

export function createUnauthorizedError(message = 'Authentication required') {
  return new AppError(401, 'UNAUTHORIZED', message);
}

export function createForbiddenError(message = 'Insufficient permissions') {
  return new AppError(403, 'FORBIDDEN', message);
}
