import { PlatformLocation } from '@angular/common';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { apiBaseInterceptor } from './api-base.interceptor';

function setup(baseHref: string) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([apiBaseInterceptor])),
      provideHttpClientTesting(),
      { provide: PlatformLocation, useValue: { getBaseHrefFromDOM: () => baseHref } },
    ],
  });
  return { http: TestBed.inject(HttpClient), ctrl: TestBed.inject(HttpTestingController) };
}

describe('apiBaseInterceptor', () => {
  it('prefixes API calls with the sub-path the app is hosted under', () => {
    const { http, ctrl } = setup('/Reportinsights/');
    http.get('/api/auth/session').subscribe();
    ctrl.expectOne('/Reportinsights/api/auth/session').flush({});
    ctrl.verify();
  });

  it('leaves URLs unchanged at the site root and for non-API requests', () => {
    const { http, ctrl } = setup('/');
    http.get('/api/reports').subscribe();
    http.get('assets/x.json').subscribe();
    ctrl.expectOne('/api/reports').flush({});
    ctrl.expectOne('assets/x.json').flush({});
    ctrl.verify();
  });
});
