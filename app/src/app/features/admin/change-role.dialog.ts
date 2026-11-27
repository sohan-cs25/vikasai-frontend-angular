import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatRadioModule } from '@angular/material/radio';
import { firstValueFrom } from 'rxjs';

import type { UserResponse } from '../../api/generated/models/user-response';
import type { UserRole } from '../../api/generated/models/user-role';
import { asApiError, type ApiError } from '../../core/api-error';
import { labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { LAST_ADMIN, USER_ROLES, UsersData } from './users.data';

/**
 * Change role (FE-ADM-2, `users.manage`): the dialog is the confirmation; it names the
 * person and the new role. Demoting the last active administrator is refused by the
 * backend (409 `conflict`): the dialog says so and the role stays. Closes with the user.
 */
@Component({
  selector: 'app-change-role-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatRadioModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>Change the role of {{ user.full_name }}?</h2>
    <mat-dialog-content class="content">
      <mat-radio-group [formControl]="role" aria-label="Role" class="roles">
        @for (r of roles; track r) {
          <mat-radio-button [value]="r">
            {{ label(r) }}{{ r === user.role ? ' (current)' : '' }}
          </mat-radio-button>
        }
      </mat-radio-group>
      <p class="hint">Roles lists what each role allows.</p>
      @if (lastAdmin()) {
        <p class="problem" role="alert">{{ lastAdminText }}</p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" item="user" [canRetry]="true" (retry)="save()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button
        mat-flat-button
        type="button"
        [disabled]="running() || role.value === user.role"
        (click)="save()"
      >
        Change role
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .roles {
      display: flex;
      flex-direction: column;
    }
    .hint {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    .problem {
      color: var(--app-color-error);
      margin: 0;
    }
  `,
})
export class ChangeRoleDialogComponent {
  readonly #data = inject(UsersData);
  readonly #ref = inject<MatDialogRef<ChangeRoleDialogComponent, UserResponse>>(MatDialogRef);

  readonly user = inject<UserResponse>(MAT_DIALOG_DATA);
  readonly roles = USER_ROLES;
  readonly lastAdminText = LAST_ADMIN;
  readonly role = new FormControl<UserRole>(this.user.role, { nonNullable: true });
  readonly running = signal(false);
  readonly lastAdmin = signal(false);
  readonly error = signal<ApiError | null>(null);

  label(role: string): string {
    return labelFor('user_role', role);
  }

  async save(): Promise<void> {
    if (this.running() || this.role.value === this.user.role) return;
    this.running.set(true);
    this.error.set(null);
    this.lastAdmin.set(false);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(this.#data.changeRole(this.user.id, this.role.value)));
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 409 && error.code === 'conflict') this.lastAdmin.set(true);
      else this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
