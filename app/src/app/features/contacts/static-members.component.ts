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
import { MatCheckboxModule } from '@angular/material/checkbox';
import { RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';

import type { AudienceMemberListResponse } from '../../api/generated/models/audience-member-list-response';
import type { AudienceMemberResponse } from '../../api/generated/models/audience-member-response';
import { formatCount, formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { PhoneComponent } from '../../ui/phone.component';
import { AUDIENCE_MEMBERS_MAX, AudiencesData } from './audiences.data';

const PAGE_SIZE = 50;

type MembersState =
  { kind: 'loading' } | { kind: 'ready'; page: AudienceMemberListResponse } | { kind: 'error' };

/**
 * A static audience's members (FE-CON-16): phone exactly as returned (FE-CON-18), name,
 * status and when added, one page at a time; with `audiences.manage`, select members and
 * "Remove selected" after a confirmation. Members are added from the Contacts list.
 */
@Component({
  selector: 'app-static-members',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatButtonModule, MatCheckboxModule, PhoneComponent],
  template: `
    <section aria-labelledby="members-heading">
      <h2 id="members-heading">Members</h2>
      <p class="meta">
        {{ countText() }} Add members by selecting them in the
        <a routerLink="/contacts">Contacts</a> list.
      </p>
      @switch (state().kind) {
        @case ('loading') {
          <p role="status">Loading members…</p>
        }
        @case ('error') {
          <p class="problem" role="alert">
            Could not load the members.
            <button mat-button type="button" (click)="reload()">Try again</button>
          </p>
        }
        @case ('ready') {
          @if (members().length === 0) {
            <p class="meta">No members yet.</p>
          } @else {
            @if (editable()) {
              <div class="selection" role="group" aria-label="Member selection">
                <span role="status">{{ count(selected().size) }} selected</span>
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="selected().size === 0 || busy()"
                  (click)="removeSelected()"
                >
                  Remove selected
                </button>
              </div>
            }
            <table class="members" aria-label="Members">
              <thead>
                <tr>
                  @if (editable()) {
                    <th scope="col"><span class="visually-hidden">Select</span></th>
                  }
                  <th scope="col">Phone</th>
                  <th scope="col">Name</th>
                  <th scope="col">Status</th>
                  <th scope="col">Added</th>
                </tr>
              </thead>
              <tbody>
                @for (m of members(); track m.contact_id) {
                  <tr>
                    @if (editable()) {
                      <td>
                        <mat-checkbox
                          [checked]="selected().has(m.contact_id)"
                          [aria-label]="'Select ' + (m.display_name || m.phone_e164)"
                          (change)="toggle(m.contact_id)"
                        />
                      </td>
                    }
                    <td><app-phone [value]="m.phone_e164" /></td>
                    <td class="app-text-wrap">{{ m.display_name || '—' }}</td>
                    <td>{{ statusLabel(m) }}</td>
                    <td>{{ when(m.added_at) }}</td>
                  </tr>
                }
              </tbody>
            </table>
            @if (pages() > 1) {
              <div class="pages">
                <button mat-button type="button" [disabled]="page() === 1" (click)="go(-1)">
                  Previous
                </button>
                <span>Page {{ page() }} of {{ pages() }}</span>
                <button mat-button type="button" [disabled]="page() >= pages()" (click)="go(1)">
                  Next
                </button>
              </div>
            }
          }
        }
      }
    </section>
  `,
  styles: `
    h2 {
      font-size: 1rem;
      margin: var(--app-space-4) 0 var(--app-space-2);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
    .selection,
    .pages {
      display: flex;
      align-items: center;
      gap: var(--app-space-3);
      margin: var(--app-space-2) 0;
    }
    .members {
      border-collapse: collapse;
      width: 100%;
    }
    th {
      text-align: left;
      font-weight: 500;
    }
    th,
    td {
      padding: var(--app-space-1) var(--app-space-2);
      border-bottom: 1px solid var(--app-color-border);
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class StaticMembersComponent {
  readonly #data = inject(AudiencesData);
  readonly #dialogs = inject(DialogsService);

  readonly audienceId = input.required<string>();
  readonly editable = input(false);
  /** The member count after a change, so the page can show it. */
  readonly changed = output<number>();

  readonly page = signal(1);
  readonly #reload = signal(0);
  readonly state = signal<MembersState>({ kind: 'loading' });
  readonly selected = signal<ReadonlySet<string>>(new Set());
  readonly busy = signal(false);

  readonly members = computed<readonly AudienceMemberResponse[]>(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.page.results : [];
  });
  readonly total = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.page.count : null;
  });
  readonly pages = computed(() => Math.max(1, Math.ceil((this.total() ?? 0) / PAGE_SIZE)));
  readonly countText = computed(() => {
    const total = this.total();
    const limit = formatCount(AUDIENCE_MEMBERS_MAX);
    return total === null
      ? `At most ${limit} members.`
      : `${formatCount(total)} of at most ${limit} members.`;
  });

  constructor() {
    toObservable(computed(() => ({ id: this.audienceId(), page: this.page(), n: this.#reload() })))
      .pipe(
        switchMap(({ id, page }) =>
          this.#data.members(id, page, PAGE_SIZE).pipe(
            map((p): MembersState => ({ kind: 'ready', page: p })),
            catchError(() => of<MembersState>({ kind: 'error' })),
            startWith<MembersState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((s) => this.state.set(s));
  }

  count(n: number): string {
    return formatCount(n);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  statusLabel(m: AudienceMemberResponse): string {
    return labelFor('contact_status', m.status);
  }

  toggle(id: string): void {
    const next = new Set(this.selected());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selected.set(next);
  }

  go(delta: number): void {
    this.page.update((p) => Math.min(this.pages(), Math.max(1, p + delta)));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  async removeSelected(): Promise<void> {
    const ids = [...this.selected()];
    if (ids.length === 0 || this.busy()) return;
    this.busy.set(true);
    try {
      const n = formatCount(ids.length);
      const outcome = await this.#dialogs.confirm({
        title: 'Remove the selected members?',
        message: `${n} ${ids.length === 1 ? 'member leaves' : 'members leave'} this audience. Their contacts are not changed.`,
        confirmLabel: 'Remove',
        cancelLabel: 'Keep them',
        item: 'members',
        action: () => this.#data.removeMembers(this.audienceId(), ids),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.selected.set(new Set());
        this.changed.emit(outcome.result.member_count);
        this.reload();
      }
    } finally {
      this.busy.set(false);
    }
  }
}
