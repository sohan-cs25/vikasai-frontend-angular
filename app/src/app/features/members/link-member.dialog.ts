import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { firstValueFrom } from 'rxjs';

import type { ContactResponse } from '../../api/generated/models/contact-response';
import type { SewaMemberListItem } from '../../api/generated/models/sewa-member-list-item';
import { asApiError, type ApiError } from '../../core/api-error';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { MembersData, memberName, memberPlace } from './members.data';

/** FE-MBR-8: what linking does, said before it is sent. */
export const LINK_COPIES = "Her status, place and occupation will be copied from SEWA's record.";

/** FE-MBR-8: the `409` detail codes of `POST /contacts/{id}/link-member`, in words. */
export const LINK_CONFLICTS: Readonly<Record<string, string>> = {
  member_already_linked: 'This member is already linked to another contact.',
  contact_already_linked: 'This contact is already linked to a SEWA member.',
  contact_archived: 'This contact is archived, so it cannot be linked.',
};

export interface LinkMemberData {
  readonly contactId: string;
}

/** The dialog's outcome: the linked contact, or the refusal's sentence. */
export type LinkMemberResult =
  | { readonly kind: 'linked'; readonly contact: ContactResponse }
  | { readonly kind: 'refused'; readonly text: string };

/**
 * Link to member (FE-MBR-8, `members.manage`): search SEWA's member list by membership
 * number or name (as on the member list), pick one, and link. A member linked to another
 * contact cannot be picked. A `409` refusal closes the dialog with its own sentence, so the
 * panel can show it and reload.
 */
@Component({
  selector: 'app-link-member-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>Link to a SEWA member</h2>
    <mat-dialog-content class="content">
      <form class="search" (submit)="$event.preventDefault(); search()">
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Membership no.</mat-label>
          <input matInput [formControl]="number" autocomplete="off" />
        </mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Name</mat-label>
          <input matInput [formControl]="name" autocomplete="off" />
        </mat-form-field>
        <button mat-stroked-button type="submit" [disabled]="searching()">Search</button>
      </form>

      @if (searchError(); as e) {
        <app-error-banner [error]="e" item="members" [canRetry]="true" (retry)="search()" />
      } @else if (searching()) {
        <p role="status">Searching…</p>
      } @else if (results(); as found) {
        @if (found.length === 0) {
          <p class="meta">No member matches.</p>
        } @else {
          <mat-radio-group class="results" aria-label="SEWA member" [formControl]="choice">
            @for (m of found; track m.id) {
              <mat-radio-button [value]="m.id" [disabled]="linkedElsewhere(m)">
                <span class="number">{{ m.membership_number }}</span>
                {{ label(m) }}
                @if (linkedElsewhere(m)) {
                  <span class="meta"> – Linked to another contact</span>
                }
              </mat-radio-button>
            }
          </mat-radio-group>
        }
      }

      <p class="copies">{{ copies }}</p>
      @if (error(); as e) {
        <app-error-banner [error]="e" item="link" [canRetry]="true" (retry)="link()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button
        mat-flat-button
        type="button"
        [disabled]="running() || !choice.value"
        (click)="link()"
      >
        Link
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
    }
    .search {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
      padding-top: var(--app-space-1);
    }
    .results {
      display: flex;
      flex-direction: column;
    }
    .number {
      font-weight: 500;
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .copies {
      margin: 0;
    }
  `,
})
export class LinkMemberDialogComponent {
  readonly #data = inject(MembersData);
  readonly #ref = inject<MatDialogRef<LinkMemberDialogComponent, LinkMemberResult>>(MatDialogRef);
  readonly #contactId = inject<LinkMemberData>(MAT_DIALOG_DATA).contactId;

  readonly copies = LINK_COPIES;
  readonly number = new FormControl('', { nonNullable: true });
  readonly name = new FormControl('', { nonNullable: true });
  readonly choice = new FormControl<string | null>(null);

  readonly searching = signal(false);
  readonly results = signal<readonly SewaMemberListItem[] | null>(null);
  readonly searchError = signal<ApiError | null>(null);
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  async search(): Promise<void> {
    if (this.searching()) return;
    this.searching.set(true);
    this.searchError.set(null);
    this.choice.setValue(null);
    try {
      const page = await firstValueFrom(
        this.#data.list({
          membership_number: this.number.value,
          name: this.name.value,
          page: 1,
          page_size: 20,
        }),
      );
      this.results.set(page.results);
    } catch (failure) {
      this.searchError.set(asApiError(failure));
    } finally {
      this.searching.set(false);
    }
  }

  linkedElsewhere(m: SewaMemberListItem): boolean {
    return m.contact_id !== null && m.contact_id !== this.#contactId;
  }

  label(m: SewaMemberListItem): string {
    return [memberName(m), memberPlace(m)].filter(Boolean).join(' · ');
  }

  async link(): Promise<void> {
    const memberId = this.choice.value;
    if (!memberId || this.running()) return;
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const contact = await firstValueFrom(this.#data.link(this.#contactId, memberId));
      this.#ref.close({ kind: 'linked', contact });
    } catch (failure) {
      const error = asApiError(failure);
      const code = error.details.find((d) => d.code in LINK_CONFLICTS)?.code;
      if (error.status === 409 && code) {
        this.#ref.close({ kind: 'refused', text: LINK_CONFLICTS[code]! });
      } else {
        this.error.set(error);
      }
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
