import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';

import type { PlaceResponse } from '../../api/generated/models/place-response';
import { CanDirective } from '../../core/can.directive';
import { PlaceFormDialogComponent, type PlaceFormData } from './place-form.dialog';
import { PlaceImportsTabComponent } from './place-imports-tab.component';
import { PlacesBrowseComponent } from './places-browse.component';
import { UnrecognisedTabComponent } from './unrecognised-tab.component';

const TABS = [
  { id: 'places', label: 'Places', link: '/contacts/places' },
  { id: 'not-recognised', label: 'Not recognised', link: '/contacts/places/not-recognised' },
  { id: 'imports', label: 'Imports', link: '/contacts/places/imports' },
] as const;

/**
 * Places (`/contacts/places`, component 12, `contacts.read`): the list step by step with
 * search (FE-AGW-1), names typed on contacts that no place has (FE-AGW-3) and imports
 * (FE-AGW-4), one tab at a time, chosen by the URL. [Add a place] needs `members.manage`
 * (FE-AGW-2) and opens the new place.
 */
@Component({
  selector: 'app-places-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    MatTabsModule,
    CanDirective,
    PlaceImportsTabComponent,
    PlacesBrowseComponent,
    UnrecognisedTabComponent,
  ],
  template: `
    <div class="toolbar">
      <button *appCan="'members.manage'" mat-flat-button type="button" (click)="add()">
        Add a place
      </button>
    </div>
    <nav mat-tab-nav-bar [tabPanel]="panel" aria-label="Places">
      @for (t of tabs; track t.id) {
        <a mat-tab-link [routerLink]="t.link" [active]="tab() === t.id">{{ t.label }}</a>
      }
    </nav>
    <mat-tab-nav-panel #panel>
      <div class="panel">
        @switch (tab()) {
          @case ('not-recognised') {
            <app-unrecognised-tab />
          }
          @case ('imports') {
            <app-place-imports-tab />
          }
          @default {
            <app-places-browse />
          }
        }
      </div>
    </mat-tab-nav-panel>
  `,
  styles: `
    .toolbar {
      display: flex;
      justify-content: flex-end;
      margin-bottom: var(--app-space-2);
    }
    .panel {
      padding-top: var(--app-space-3);
    }
  `,
})
export class PlacesPageComponent {
  readonly #dialog = inject(MatDialog);
  readonly #router = inject(Router);

  readonly tabs = TABS;
  readonly tab = toSignal(
    inject(ActivatedRoute).data.pipe(map((d) => (d['tab'] as string | undefined) ?? 'places')),
    { initialValue: 'places' },
  );

  /** FE-AGW-2: a new place opens on its own page. */
  add(): void {
    this.#dialog
      .open<PlaceFormDialogComponent, PlaceFormData, PlaceResponse | undefined>(
        PlaceFormDialogComponent,
        { data: { mode: 'add' }, autoFocus: 'first-tabbable' },
      )
      .afterClosed()
      .subscribe((place) => {
        if (place) void this.#router.navigate(['/contacts/places', place.id]);
      });
  }
}
