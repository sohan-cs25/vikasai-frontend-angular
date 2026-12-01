import { Pipe, type PipeTransform } from '@angular/core';

import {
  formatCount,
  formatDateTime,
  formatPlace,
  formatRelative,
  type PlaceName,
} from './formatters';
import { labelFor, type LabelKind } from './labels';

/** `{{ campaign.created_at | appDateTime }}` → "17 Nov 2026, 14:05 IST" (FE-FND-13). */
@Pipe({ name: 'appDateTime' })
export class DateTimePipe implements PipeTransform {
  transform(value: string | Date | null | undefined): string {
    return formatDateTime(value);
  }
}

/** `{{ run.scheduled_for | appRelative }}` → "in 5 minutes"; only next to appDateTime. */
@Pipe({ name: 'appRelative', pure: false })
export class RelativePipe implements PipeTransform {
  transform(value: string | Date | null | undefined): string {
    return formatRelative(value);
  }
}

/** `{{ total | appCount }}` → "1,043". */
@Pipe({ name: 'appCount' })
export class CountPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return formatCount(value);
  }
}

/** `{{ status | appLabel: 'campaign_status' }}` → "Running" (FE-FND-16). */
@Pipe({ name: 'appLabel' })
export class LabelPipe implements PipeTransform {
  transform(
    value: string | null | undefined,
    kind: LabelKind,
    params?: Record<string, string>,
  ): string {
    return value ? labelFor(kind, value, params) : '';
  }
}

/** `{{ location | appPlace }}` → "Rapar (Kutch)" or "Kutch (district)" (07-weather). */
@Pipe({ name: 'appPlace' })
export class PlacePipe implements PipeTransform {
  transform(value: PlaceName | null | undefined): string {
    return formatPlace(value);
  }
}
