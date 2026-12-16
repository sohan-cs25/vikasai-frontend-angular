import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';

import type { SewaMemberResponse } from '../../api/generated/models/sewa-member-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { PageHeadingService } from '../../ui/page-heading.service';
import { PhoneComponent } from '../../ui/phone.component';
import { RecordedReadNoteComponent } from '../../ui/recorded-read-note.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { MembersData, memberName } from './members.data';

type MemberState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly member: SewaMemberResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/** A name or code pair: "Kutch (KU)", the name alone, the code alone, or "—". */
function named(name: string | null, code: string | null): string {
  const n = name?.trim() ?? '';
  const c = code?.trim() ?? '';
  if (n && c) return `${n} (${c})`;
  return n || c || '—';
}

/**
 * A member's record (`/members/:id`, FE-MBR-3, `members.read`): every field of
 * `GET /api/v1/members/{member_id}`, the phone exactly as returned (masked unless the
 * user may export contacts, as the backend decides), the linked contact, and the
 * recorded-read note (FE-FND-26). Members change only through SEWA's files.
 */
@Component({
  selector: 'app-member-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PhoneComponent, RecordedReadNoteComponent, ScreenStateComponent],
  template: `
    <a class="back" routerLink="/members"><span aria-hidden="true">←</span> SEWA members</a>
    <app-recorded-read-note />
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the member…"
      errorText="Could not load this member."
      [error]="loadError()"
      listLink="/members"
      listLabel="SEWA members"
      (retry)="reload()"
    >
      @if (member(); as m) {
        <dl class="record">
          <dt>Membership number</dt>
          <dd>{{ m.membership_number }}</dd>
          <dt>Name</dt>
          <dd class="app-text-wrap">{{ english(m) || '—' }}</dd>
          <dt>Name in Gujarati</dt>
          <dd class="app-text-wrap" lang="gu">{{ local(m) || '—' }}</dd>
          <dt>Village</dt>
          <dd>{{ pair(m.village_name, m.village_code) }}</dd>
          <dt>Taluka</dt>
          <dd>{{ pair(m.taluka_name, m.taluka_code) }}</dd>
          <dt>District</dt>
          <dd>{{ pair(m.district_name, m.district_code) }}</dd>
          <dt>Trade</dt>
          <dd>{{ pair(m.trade_name, m.trade_code) }}</dd>
          <dt>Group leader</dt>
          <dd>{{ pair(m.gl_name, m.gl_code) }}</dd>
          <dt>Status</dt>
          <dd>
            {{ status(m) }}
            @if (m.membership_status_raw) {
              <span class="meta">(SEWA's status: {{ m.membership_status_raw }})</span>
            }
          </dd>
          <dt>Phone</dt>
          <dd>
            @if (m.phone_e164) {
              <app-phone [value]="m.phone_e164" />
            } @else {
              —
            }
          </dd>
          <dt>Contact</dt>
          <dd>
            @if (m.contact_id) {
              <a [routerLink]="['/contacts', m.contact_id]">Open the linked contact</a>
            } @else {
              Not linked to a contact
            }
          </dd>
          <dt>Imported at</dt>
          <dd>{{ when(m.imported_at) }}</dd>
        </dl>
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .record {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-2) var(--app-space-4);
      margin: 0;
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
    .meta {
      color: var(--app-color-text-muted);
    }
  `,
})
export class MemberPageComponent {
  readonly #data = inject(MembersData);
  readonly #route = inject(ActivatedRoute);
  readonly #setHeading = inject(PageHeadingService).use();

  readonly #id = toSignal(this.#route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    requireSync: true,
  });
  readonly #reload = signal(0);
  readonly #state = signal<MemberState>({ kind: 'loading' });

  readonly member = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.member : null;
  });
  readonly loadError = computed(() => {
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
          this.#data.member(id).pipe(
            map((member): MemberState => ({ kind: 'ready', member })),
            catchError((error: unknown) =>
              of<MemberState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<MemberState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        this.#state.set(state);
        if (state.kind === 'ready') {
          const m = state.member;
          this.#setHeading([m.membership_number, memberName(m)].filter(Boolean).join(' · '));
        }
      });
  }

  english(m: SewaMemberResponse): string {
    return [m.first_name, m.last_name]
      .map((p) => p?.trim() ?? '')
      .filter(Boolean)
      .join(' ');
  }

  local(m: SewaMemberResponse): string {
    return [m.first_name_local, m.last_name_local]
      .map((p) => p?.trim() ?? '')
      .filter(Boolean)
      .join(' ');
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  pair(name: string | null, code: string | null): string {
    return named(name, code);
  }

  status(m: SewaMemberResponse): string {
    return labelFor('member_status', m.member_status);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }
}
