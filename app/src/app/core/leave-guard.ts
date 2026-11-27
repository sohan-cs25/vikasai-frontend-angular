import { inject } from '@angular/core';
import type { CanDeactivateFn } from '@angular/router';

import { DialogsService } from '../ui/dialogs/dialogs.service';
import { SessionService } from './session.service';

/** A routed page with input the user may lose by leaving (FE-NTF-7). */
export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
}

export const LEAVE_TITLE = 'Leave without saving?';
export const LEAVE_MESSAGE = 'Your changes on this page will be lost.';

/**
 * "Leave without saving?" before leaving a page with unsaved changes (FE-NTF-7). A session
 * end is never stopped: the input is kept for the same user instead (FE-FND-4).
 */
export const leaveGuard: CanDeactivateFn<HasUnsavedChanges> = async (component) => {
  if (inject(SessionService).status() !== 'signed-in') return true;
  if (!component?.hasUnsavedChanges()) return true;
  const outcome = await inject(DialogsService).confirm({
    title: LEAVE_TITLE,
    message: LEAVE_MESSAGE,
    confirmLabel: 'Leave',
    cancelLabel: 'Stay',
  });
  return outcome === true;
};
