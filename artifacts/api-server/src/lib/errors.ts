/** A failure whose message is safe and useful to show to the person. */
export class UserFacingError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "UserFacingError";
  }
}

/** A failure that may go away by itself, so the job should be tried again. */
export class TransientError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "TransientError";
  }
}
