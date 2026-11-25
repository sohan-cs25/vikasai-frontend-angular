import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Placeholder for the protected landing page, so sign-in and session start have a real
 * destination (T-102, owner 2026-11-25). The shell shows its heading; T-201 replaces it
 * with the campaigns list. It shows no data and no actions.
 */
@Component({
  selector: 'app-campaigns-placeholder',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: ``,
})
export class CampaignsPlaceholderComponent {}
