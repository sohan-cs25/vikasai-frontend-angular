import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { MemberImportListResponse } from '../../api/generated/models/member-import-list-response';
import type { MemberImportResponse } from '../../api/generated/models/member-import-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { detailMessage, isUnknownOutcome, messageFor } from '../../core/error-messages';
import { formatDateTime } from '../../core/formatters';
import { MAY_HAVE_GONE_THROUGH } from '../../core/idempotency.service';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { StaffNamesService } from '../../core/staff-names.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import {
  ALLOWED_MEMBER_COLUMNS,
  MEMBER_FILE_RULES,
  MembersData,
  REQUIRED_MEMBER_COLUMNS,
  memberCountsText,
} from './members.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: MemberImportListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Member imports (`/members/imports`, component 09): the upload of SEWA's member file
 * (FE-MBR-4, `members.manage`; XLSX or CSV, an idempotency key tied to the file) with
 * the allowed columns, and the past imports, newest first (FE-MBR-5, `members.read`).
 * A refused file shows the backend's message under the file field; after the upload the
 * import's result page opens. The file is never read or kept by the app.
 */
@Component({
  selector: 'app-member-imports',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    CellDirective,
    DataTableComponent,
    ErrorBannerComponent,
    ScreenStateComponent,
  ],
  template: `
    <a class="back" routerLink="/members"><span aria-hidden="true">←</span> SEWA members</a>

    @if (canUpload()) {
      <section class="import" aria-labelledby="import-heading">
        <h2 id="import-heading">Import SEWA's member file</h2>
        <ul class="help">
          <li>XLSX (the first sheet is read) or UTF-8 CSV, columns in any order.</li>
          <li>
            Required:
            @for (c of required; track c; let last = $last) {
              <code>{{ c }}</code>{{ last ? '' : ', ' }}
            }
            (Member Active is Yes or No).
          </li>
          <li>
            Allowed:
            @for (c of allowed; track c; let last = $last) {
              <code>{{ c }}</code>{{ last ? '.' : ', ' }}
            }
          </li>
          <li>{{ fileRules }}</li>
        </ul>

        <label class="file">
          <span>Member file</span>
          <input
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            [attr.aria-invalid]="fileProblem() ? true : null"
            [attr.aria-describedby]="fileProblem() ? 'file-problem' : null"
            (change)="pick($event)"
          />
        </label>
        @if (fileProblem(); as text) {
          <p id="file-problem" class="problem" role="alert">{{ text }}</p>
        }
        @if (mayHaveGoneThrough()) {
          <p class="notice" role="status">ⓘ {{ mayHaveGoneThroughText }}</p>
        }
        @if (error(); as e) {
          <app-error-banner [error]="e" item="import" [canRetry]="true" (retry)="upload()" />
        }
        <div>
          <button
            mat-flat-button
            type="button"
            [disabled]="!file() || running() || waiting()"
            (click)="upload()"
          >
            Upload
          </button>
        </div>
      </section>
    }

    <section class="past" aria-labelledby="past-imports">
      <h2 id="past-imports">Past imports</h2>
      <app-screen-state
        [status]="screenStatus()"
        loadingText="Loading past imports…"
        emptyText="No member file has been imported yet."
        errorText="Could not load past imports."
        [error]="listError()"
        (retry)="reload()"
      >
        @if (response(); as page) {
          <app-data-table
            label="Past member imports"
            [rows]="page.results"
            [columns]="columns"
            [count]="page.count"
            [query]="query"
          >
            <ng-template appCell="file" let-row>
              <a class="app-text-wrap" [routerLink]="['/members/imports', row.id]">{{
                row.file_name
              }}</a>
            </ng-template>
          </app-data-table>
        }
      </app-screen-state>
    </section>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .import {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      max-width: 720px;
    }
    h2 {
      font-size: 18px;
      margin: 0;
    }
    .past {
      margin-top: var(--app-space-6);
    }
    .past h2 {
      font-size: 1rem;
      margin-bottom: var(--app-space-2);
    }
    .help {
      margin: 0;
      padding-left: var(--app-space-4);
    }
    .file {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-1);
      font-weight: 500;
    }
    .problem {
      color: var(--app-color-error);
      margin: 0;
    }
    .notice {
      margin: 0;
    }
  `,
})
export class MemberImportsComponent {
  readonly #data = inject(MembersData);
  readonly #router = inject(Router);
  readonly #permissions = inject(PermissionService);
  readonly #names = inject(StaffNamesService);

  readonly required = REQUIRED_MEMBER_COLUMNS;
  readonly allowed = ALLOWED_MEMBER_COLUMNS;
  readonly fileRules = MEMBER_FILE_RULES;
  readonly mayHaveGoneThroughText = MAY_HAVE_GONE_THROUGH;

  /** FE-MBR-4: uploading needs members.manage; the list needs members.read. */
  readonly canUpload = computed(() => this.#permissions.can('members.manage'));

  readonly file = signal<File | null>(null);
  readonly running = signal(false);
  /** `429` `Retry-After`: the upload button waits (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  readonly fileProblem = signal<string | null>(null);
  readonly error = signal<ApiError | null>(null);
  readonly mayHaveGoneThrough = computed(() => {
    this.error(); // the pending attempt is not a signal: look again after a failure
    const file = this.file();
    return file !== null && this.#data.mayHaveGoneThrough(file);
  });

  readonly query = new ListQuery();
  readonly columns: readonly DataColumn<MemberImportResponse>[] = [
    { id: 'date', header: 'Date', value: (i) => formatDateTime(i.created_at) },
    { id: 'uploader', header: 'Uploaded by', value: (i) => this.#names.nameOf(i.created_by)() },
    { id: 'file', header: 'File' },
    { id: 'status', header: 'Status', value: (i) => labelFor('import_status', i.status) },
    { id: 'counts', header: 'Rows', value: (i) => memberCountsText(i) },
  ];

  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly response = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.response : null;
  });
  readonly listError = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.response.count === 0 ? 'empty' : 'ready';
  });

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) =>
          this.#data.imports(Number(params.page) || 1, Number(params.page_size) || 50).pipe(
            map((response): ListState => ({ kind: 'ready', response })),
            catchError((error: unknown) =>
              of<ListState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<ListState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.file.set(input.files?.[0] ?? null);
    this.fileProblem.set(null);
    this.error.set(null);
  }

  async upload(): Promise<void> {
    const file = this.file();
    if (!file || this.running() || this.waiting()) return;
    this.running.set(true);
    this.error.set(null);
    this.fileProblem.set(null);
    try {
      const created = await firstValueFrom(this.#data.upload(file));
      await this.#router.navigate(['/members/imports', created.id]);
    } catch (failure) {
      this.#showFailure(asApiError(failure));
    } finally {
      this.running.set(false);
    }
  }

  /**
   * FE-MBR-4: `413` says the file is too large; a refused file (`400` with a file code
   * such as `unknown_column` or `missing_column`) shows the backend's message under the
   * file field. A failure with no answer keeps the key, so "Try again" or uploading the
   * same file sends the same import.
   */
  #showFailure(error: ApiError): void {
    this.#wait.holdFor(error);
    if (error.code === 'payload_too_large' || error.status === 413) {
      this.fileProblem.set(messageFor(error));
      return;
    }
    if (isUnknownOutcome(error) || error.status !== 400) {
      this.error.set(error);
      return;
    }
    const lines = error.details.map((d) => d.message || detailMessage(error.code, d) || d.code);
    this.fileProblem.set(lines.length ? lines.join(' ') : error.message);
  }
}
