/** A message that is safe and useful to show to the school admin as-is. */
export class UserError extends Error {
  constructor(message: string) { super(message); this.name = "UserError"; }
}
