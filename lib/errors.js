// An error with an HTTP status. Throw one anywhere and the error handler
// turns it into a JSON response.
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const notFound = (what = "That") => new ApiError(404, `${what} does not exist`);

// "12" is an id. "12abc", "1.5" and "-1" are not.
export function toId(value, what) {
  if (!/^\d{1,9}$/.test(String(value)) || Number(value) < 1) throw notFound(what);
  return Number(value);
}
