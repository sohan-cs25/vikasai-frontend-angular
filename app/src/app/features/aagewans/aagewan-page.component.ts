import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';

import type { AagewanResponse } from '../../api/generated/models/aagewan-response';
import { ApiError, asApiError } from '../../core/api-error';
import type { HasUnsavedChanges } from '../../core/leave-guard';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { PageHeadingService } from '../../ui/page-heading.service';
import { PhoneComponent } from '../../ui/phone.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { AagewanFormDialogComponent, type AagewanFormData } from './aagewan-form.dialog';
import { AagewansData, SWITCH_OFF_WARNING } from './aagewans.data';
import { CoveragePanelComponent } from './coverage-panel.component';
import { SignInCodeDialogComponent } from './sign-in-code.dialog';

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly aagewan: AagewanResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * An Aagewan (`/aagewans/:id`, `aagewans.manage`): name, phone as returned, status and
 * whether she is a District Incharge (FE-AGW-5); change her name, switch her off (asked
 * first: her open cases stay with her) or on; her villages (FE-AGW-6); [Give sign-in
 * code] (FE-AGW-7). The contract has no `GET /aagewans/{id}`, so she is found in the list.
 */
@Component({
  selector: 'app-aagewan-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    CoveragePanelComponent,
    PhoneComponent,
    ScreenStateComponent,
  ],
  template: `
    <a class="back" routerLink="/aagewans"><span aria-hidden="true">←</span> Aagewans</a>
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the Aagewan…"
      errorText="Could not load this Aagewan."
      [error]="error()"
      listLink="/aagewans"
      listLabel="Aagewans"
      (retry)="reload()"
    >
      @if (aagewan(); as a) {
        <div class="summary">
          <span>
            @if (a.phone_e164) {
              <app-phone [value]="a.phone_e164" />
            }
            · {{ a.active ? 'Active' : 'Switched off' }}
            @if (a.is_incharge) {
              · District Incharge
            }
          </span>
          <span class="spacer"></span>
          <div class="actions" role="group" aria-label="Aagewan actions">
            @if (a.active) {
              <button mat-stroked-button type="button" (click)="giveCode(a)">
                Give sign-in code
              </button>
            }
            <button mat-stroked-button type="button" [disabled]="busy()" (click)="rename(a)">
              Change name
            </button>
            <button
              mat-stroked-button
              type="button"
              [disabled]="busy()"
              (click)="a.active ? switchOff(a) : switchOn(a)"
            >
              {{ a.active ? 'Switch off' : 'Switch on' }}
            </button>
          </div>
        </div>
        @if (notice(); as text) {
          <p class="notice" role="status">ⓘ {{ text }}</p>
        }
        @if (actionError(); as text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
        <app-coverage-panel [aagewanId]="a.id" />
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .summary {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
      margin-bottom: var(--app-space-3);
    }
    .spacer {
      flex: 1;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class AagewanPageComponent implements HasUnsavedChanges {
  readonly #data = inject(AagewansData);
  readonly #dialog = inject(MatDialog);
  readonly #dialogs = inject(DialogsService);
  readonly #setHeading = inject(PageHeadingService).use();

  readonly #id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('id') ?? '')), {
    requireSync: true,
  });
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  private readonly coverage = viewChild(CoveragePanelComponent);

  readonly aagewan = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.aagewan : null;
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    if (s.error.status === 404) return 'not-found';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });

  constructor() {
    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.one(id).pipe(
            map((aagewan): PageState =>
              aagewan
                ? { kind: 'ready', aagewan }
                : {
                    kind: 'error',
                    error: new ApiError(404, 'not_found', 'Aagewan not found.', [], null, null),
                  },
            ),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#show(state));
  }

  #show(state: PageState): void {
    this.#state.set(state);
    if (state.kind === 'ready') this.#setHeading(state.aagewan.display_name);
  }

  hasUnsavedChanges(): boolean {
    return !!this.coverage()?.dirty();
  }

  reload(): void {
    this.notice.set(null);
    this.#reload.update((n) => n + 1);
  }

  giveCode(aagewan: AagewanResponse): void {
    this.#dialog.open(SignInCodeDialogComponent, {
      data: { aagewan },
      autoFocus: 'first-tabbable',
      width: '480px',
    });
  }

  rename(aagewan: AagewanResponse): void {
    this.notice.set(null);
    this.#dialog
      .open<AagewanFormDialogComponent, AagewanFormData, AagewanResponse | undefined>(
        AagewanFormDialogComponent,
        { data: { mode: 'rename', aagewan }, autoFocus: 'first-tabbable' },
      )
      .afterClosed()
      .subscribe((saved) => {
        if (!saved) return;
        this.#show({ kind: 'ready', aagewan: saved });
        this.notice.set('Saved.');
      });
  }

  /** FE-AGW-5: asked first; her open cases stay with her. */
  async switchOff(aagewan: AagewanResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    this.actionError.set(null);
    try {
      const outcome = await this.#dialogs.confirm({
        title: `Switch off ${aagewan.display_name}?`,
        message: `${SWITCH_OFF_WARNING} She is signed out at once.`,
        confirmLabel: 'Switch off',
        cancelLabel: 'Keep her on',
        item: 'Aagewan',
        action: () => this.#data.update(aagewan.id, { active: false }),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.#show({ kind: 'ready', aagewan: outcome.result });
        this.notice.set('She is switched off.');
      }
    } finally {
      this.busy.set(false);
    }
  }

  async switchOn(aagewan: AagewanResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    this.actionError.set(null);
    this.#data.update(aagewan.id, { active: true }).subscribe({
      next: (updated) => {
        this.#show({ kind: 'ready', aagewan: updated });
        this.notice.set('She is switched on.');
        this.busy.set(false);
      },
      error: (failure: unknown) => {
        this.actionError.set(asApiError(failure).message);
        this.busy.set(false);
      },
    });
  }
}
