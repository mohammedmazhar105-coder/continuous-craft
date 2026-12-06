// Shared validation rules used by both the server and the browser.
// Keep this module dependency-free so it can be imported by Node and Vite.

export const PHONE_ERROR = 'Enter a valid 10-digit mobile number';
export const UPI_ERROR = 'Enter a valid UPI ID such as name@bank';
export const UDYAM_ERROR = 'Enter a valid Udyam number';
export const PINCODE_ERROR = 'Enter a valid 6-digit PIN code';
export const EMAIL_ERROR = 'Enter a valid email address';

const INDIAN_MOBILE = /^[6-9]\d{9}$/;
const PHONE_CHARACTERS = /^[0-9+()\-\s]+$/;
const UPI_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;
const UDYAM_NUMBER = /^UDYAM-[A-Za-z0-9]{2,}(?:-[A-Za-z0-9]{1,})*$/i;
const PINCODE = /^[1-9]\d{5}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Return the canonical 10-digit Indian mobile number, or null when the value
 * is not valid. Spaces, dashes and brackets are ignored, and a leading 0, 91
 * or +91 is removed. Letters and other characters are rejected rather than
 * silently stripped.
 */
export function normalizeIndianMobile(value) {
  const raw = text(value);
  if (!raw || !PHONE_CHARACTERS.test(raw)) return null;

  let digits = raw.replace(/[\s()\-]/g, '');
  if (digits.startsWith('+')) {
    if (!digits.startsWith('+91')) return null;
    digits = digits.slice(3);
  }
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);

  return INDIAN_MOBILE.test(digits) ? digits : null;
}

export function isValidIndianMobile(value) {
  return normalizeIndianMobile(value) !== null;
}

export function validateIndianMobile(value, { required = true } = {}) {
  const raw = text(value);
  if (!raw) return required ? PHONE_ERROR : '';
  return isValidIndianMobile(raw) ? '' : PHONE_ERROR;
}

export function validateUpiId(value, { required = true } = {}) {
  const raw = text(value);
  if (!raw) return required ? UPI_ERROR : '';
  return UPI_ID.test(raw) ? '' : UPI_ERROR;
}

export function validateUdyamNumber(value, { required = false } = {}) {
  const raw = text(value);
  if (!raw) return required ? UDYAM_ERROR : '';
  return UDYAM_NUMBER.test(raw) ? '' : UDYAM_ERROR;
}

export function validatePincode(value, { required = true } = {}) {
  const raw = text(value);
  if (!raw) return required ? PINCODE_ERROR : '';
  return PINCODE.test(raw) ? '' : PINCODE_ERROR;
}

export function validateEmail(value, { required = true } = {}) {
  const raw = text(value);
  if (!raw) return required ? EMAIL_ERROR : '';
  if (raw.length > 254) return EMAIL_ERROR;
  return EMAIL.test(raw) ? '' : EMAIL_ERROR;
}
