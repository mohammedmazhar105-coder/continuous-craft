// Click-to-chat helpers shared by the server and the browser.
// No WhatsApp API is used: these helpers only build public wa.me links.

import { normalizeIndianMobile } from './validation.js';

export const WHATSAPP_ORIGIN = 'https://wa.me';

/**
 * Build a wa.me click-to-chat link from an Indian mobile number.
 *
 * The number is normalised to its canonical 10 digits and prefixed with the
 * country code 91. Returns null when the value is not a valid mobile number so
 * callers can hide the action instead of rendering a broken link.
 */
export function whatsAppLink(phone, message = '') {
  const mobile = normalizeIndianMobile(phone);
  if (!mobile) return null;
  const text = typeof message === 'string' ? message.trim() : '';
  const query = text ? `?text=${encodeURIComponent(text)}` : '';
  return `${WHATSAPP_ORIGIN}/91${mobile}${query}`;
}
