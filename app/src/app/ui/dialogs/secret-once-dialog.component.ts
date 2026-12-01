import { Clipboard } from '@angular/cdk/clipboard';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';

export interface SecretOnceDialogData {
  readonly title: string;
  /** For example "API key". */
  readonly label: string;
  readonly value: string;
  /** Other values to note with it, shown before the secret (for example a callback URL). */
  readonly details?: readonly { readonly label: string; readonly value: string }[];
  /** What to do with the secret, for example where to enter it. */
  readonly hint?: string;
}

/**
 * "Shown once" dialog for secrets (FE-FND-17): shows the value with a Copy button and the
 * warning, keeps it only while open, and closes only after "I have copied it".
 */
@Component({
  selector: 'app-secret-once-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatButtonModule, MatCheckboxModule],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      <p class="warning">
        <span aria-hidden="true">⚠</span> You will not be able to see this again.
      </p>
      @if (data.hint) {
        <p>{{ data.hint }}</p>
      }
      @for (d of data.details ?? []; track d.label) {
        <p>
          <span class="label">{{ d.label }}:</span>
          <code class="value">{{ d.value }}</code>
        </p>
      }
      <p>
        <span class="label">{{ data.label }}:</span>
        <code class="value">{{ value() }}</code>
      </p>
      <button mat-stroked-button type="button" (click)="copy()">Copy</button>
      @if (copied()) {
        <span role="status">Copied.</span>
      }
      <p>
        <mat-checkbox [checked]="acknowledged()" (change)="acknowledged.set($event.checked)">
          I have copied it
        </mat-checkbox>
      </p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-flat-button type="button" [disabled]="!acknowledged()" (click)="close()">
        Close
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .value {
      font-family: var(--app-font-family-mono);
      word-break: break-all;
    }
    .label {
      margin-right: var(--app-space-2);
    }
  `,
})
export class SecretOnceDialogComponent {
  readonly data = inject<SecretOnceDialogData>(MAT_DIALOG_DATA);
  readonly #ref = inject(MatDialogRef<SecretOnceDialogComponent>);
  readonly #clipboard = inject(Clipboard);
  readonly value = signal(this.data.value);
  readonly copied = signal(false);
  readonly acknowledged = signal(false);

  constructor() {
    this.#ref.disableClose = true;
  }

  copy(): void {
    this.copied.set(this.#clipboard.copy(this.value()));
  }

  close(): void {
    if (!this.acknowledged()) return;
    this.value.set('');
    this.#ref.close();
  }
}
