import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';

import { environment } from '../environments/environment';
import { provideApiConfiguration } from './api/generated/api-configuration';
import { appInterceptors } from './api/interceptors';
import { routes } from './app.routes';
import { SessionService } from './core/session.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withInterceptors(appInterceptors)),
    provideApiConfiguration(environment.apiBaseUrl),
    // Session start (FE-FND-2): one refresh restores the session before any route opens.
    provideAppInitializer(() => inject(SessionService).start()),
  ],
};
