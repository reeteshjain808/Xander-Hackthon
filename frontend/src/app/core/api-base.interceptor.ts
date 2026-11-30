import { PlatformLocation } from '@angular/common';
import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

/**
 * Services call the API as "/api/…". When the app is hosted under a sub-path (e.g. an IIS application at
 * https://host/Reportinsights/), the server writes that path into <base href>; this prefixes API calls with it so they
 * reach /Reportinsights/api/… instead of the site root. At the root (base href "/") URLs are unchanged.
 */
export const apiBaseInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) return next(req);
  const base = (inject(PlatformLocation).getBaseHrefFromDOM() || '/').replace(/\/+$/, '');
  return next(base ? req.clone({ url: base + req.url }) : req);
};
