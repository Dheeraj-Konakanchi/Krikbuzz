/** Thrown anywhere in a request; the error handler turns it into { error, code }. */
export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function parse(schema, value) {
  const result = schema.safeParse(value ?? {});
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue.path.join('.');
  throw new HttpError(400, 'invalid_input', field ? `${field}: ${issue.message}` : issue.message);
}

export const isDuplicateKey = (error) => error?.code === 11000;
