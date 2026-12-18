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
import { MatDialog } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { EMPTY, catchError, distinctUntilChanged, firstValueFrom, map, of, switchMap } from 'rxjs';

import type { ContactResponse } from '../../api/generated/models/contact-response';
import type { SewaMemberResponse } from '../../api/generated/models/sewa-member-response';
import type { StaffCaseItem } from '../../api/generated/models/staff-case-item';
import { CanDirective } from '../../core/can.directive';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { CasesData } from '../cases/cases.data';
import { CorrectMembershipDialogComponent } from './correct-membership.dialog';
import {
  LinkMemberDialogComponent,
  type LinkMemberData,
  type LinkMemberResult,
} from './link-member.dialog';
import { MembersData, memberName } from './members.data';
import { OnboardingHistoryComponent } from './onboarding-history.component';

/** The linked SEWA record: loading, found, or not readable. */
type LinkedMember =
  | { readonly kind: 'none' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly member: SewaMemberResponse }
  | { readonly kind: 'error' };

/**
 * The contact page's Membership panel (FE-MBR-6, shown only with `members.read`; the page
 * leaves it out otherwise, so none of its requests are made): verification, member status,
 * reply mode, the linked SEWA record, registration with its step, first message,
 * registered at and how the contact was created; the review reason while waiting for a
 * check (FE-MBR-10); the registration history (FE-MBR-7); Link to member (FE-MBR-8) and
 * Correct (FE-MBR-9) with `members.manage` on active contacts (archived: read-only).
 */
@Component({
  selector: 'app-membership-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    CanDirective,
    StatusBadgeComponent,
    OnboardingHistoryComponent,
  ],
  template: `
    <section aria-labelledby="membership-heading">
      <div class="title">
        <h2 id="membership-heading">Membership</h2>
        @if (editable()) {
          <div class="actions" *appCan="'members.manage'">
            <button mat-stroked-button type="button" (click)="link()">Link to member</button>
            <button mat-stroked-button type="button" (click)="correct()">Correct</button>
          </div>
        }
      </div>
      @if (notice(); as n) {
        <p [class.problem]="n.failed" role="status">{{ n.text }}</p>
      }
      @let c = contact();
      <dl class="fields">
        <dt>Verification</dt>
        <dd>
          <app-status-badge kind="verification_status" [value]="c.verification_status" />
          @if (c.verification_status === 'pending_review' && c.review_reason) {
            <span class="meta reason">· {{ label('review_reason', c.review_reason) }}</span>
          }
          <!-- FE-MBR-10: her identity case (a link comes with the case page, T-1105). -->
          @if (identityCase(); as k) {
            <span class="identity-case">
              Identity case: {{ label('case_status', k.status) }}, opened {{ when(k.opened_at) }}
            </span>
          }
        </dd>
        <dt>Member status</dt>
        <dd>{{ c.member_status ? label('member_status', c.member_status) : '—' }}</dd>
        <dt>Reply mode</dt>
        <dd>{{ label('interaction_mode', c.interaction_mode) }}</dd>
        <dt>SEWA record</dt>
        <dd>
          @switch (linked().kind) {
            @case ('none') {
              Not linked
            }
            @case ('loading') {
              <span role="status">Loading…</span>
            }
            @case ('error') {
              <a [routerLink]="['/members', c.sewa_member_id]">Open the SEWA record</a>
            }
            @case ('ready') {
              @if (linkedMember(); as m) {
                <a [routerLink]="['/members', m.id]"
                  >{{ m.membership_number }} {{ name(m) }} <span aria-hidden="true">→</span></a
                >
              }
            }
          }
        </dd>
        <dt>Registration</dt>
        <dd>
          {{ label('onboarding_status', c.onboarding_status) }}
          @if (c.whatsapp_onboarded_at) {
            <span class="meta">({{ when(c.whatsapp_onboarded_at) }})</span>
          }
        </dd>
        <dt>First message</dt>
        <dd>{{ c.first_inbound_at ? when(c.first_inbound_at) : '—' }}</dd>
        <dt>Created</dt>
        <dd>{{ label('contact_origin', c.created_via) }}, {{ when(c.created_at) }}</dd>
      </dl>
      <app-onboarding-history [contactId]="c.id" />
    </section>
  `,
  styles: `
    .title {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--app-space-2);
    }
    h2 {
      font-size: 1rem;
      margin: 0;
    }
    .actions {
      display: flex;
      gap: var(--app-space-2);
    }
    .fields {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-2) var(--app-space-4);
      margin: var(--app-space-2) 0;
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
    .reason {
      margin-left: var(--app-space-1);
    }
    .identity-case {
      display: block;
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class MembershipPanelComponent {
  readonly #data = inject(MembersData);
  readonly #dialog = inject(MatDialog);
  readonly #cases = inject(CasesData);
  readonly #permissions = inject(PermissionService);

  readonly contact = input.required<ContactResponse>();
  /** `members.manage` decides the buttons; this says whether the contact can change. */
  readonly editable = input(false);
  /** The contact after a link or correction, for the page to show. */
  readonly changed = output<ContactResponse>();
  /** After a refusal: the page reloads the contact. */
  readonly reloadContact = output<void>();

  readonly notice = signal<{ text: string; failed: boolean } | null>(null);
  readonly linked = signal<LinkedMember>({ kind: 'none' });
  /** FE-MBR-10: her identity case while she waits for a check (`escalations.read`). */
  readonly identityCase = signal<StaffCaseItem | null>(null);
  readonly linkedMember = computed(() => {
    const l = this.linked();
    return l.kind === 'ready' ? l.member : null;
  });

  constructor() {
    // The linked SEWA record (FE-MBR-6), read again when the link changes.
    toObservable(computed(() => this.contact().sewa_member_id))
      .pipe(
        switchMap((id) => {
          if (!id) {
            this.linked.set({ kind: 'none' });
            return EMPTY;
          }
          this.linked.set({ kind: 'loading' });
          return this.#data.member(id).pipe(
            map((member): LinkedMember => ({ kind: 'ready', member })),
            catchError(() => of<LinkedMember>({ kind: 'error' })),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.linked.set(state));

    toObservable(
      computed(() => {
        const c = this.contact();
        const waiting = c.verification_status === 'pending_review';
        return waiting && this.#permissions.can('escalations.read') ? c.id : null;
      }),
    )
      .pipe(
        distinctUntilChanged(),
        switchMap((id) =>
          id ? this.#cases.identityCase(id).pipe(catchError(() => of(null))) : of(null),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((k) => this.identityCase.set(k));
  }

  label(
    kind:
      | 'review_reason'
      | 'member_status'
      | 'interaction_mode'
      | 'onboarding_status'
      | 'contact_origin'
      | 'case_status',
    value: string,
  ): string {
    return labelFor(kind, value);
  }

  name(m: SewaMemberResponse): string {
    return memberName(m);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  async link(): Promise<void> {
    this.notice.set(null);
    const ref = this.#dialog.open<LinkMemberDialogComponent, LinkMemberData, LinkMemberResult>(
      LinkMemberDialogComponent,
      { data: { contactId: this.contact().id }, width: '560px' },
    );
    const outcome = await firstValueFrom(ref.afterClosed());
    if (!outcome) return;
    if (outcome.kind === 'refused') {
      // FE-MBR-8: the sentence, and the panel is read again (AC-FE-MBR-5).
      this.notice.set({ text: outcome.text, failed: true });
      this.reloadContact.emit();
      return;
    }
    this.notice.set({ text: '✓ Linked to the SEWA member.', failed: false });
    this.changed.emit(outcome.contact);
  }

  async correct(): Promise<void> {
    this.notice.set(null);
    const ref = this.#dialog.open<
      CorrectMembershipDialogComponent,
      ContactResponse,
      ContactResponse
    >(CorrectMembershipDialogComponent, { data: this.contact(), width: '480px' });
    const updated = await firstValueFrom(ref.afterClosed());
    if (!updated) return;
    this.notice.set({ text: '✓ Membership corrected.', failed: false });
    this.changed.emit(updated);
  }
}
