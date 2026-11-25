import { bootstrapApplication } from '@angular/platform-browser';

import { AppComponent } from './app/app.component';
import { appConfig } from './app/app.config';
import { redact } from './app/core/privacy';
import { startMockApi } from './app/mock-api';

startMockApi()
  .then(() => bootstrapApplication(AppComponent, appConfig))
  .catch((err: unknown) => console.error(`Bootstrap failed: ${redact(String(err))}`));
