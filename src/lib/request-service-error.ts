export class RequestServiceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "RequestServiceError";
  }
}
