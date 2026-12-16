import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { catchError, map, of, startWith, switchMap } from 'rxjs';

import type { RuleVersionResponse } from '../../api/generated/models/rule-version-response';
import { formatDateTime } from '../../core/formatters';
import { StaffNamesService } from '../../core/staff-names.service';
import { NotificationsData } from './notifications.data';
import { INCLUDES_NON_MEMBERS } from '../../ui/send-setup/who-can-receive.component';

type VersionsState =
  | { kind: 'loading' }
  | { kind: 'ready'; versions: readonly RuleVersionResponse[] }
  | { kind: 'error' };

/**
 * Versions of a rule (FE-NTF-8): newest first, with who made each and when (names per
 * FE-WTH-25); any version can be opened read-only.
 */
@Component({
  selector: 'app-versions-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  template: `
    <section aria-labelledby="versions-heading">
      <h2 id="versions-heading">Versions</h2>
      @switch (state().kind) {
        @case ('loading') {
          <p role="status">Loading versions…</p>
        }
        @case ('error') {
          <p class="problem" role="alert">
            Could not load the versions.
            <button mat-button type="button" (click)="reload()">Try again</button>
          </p>
        }
        @case ('ready') {
          <ul class="versions">
            @for (v of versions(); track v.id) {
              <li>
                <span class="number">Version {{ v.version_no }}</span>
                @if (v.id === currentId()) {
                  <span class="current">(current)</span>
                }
                <span class="meta"
                  >· {{ when(v.created_at) }} by {{ staff.nameOf(v.created_by)() }}</span
                >
                <!-- FE-NTF-16: per version (AC-FE-NTF-12). -->
                @if (v.include_unverified) {
                  <span class="non-members">· {{ includesNonMembers }}</span>
                }
                @if (v.id === viewingId()) {
                  <span class="viewing">Shown</span>
                } @else {
                  <button
                    mat-button
                    type="button"
                    [attr.aria-label]="'View version ' + v.version_no"
                    (click)="view.emit(v)"
                  >
                    View
                  </button>
                }
              </li>
            }
          </ul>
        }
      }
    </section>
  `,
  styles: `
    .non-members {
      font-weight: 500;
    }
    h2 {
      font-size: 1rem;
      margin: 0 0 var(--app-space-2);
    }
    .versions {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-1);
    }
    .number {
      font-weight: 500;
    }
    .meta,
    .viewing {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class VersionsPanelComponent {
  readonly includesNonMembers = INCLUDES_NON_MEMBERS;
  readonly #data = inject(NotificationsData);
  readonly staff = inject(StaffNamesService);

  readonly ruleId = input.required<string>();
  readonly currentId = input.required<string>();
  /** The version shown read-only, if any. */
  readonly viewingId = input<string | null>(null);
  readonly view = output<RuleVersionResponse>();

  readonly #reload = signal(0);
  readonly state = signal<VersionsState>({ kind: 'loading' });
  readonly versions = signal<readonly RuleVersionResponse[]>([]);

  constructor() {
    // Loads again when the rule gets a new current version (after a save).
    toObservable(computed(() => ({ current: this.currentId(), n: this.#reload() })))
      .pipe(
        switchMap(() =>
          this.#data.versions(this.ruleId()).pipe(
            map((versions): VersionsState => ({ kind: 'ready', versions })),
            catchError(() => of<VersionsState>({ kind: 'error' })),
            startWith<VersionsState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        this.state.set(state);
        if (state.kind === 'ready') {
          this.versions.set([...state.versions].sort((a, b) => b.version_no - a.version_no));
        }
      });
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }
}
