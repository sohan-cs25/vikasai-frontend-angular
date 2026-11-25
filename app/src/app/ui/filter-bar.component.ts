import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

/**
 * Layout for a list's filters (FE-FND-11): the screen projects its labelled controls;
 * "Clear filters" appears while any filter is set.
 */
@Component({
  selector: 'app-filter-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  template: `
    <div class="bar" role="search" [attr.aria-label]="label()">
      <ng-content />
      @if (active()) {
        <button mat-button type="button" (click)="clear.emit()">Clear filters</button>
      }
    </div>
  `,
  styles: `
    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
      margin-bottom: var(--app-space-3);
    }
  `,
})
export class FilterBarComponent {
  readonly label = input('Filters');
  readonly active = input(false);
  readonly clear = output<void>();
}
