import { randomBytes, timingSafeEqual } from 'node:crypto';

import type { Request, Response } from 'express';

export const refreshCookieEnabled =
  process.env.REFRESH_COOKIE_ENABLED === 'true';

function cookie(req: Request, name: string): string | undefined {
  const raw = req.headers.cookie ?? '';
  for (const item of raw.split(';')) {
    const [key, ...parts] = item.trim().split('=');
    if (key === name) return decodeURIComponent(parts.join('='));
  }
  return undefined;
}

/**
 * The web app and API are served from different sites in production
 * (e.g. ekasi-pay-web.onrender.com vs ekasi-pay-api.onrender.com, and
 * onrender.com is a public suffix), so the refresh cookie must be
 * `SameSite=None; Secure` or browsers will never send it on the cross-site
 * fetch. `__Host-` additionally requires `Path=/` (no Domain attribute).
 * CSRF protection is the double-submit `ekasi_csrf` cookie vs the
 * `X-CSRF-Token` header; the token is also returned in auth JSON payloads
 * because cross-site JS cannot read another origin's cookies.
 */
const REFRESH_COOKIE_ATTRS = 'Path=/; HttpOnly; Secure; SameSite=None';
const CSRF_COOKIE_ATTRS = 'Path=/; Secure; SameSite=None';

export function setRefreshCookie(
  res: Response,
  refreshToken: string,
): { refreshToken: string | undefined; csrfToken: string | undefined } {
  if (!refreshCookieEnabled) return { refreshToken, csrfToken: undefined };
  const csrf = randomBytes(24).toString('base64url');
  res.append(
    'Set-Cookie',
    `__Host-ekasi_refresh=${encodeURIComponent(refreshToken)}; ${REFRESH_COOKIE_ATTRS}; Max-Age=604800`,
  );
  res.append(
    'Set-Cookie',
    `ekasi_csrf=${csrf}; ${CSRF_COOKIE_ATTRS}; Max-Age=604800`,
  );
  return { refreshToken: undefined, csrfToken: csrf };
}

export function refreshFromRequest(req: Request): string | undefined {
  const bodyToken =
    typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined;
  if (bodyToken) {
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.BEARER_REFRESH_COMPATIBILITY !== 'true'
    ) return undefined;
    return bodyToken;
  }
  return cookie(req, '__Host-ekasi_refresh');
}

export function verifyCsrfForCookieRefresh(req: Request): boolean {
  if (!cookie(req, '__Host-ekasi_refresh')) return true;
  const cookieValue = cookie(req, 'ekasi_csrf') ?? '';
  const headerValue =
    typeof req.headers['x-csrf-token'] === 'string' ? req.headers['x-csrf-token'] : '';
  if (!cookieValue || cookieValue.length !== headerValue.length) return false;
  return timingSafeEqual(Buffer.from(cookieValue), Buffer.from(headerValue));
}

export function clearRefreshCookie(res: Response): void {
  res.append('Set-Cookie', `__Host-ekasi_refresh=; ${REFRESH_COOKIE_ATTRS}; Max-Age=0`);
  res.append('Set-Cookie', `ekasi_csrf=; ${CSRF_COOKIE_ATTRS}; Max-Age=0`);
}
