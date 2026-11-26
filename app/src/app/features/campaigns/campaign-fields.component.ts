import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import type { CampaignPickers } from './campaign-pickers';
import { CAMPAIGN_NAME_MAX, type CampaignForm } from './campaign.form';

/**
 * Name, WhatsApp account and template of a campaign (FE-CMP-3 on the New campaign page,
 * FE-CMP-7 on the Setup tab), with field errors from the form and from the server.
 */
@Component({
  selector: 'app-campaign-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <ng-container [formGroup]="form()">
      <mat-form-field appearance="outline">
        <mat-label>Name</mat-label>
        <input matInput formControlName="name" [maxlength]="nameMax" />
        @if (form().controls.name.hasError('required')) {
          <mat-error>Enter a name.</mat-error>
        } @else if (form().controls.name.hasError('server')) {
          <mat-error>{{ form().controls.name.getError('server') }}</mat-error>
        }
      </mat-form-field>

      <mat-form-field appearance="outline">
        <mat-label>WhatsApp account</mat-label>
        <mat-select formControlName="account_id">
          @for (account of pickers().accounts(); track account.id) {
            <mat-option [value]="account.id">{{ account.label }}</mat-option>
          }
        </mat-select>
        @if (form().controls.account_id.hasError('required')) {
          <mat-error>Choose a WhatsApp account.</mat-error>
        } @else if (form().controls.account_id.hasError('server')) {
          <mat-error>{{ form().controls.account_id.getError('server') }}</mat-error>
        }
      </mat-form-field>

      <mat-form-field appearance="outline">
        <mat-label>Template</mat-label>
        <mat-select formControlName="template_id">
          @for (template of pickers().templates(); track template.id) {
            <mat-option [value]="template.id">{{ template.label }}</mat-option>
          }
        </mat-select>
        @if (pickers().templateHint(); as hint) {
          <mat-hint>{{ hint }}</mat-hint>
        }
        @if (form().controls.template_id.hasError('required')) {
          <mat-error>Choose a template.</mat-error>
        } @else if (form().controls.template_id.hasError('server')) {
          <mat-error>{{ form().controls.template_id.getError('server') }}</mat-error>
        }
      </mat-form-field>
      @if (pickers().templatesFailed()) {
        <div class="templates-failed" role="alert">
          <span><span aria-hidden="true">⚠</span> Could not load templates.</span>
          <button mat-button type="button" (click)="pickers().reloadTemplates()">Try again</button>
        </div>
      }
    </ng-container>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .templates-failed {
      display: flex;
      align-items: center;
      gap: var(--app-space-2);
      color: var(--app-color-error);
    }
  `,
})
export class CampaignFieldsComponent {
  readonly form = input.required<CampaignForm>();
  readonly pickers = input.required<CampaignPickers>();
  readonly nameMax = CAMPAIGN_NAME_MAX;
}
