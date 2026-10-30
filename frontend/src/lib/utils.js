import { clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs) {
  return twMerge(clsx(inputs))
}

/**
 * Only in-app paths survive as a redirect target. Anything else — protocol
 * schemes, protocol-relative `//host`, backslashes — falls back to the
 * default. Flowing into router navigate() a cross-origin value fails loudly,
 * but the guard keeps that guarantee if a future change ever assigns it to
 * window.location instead.
 */
export function safeRedirect(target, fallback = '/dashboard') {
  if (typeof target === 'string' && target.startsWith('/') && !target.startsWith('//') && !target.startsWith('/\\')) {
    return target;
  }
  return fallback;
}

/**
 * Guard for a server-supplied checkout URL: https on the payment provider's
 * host. The backend is trusted, but the cost of verifying before assigning
 * window.location is one URL parse.
 */
export function isCheckoutUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
