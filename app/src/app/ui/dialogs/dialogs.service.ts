import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import {
  ConfirmDialogComponent,
  type ConfirmDialogData,
  type ConfirmDialogResult,
} from './confirm-dialog.component';
import {
  SecretOnceDialogComponent,
  type SecretOnceDialogData,
} from './secret-once-dialog.component';
import {
  TypedConfirmDialogComponent,
  type TypedConfirmDialogData,
} from './typed-confirm-dialog.component';

/**
 * Opens the shared dialogs (FE-FND-17). Material returns focus to the control that opened
 * the dialog when it closes (constitution §4.12).
 */
@Injectable({ providedIn: 'root' })
export class DialogsService {
  readonly #dialog = inject(MatDialog);

  confirm<T>(data: ConfirmDialogData<T>): Promise<ConfirmDialogResult<T>> {
    const ref = this.#dialog.open<
      ConfirmDialogComponent<T>,
      ConfirmDialogData<T>,
      ConfirmDialogResult<T>
    >(ConfirmDialogComponent, { data, width: '480px' });
    return firstValueFrom(ref.afterClosed());
  }

  typedConfirm<T>(data: TypedConfirmDialogData<T>): Promise<ConfirmDialogResult<T>> {
    const ref = this.#dialog.open<
      TypedConfirmDialogComponent<T>,
      TypedConfirmDialogData<T>,
      ConfirmDialogResult<T>
    >(TypedConfirmDialogComponent, { data, width: '480px' });
    return firstValueFrom(ref.afterClosed());
  }

  secretOnce(data: SecretOnceDialogData): Promise<void> {
    const ref = this.#dialog.open(SecretOnceDialogComponent, { data, width: '560px' });
    return firstValueFrom(ref.afterClosed());
  }
}
