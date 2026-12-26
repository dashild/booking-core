export class BookingError extends Error {
  constructor(
    message: string,
    readonly kind: "invalid" | "unavailable" | "conflict",
  ) {
    super(message);
    this.name = "BookingError";
  }
}
