import { z } from "zod";
import { OTP_MAX, OTP_MIN } from "./otp-format";

export { OTP_INPUT_PATTERN, OTP_MAX, OTP_MIN } from "./otp-format";

/**
 * The emailed sign-in / sign-up / reset code. The project's "Email OTP length" setting decides how many digits the
 * email carries (6 to 10 are possible; ours was found sending 8 while the forms only took 6), so every form and action
 * accepts 6 to 8 digits and never depends on that one setting.
 */
export const OtpCode = z.string().trim().regex(new RegExp(`^\\d{${OTP_MIN},${OTP_MAX}}$`), "Enter the code from your email.");
