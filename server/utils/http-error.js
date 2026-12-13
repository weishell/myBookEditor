// 统一的 HTTP 错误：service 层只管抛，controller 不用 try/catch，最后交给 errorHandler
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    /** 额外字段（如 409 时的 currentUpdatedAt），会原样并入错误响应 */
    this.details = details;
  }
}

export const badRequest = (msg) => new HttpError(400, msg);
export const notFound = (msg) => new HttpError(404, msg);
export const conflict = (msg, details) => new HttpError(409, msg, details);
export const tooLarge = (msg) => new HttpError(413, msg);
