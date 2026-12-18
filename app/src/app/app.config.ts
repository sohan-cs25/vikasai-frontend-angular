import { DOCUMENT } from '@angular/common';
import {
  ApplicationConfig,
  ErrorHandler,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';

import { environment } from '../environments/environment';
import { provideApiConfiguration } from './api/generated/api-configuration';
import { appInterceptors } from './api/interceptors';
import { isPortalPage } from './api/interceptors/auth-urls';
import { routes } from './app.routes';
import { PrivacyErrorHandler } from './core/privacy-error-handler';
import { SessionService } from './core/session.service';
import { CasesBadgeService } from './features/cases/cases-badge.service';
import { HeldAlertsService } from './features/weather/held-alerts.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: ErrorHandler, useClass: PrivacyErrorHandler },
    provideRouter(routes),
    provideHttpClient(withInterceptors(appInterceptors)),
    provideApiConfiguration(environment.apiBaseUrl),
    // Session start (FE-FND-2): one refresh restores the session before any route opens.
    // Not on the Aagewan portal, which never touches the staff session (FE-FND-25).
    provideAppInitializer(() =>
      isPortalPage(inject(DOCUMENT).location.pathname) ? undefined : inject(SessionService).start(),
    ),
    // The held weather alerts badge and banner on every page (FE-WTH-2, FE-WTH-3), and the
    // Cases badge (FE-AGW-12); each reads only for users with its code (FE-WTH-4).
    provideAppInitializer(() => {
      inject(HeldAlertsService);
      inject(CasesBadgeService);
    }),
  ],
};
