import type { Type } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, type Routes } from '@angular/router';
import { render, type RenderComponentOptions } from '@testing-library/angular';

import { provideApiConfiguration } from '../src/app/api/generated/api-configuration';
import { appInterceptors } from '../src/app/api/interceptors';
import { ALL_PERMISSION_CODES, fakeMe, type PermissionCode } from './fixtures/foundation';
import { meHandler } from './msw/handlers/foundation';
import { server } from './msw/node';

export interface RenderWithAppOptions<T> extends RenderComponentOptions<T> {
  /** Permission codes the mocked `GET /api/v1/auth/me` returns (default: all of them). */
  readonly permissions?: readonly PermissionCode[];
  /** Routes for the test router (default: none). */
  readonly routes?: Routes;
}

/**
 * Renders a component the way the app runs it (test-strategy.md §1): the router, the
 * generated client on the app's HTTP pipeline (`appInterceptors`), and the mocked API
 * with `/auth/me` returning the given permission codes. Role variants are expressed
 * only through permission codes, never role names (constitution §4.2).
 */
export async function renderWithApp<T>(component: Type<T>, options: RenderWithAppOptions<T> = {}) {
  const { permissions = ALL_PERMISSION_CODES, routes = [], providers = [], ...rest } = options;
  server.use(meHandler(fakeMe(permissions)));
  return render(component, {
    ...rest,
    providers: [
      provideRouter(routes),
      provideHttpClient(withInterceptors(appInterceptors)),
      provideApiConfiguration(''),
      ...providers,
    ],
  });
}
