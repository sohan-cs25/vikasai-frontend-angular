import type { Type } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { render, type RenderComponentOptions } from '@testing-library/angular';

import type { UserMeResponse } from '../src/app/api/generated/models/user-me-response';
import type { UserResponse } from '../src/app/api/generated/models/user-response';
import { provideApiConfiguration } from '../src/app/api/generated/api-configuration';
import { appInterceptors } from '../src/app/api/interceptors';
import { ALL_PERMISSION_CODES, fakeMe, type PermissionCode } from './fixtures/foundation';
import { meHandler } from './msw/handlers/foundation';
import { server } from './msw/node';

export interface RenderWithAppOptions<T> extends RenderComponentOptions<T> {
  /** Permission codes the mocked `GET /api/v1/auth/me` returns (default: all of them). */
  readonly permissions?: readonly PermissionCode[];
  /** Other `/auth/me` fields, for example a role, to show that gating ignores it. */
  readonly meOverrides?: Partial<UserResponse>;
  /** The whole `/auth/me` answer, for fields beyond the user (temporary permissions). */
  readonly me?: UserMeResponse;
}

/**
 * Renders a component the way the app runs it (test-strategy.md §1): the router (pass
 * Angular Testing Library's `routes` and `initialRoute` for page flows), the
 * generated client on the app's HTTP pipeline (`appInterceptors`), and the mocked API
 * with `/auth/me` returning the given permission codes. Role variants are expressed
 * only through permission codes, never role names (constitution §4.2).
 */
export async function renderWithApp<T>(component: Type<T>, options: RenderWithAppOptions<T> = {}) {
  const {
    permissions = ALL_PERMISSION_CODES,
    meOverrides = {},
    me,
    providers = [],
    ...rest
  } = options;
  server.use(meHandler(me ?? fakeMe(permissions, meOverrides)));
  return render(component, {
    ...rest,
    providers: [
      // With `routes`, Angular Testing Library sets up the router itself.
      ...(rest.routes ? [] : [provideRouter([])]),
      provideHttpClient(withInterceptors(appInterceptors)),
      provideApiConfiguration(''),
      ...providers,
    ],
  });
}
