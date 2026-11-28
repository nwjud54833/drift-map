export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly headers?: Record<string, string>;

  constructor(message: string, status: number, code: string, headers?: Record<string, string>) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

export class BadRequestError extends AppError {
  constructor(message = "Invalid request.", code = "bad_request") {
    super(message, 400, code);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Sign in is required.", code = "unauthorized") {
    super(message, 401, code);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission for this action.", code = "forbidden") {
    super(message, 403, code);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found.", code = "not_found") {
    super(message, 404, code);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Request conflicts with current resource state.", code = "conflict") {
    super(message, 409, code);
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = "Request body is too large.", code = "payload_too_large") {
    super(message, 413, code);
  }
}

export class UnsupportedMediaTypeError extends AppError {
  constructor(message = "Content-Type must be application/json.", code = "unsupported_media_type") {
    super(message, 415, code);
  }
}

export class UnprocessableError extends AppError {
  constructor(message = "Unable to process the provided contract.", code = "unprocessable_entity") {
    super(message, 422, code);
  }
}

export class RateLimitError extends AppError {
  constructor(retryAfter: number, message = "Too many requests. Try again later.") {
    super(message, 429, "rate_limited", { "Retry-After": String(Math.max(1, retryAfter)) });
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "Service is temporarily unavailable.", code = "service_unavailable") {
    super(message, 503, code);
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
