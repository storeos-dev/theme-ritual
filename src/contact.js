/**
 * Shopper contact saved with the bag, so the merchant can follow up on an
 * abandoned cart. Only name, phone and email are ever sent: no address, notes
 * or payment details. Nothing is sent until a phone or email is complete.
 */

/** A complete phone number, or "" while the shopper is still typing. */
export function validPhone(value, currency) {
  const digits = String(value ?? "").trim().replace(/[\s().-]/g, "");
  // Bangladeshi mobiles have a known length, so half-typed ones never pass.
  if (currency === "BDT" && /^(?:\+?88)?01/.test(digits)) {
    return /^(?:\+?88)?01[3-9]\d{8}$/.test(digits) ? digits : "";
  }
  return /^\+?\d{8,15}$/.test(digits) ? digits : "";
}

export function validEmail(value) {
  const email = String(value ?? "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(email) ? email : "";
}

/** `{ name?, phoneNumber?, email? }`, or undefined without a way to reach them. */
export function reachableContact(contact) {
  const phoneNumber = contact?.phoneNumber || undefined;
  const email = contact?.email || undefined;
  if (!phoneNumber && !email) return undefined;
  return { name: contact.name || undefined, phoneNumber, email };
}
