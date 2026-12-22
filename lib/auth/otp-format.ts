/** Digits an emailed code may have. Client-safe (no imports). See lib/auth/otp.ts. */
export const OTP_MIN = 6;
export const OTP_MAX = 8;
export const OTP_INPUT_PATTERN = `\\d{${OTP_MIN},${OTP_MAX}}`;
