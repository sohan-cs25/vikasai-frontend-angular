import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import type { ApiError } from '../core/api-error';
import { ErrorBannerComponent } from './error-banner.component';
import { ForbiddenComponent } from './forbidden.component';
import { MissingResourceComponent } from './missing-resource.component';

export type ScreenStatus = 'loading' | 'empty' | 'error' | 'forbidden' | 'not-found' | 'ready';

/**
 * The four screen states plus "not found" (FE-FND-14, constitution §4.8), each with a
 * plain-English message. The page projects its content (shown when `ready`) and, for the
 * empty state, its create action with `emptyAction`, guarded by `*appCan` so it shows only
 * when permitted.
 */
@Component({
  selector: 'app-screen-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ErrorBannerComponent, ForbiddenComponent, MissingResourceComponent],
  template: `
    @switch (status()) {
      @case ('loading') {
        <div class="loading" role="status" aria-busy="true">
          <p><span aria-hidden="true">ⓘ</span> {{ loadingText() }}</p>
          @for (row of skeletonRows; track row) {
            <div class="skeleton" aria-hidden="true"></div>
          }
        </div>
      }
      @case ('empty') {
        <div class="empty">
          <p>{{ emptyText() }}</p>
          <ng-content select="[emptyAction]" />
        </div>
      }
      @case ('error') {
        @if (error(); as error) {
          <app-error-banner
            [error]="error"
            [headline]="errorText()"
            [retryAlways]="true"
            (retry)="retry.emit()"
          />
        }
      }
      @case ('forbidden') {
        <app-forbidden />
      }
      @case ('not-found') {
        <app-missing-resource [listLink]="listLink()" [listLabel]="listLabel()" />
      }
      @default {
        <ng-content />
      }
    }
  `,
  styles: `
    .skeleton {
      height: 20px;
      margin: var(--app-space-2) 0;
      border-radius: 4px;
      background: var(--app-color-info-bg);
    }
    .empty p {
      margin: 0 0 var(--app-space-3);
    }
  `,
})
export class ScreenStateComponent {
  readonly status = input.required<ScreenStatus>();
  /** For example "Loading campaigns…". */
  readonly loadingText = input('Loading…');
  /** What the screen is for, for example "No campaigns yet." */
  readonly emptyText = input('Nothing here yet.');
  /** For example "Could not load campaigns." */
  readonly errorText = input('Could not load this page.');
  readonly error = input<ApiError | null>(null);
  readonly listLink = input('/campaigns');
  readonly listLabel = input('Campaigns');
  readonly retry = output<void>();

  readonly skeletonRows = [1, 2, 3];
}
