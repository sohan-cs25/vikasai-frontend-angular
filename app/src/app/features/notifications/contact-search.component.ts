import { ChangeDetectionStrategy, Component, inject, input, model, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { catchError, debounceTime, of, switchMap } from 'rxjs';

import type { ContactResponse } from '../../api/generated/models/contact-response';
import { PermissionService } from '../../core/permission.service';
import { NotificationsData } from './notifications.data';

const SEARCH_DELAY_MS = 300;

/** A chosen contact, shown as returned (masked phone, name). */
export interface PickedContact {
  readonly id: string;
  readonly label: string;
}

function labelOf(contact: ContactResponse): string {
  return [contact.display_name, contact.phone_e164].filter(Boolean).join(' · ') || 'A contact';
}

/**
 * An optional contact for a schedule rule's preview or test send (FE-NTF-10/11; owner
 * 2026-11-27: search contacts). Searches `GET /api/v1/contacts` (the typed text goes as
 * the contract's `q`, never in the page URL) for users with `contacts.read`; phones are
 * shown exactly as returned. Without `contacts.read` it says the preview runs without one.
 */
@Component({
  selector: 'app-contact-search',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
  ],
  template: `
    @if (canSearch()) {
      @if (picked(); as p) {
        <p class="picked">
          Contact: {{ p.label }}
          <button mat-button type="button" (click)="clear()">Change</button>
        </p>
      } @else {
        <mat-form-field appearance="outline" class="wide">
          <mat-label>{{ label() }}</mat-label>
          <input matInput [formControl]="query" [matAutocomplete]="list" autocomplete="off" />
          <mat-hint>{{ hint() }}</mat-hint>
          <mat-autocomplete #list="matAutocomplete" (optionSelected)="choose($event.option.value)">
            @for (c of results(); track c.id) {
              <mat-option [value]="c">{{ text(c) }}</mat-option>
            }
          </mat-autocomplete>
        </mat-form-field>
      }
    } @else {
      <p class="hint">Runs without a contact: contact fields show as missing or their fallback.</p>
    }
  `,
  styles: `
    .wide {
      width: 100%;
    }
    .picked {
      margin: 0;
    }
    .hint {
      color: var(--app-color-text-muted);
      margin: 0;
    }
  `,
})
export class ContactSearchComponent {
  readonly #data = inject(NotificationsData);
  readonly #permissions = inject(PermissionService);

  readonly label = input('Contact');
  readonly hint = input('Search by name or phone. Optional.');
  readonly picked = model<PickedContact | null>(null);

  readonly query = new FormControl<string | ContactResponse>('', { nonNullable: true });
  readonly results = signal<readonly ContactResponse[]>([]);

  constructor() {
    this.query.valueChanges
      .pipe(
        debounceTime(SEARCH_DELAY_MS),
        switchMap((q) =>
          typeof q === 'string' && q.trim() && this.canSearch()
            ? this.#data.searchContacts(q).pipe(catchError(() => of<ContactResponse[]>([])))
            : of<ContactResponse[]>([]),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((list) => this.results.set(list));
  }

  canSearch(): boolean {
    return this.#permissions.can('contacts.read');
  }

  text(contact: ContactResponse): string {
    return labelOf(contact);
  }

  choose(contact: ContactResponse): void {
    this.picked.set({ id: contact.id, label: labelOf(contact) });
    this.query.setValue('', { emitEvent: false });
    this.results.set([]);
  }

  clear(): void {
    this.picked.set(null);
  }
}
