import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, type MatDialogConfig } from '@angular/material/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, combineLatest, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { ContentDocumentResponse } from '../../api/generated/models/content-document-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { UnsavedInputService } from '../../core/unsaved-input.service';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { formatDay } from '../weather/checks';
import { AdvisoryFormComponent } from './advisory.form';
import { CaseStudiesComponent } from './case-studies.component';
import { ContentData, EXPIRED_NOTE, isExpired, type VersionSaved } from './content.data';
export { savedText } from './content.data';
import {
  DocumentSettingsDialogComponent,
  type DocumentSettingsData,
} from './document-settings.dialog';
import { FieldsFormComponent } from './fields.form';
import { SchemeFormComponent } from './scheme.form';
import { UploadVersionDialogComponent } from './upload-version.dialog';
import type { VersionFormData } from './version-form.shared';
import { openSaved } from './version-page.component';

type PageState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'ready';
      readonly document: ContentDocumentResponse;
      /** The document this one translates, when there is one. */
      readonly original: ContentDocumentResponse | null;
    }
  | { readonly kind: 'error'; readonly error: ApiError };

export const SETTINGS_SAVED = 'Expiry and area saved.';

/** FE-KNW-3: what the page says while there is no version yet. */
export const NO_VERSION = 'No version yet. Add the first version so the content can be checked.';

/**
 * A content item (`/content/:documentId`, FE-KNW-3, FE-KNW-4, `content.read`): title,
 * category, area, expiry, "Translation of" (a link) and the versions with their step,
 * each linking to its page (FE-KNW-7). [Add a version] (`content.manage`) opens the form
 * of its category, or for a Document the file upload (FE-KNW-5); the saved version's page
 * then opens with what happened (T-1303). [Change expiry or area] (`content.manage`,
 * FE-KNW-13) changes the item's expiry date or area. A scheme shows its case-study files to
 * `content.manage` (FE-KNW-16, AC-FE-KNW-7).
 */
@Component({
  selector: 'app-content-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    CaseStudiesComponent,
    ScreenStateComponent,
    StatusBadgeComponent,
  ],
  template: `
    <a class="back" routerLink="/content"><span aria-hidden="true">←</span> Content</a>
    @if (notice(); as text) {
      <p class="notice" role="status">ⓘ {{ text }}</p>
    }
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the content…"
      errorText="Could not load this content."
      [error]="error()"
      listLink="/content"
      listLabel="Content"
      (retry)="reload()"
    >
      @if (document(); as d) {
        <dl class="facts">
          <dt>Category</dt>
          <dd>{{ label('content_category', d.category) }}</dd>
          <dt>Area</dt>
          <dd>{{ d.vertical ? label('content_vertical', d.vertical) : '—' }}</dd>
          <dt>Expires</dt>
          <dd>
            @if (d.expiry_date) {
              <span [class.expired]="expired(d)">
                {{ day(d.expiry_date) }}{{ expired(d) ? ' · ' + expiredNote : '' }}
              </span>
            } @else {
              Never
            }
          </dd>
          @if (d.translation_of) {
            <dt>Translation of</dt>
            <dd>
              <a [routerLink]="['/content', d.translation_of]">{{
                original()?.title ?? 'the original'
              }}</a>
            </dd>
          }
        </dl>
        @if (canManage()) {
          <button mat-stroked-button type="button" [disabled]="busy()" (click)="changeSettings(d)">
            Change expiry or area
          </button>
        }

        <div class="head">
          <h2 id="versions-heading">Versions</h2>
          @if (canManage()) {
            <button mat-flat-button type="button" [disabled]="busy()" (click)="addVersion(d)">
              Add a version
            </button>
          }
        </div>
        @if (d.versions.length === 0) {
          <p class="meta">{{ noVersion }}</p>
        } @else {
          <table aria-labelledby="versions-heading">
            <thead>
              <tr>
                <th scope="col">Version</th>
                <th scope="col">Step</th>
                <th scope="col">Language</th>
                <th scope="col">Added</th>
              </tr>
            </thead>
            <tbody>
              @for (v of d.versions; track v.id) {
                <tr>
                  <th scope="row">
                    <a [routerLink]="['/content/versions', v.id]">v{{ v.version_no }}</a>
                  </th>
                  <td><app-status-badge kind="content_tier" [value]="v.tier" /></td>
                  <td>{{ label('content_language', v.language) }}</td>
                  <td>{{ when(v.created_at) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
        @if (d.category === 'scheme' && canManage()) {
          <app-case-studies [documentId]="d.id" />
        }
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-2);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    .facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-3);
      margin: 0 0 var(--app-space-3);
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
    .expired {
      color: var(--app-color-error);
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--app-space-2);
    }
    h2 {
      font-size: 1rem;
      margin: var(--app-space-3) 0 var(--app-space-2);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    table {
      border-collapse: collapse;
      width: 100%;
    }
    th,
    td {
      padding: var(--app-space-2) var(--app-space-3);
      border-bottom: 1px solid var(--app-color-border);
      text-align: left;
    }
    thead th,
    tbody th {
      font-weight: 500;
    }
  `,
})
export class ContentPageComponent {
  readonly #data = inject(ContentData);
  readonly #dialog = inject(MatDialog);
  readonly #router = inject(Router);
  readonly #permissions = inject(PermissionService);
  readonly #setHeading = inject(PageHeadingService).use();
  /** FE-FND-4 (T-1308): input kept for a dialog of this page reopens it once, after loading. */
  readonly #unsaved = inject(UnsavedInputService);
  #reopenChecked = false;

  readonly #id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('documentId') ?? '')),
    { initialValue: '' },
  );
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });

  readonly expiredNote = EXPIRED_NOTE;
  readonly noVersion = NO_VERSION;
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly canManage = computed(() => this.#permissions.can('content.manage'));
  readonly document = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.document : null;
  });
  readonly original = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.original : null;
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    if (s.error.status === 404 || s.error.status === 422) return 'not-found';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });

  constructor() {
    combineLatest([toObservable(this.#id), toObservable(this.#reload)])
      .pipe(
        switchMap(([id]) =>
          this.#data.document(id).pipe(
            switchMap((document) =>
              document.translation_of
                ? this.#data.document(document.translation_of).pipe(
                    map((original): PageState => ({ kind: 'ready', document, original })),
                    catchError(() => of<PageState>({ kind: 'ready', document, original: null })),
                  )
                : of<PageState>({ kind: 'ready', document, original: null }),
            ),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        // A reload after saving keeps the page on screen.
        if (state.kind === 'loading' && this.#state().kind === 'ready') return;
        this.#state.set(state);
        if (state.kind === 'ready') {
          this.#setHeading(state.document.title);
          this.#reopenKeptForm(state.document);
        }
      });
  }

  label(kind: 'content_category' | 'content_vertical' | 'content_language', value: string): string {
    return labelFor(kind, value);
  }

  expired(d: ContentDocumentResponse): boolean {
    return isExpired(d.expiry_date);
  }

  day(value: string): string {
    return formatDay(value);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** FE-FND-4: the add-a-version form (not the file upload) reopens with its kept input. */
  #reopenKeptForm(document: ContentDocumentResponse): void {
    if (this.#reopenChecked) return;
    this.#reopenChecked = true;
    if (
      this.canManage() &&
      document.category !== 'general' &&
      this.#unsaved.pending('add-version')
    ) {
      void this.addVersion(document);
    }
  }

  /** FE-KNW-13: the expiry date or area, in a dialog; the page shows the item as saved. */
  async changeSettings(document: ContentDocumentResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const ref = this.#dialog.open<
        DocumentSettingsDialogComponent,
        DocumentSettingsData,
        ContentDocumentResponse
      >(DocumentSettingsDialogComponent, { data: { document }, width: '480px' });
      const saved = await firstValueFrom(ref.afterClosed());
      if (!saved) return;
      const s = this.#state();
      if (s.kind === 'ready') this.#state.set({ ...s, document: saved });
      this.notice.set(SETTINGS_SAVED);
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * FE-KNW-4, FE-KNW-5: the form of the document's category, or the file upload for a
   * Document; then the saved version's page opens.
   */
  async addVersion(document: ContentDocumentResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const config: MatDialogConfig<VersionFormData> = { data: { document }, width: '680px' };
      const ref =
        document.category === 'general'
          ? this.#dialog.open(UploadVersionDialogComponent, config)
          : document.category === 'advisory'
            ? this.#dialog.open(AdvisoryFormComponent, config)
            : document.category === 'scheme'
              ? this.#dialog.open(SchemeFormComponent, config)
              : this.#dialog.open(FieldsFormComponent, config);
      const saved = (await firstValueFrom(ref.afterClosed())) as VersionSaved | undefined;
      if (!saved) return;
      if (!(await openSaved(this.#data, this.#router, document.id, saved))) this.reload();
    } catch {
      // Saved, but the content could not be read again: show it as it is on the next load.
      this.notice.set('Saved. The new version could not be opened: open it from the list.');
      this.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
