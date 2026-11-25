// covers: FE-FND-16
import { labelFor, toneFor } from './labels';

describe('labels (FE-FND-16)', () => {
  it('uses the labels the specs define', () => {
    expect(labelFor('campaign_status', 'processing')).toBe('Running');
    expect(labelFor('delivery_status', 'unknown_outcome')).toBe('Unknown result');
    expect(labelFor('delivery_status', 'failed_manual')).toBe('Marked failed');
    expect(labelFor('recipient_source', 'json')).toBe('Pasted');
    expect(labelFor('recipient_source', 'weather')).toBe('Weather alert');
    expect(labelFor('occurrence_status', 'claimed')).toBe('Starting');
  });

  it.each([
    ['weather_hazard', 'cold_wave', 'Cold wave'],
    ['weather_level', 'orange', 'Orange'],
    ['weather_alert_status', 'held', 'Waiting to send'],
    ['weather_alert_status', 'released', 'Sending'],
    ['weather_alert_status', 'dispatched', 'Sent'],
    ['weather_source', 'imd', 'IMD warning'],
    ['weather_release_reason', 'hold_ended', 'Sent automatically'],
    ['weather_removed_reason', 'superseded', 'Replaced by a higher alert'],
    ['weather_dispatch_outcome', 'no_recipients', 'No members matched'],
    ['weather_check_outcome', 'clear', 'Below thresholds'],
    ['weather_place_change', 'escalated', 'Raised to this level'],
    ['weather_work_setting', 'both', 'Both'],
    ['weather_advisory_target', 'general', 'Members with no mapped occupation'],
  ] as const)('%s / %s → %s', (kind, value, label) => {
    expect(labelFor(kind, value)).toBe(label);
  });

  it('fills placeholders', () => {
    expect(labelFor('weather_release_reason', 'approved', { user: 'Test User 02' })).toBe(
      'Approved by Test User 02',
    );
  });

  it('shows the words of a value that has no label yet, never nothing', () => {
    expect(labelFor('delivery_status', 'delivered')).toBe('Delivered');
    expect(labelFor('campaign_status', 'some_new_state')).toBe('Some new state');
  });

  it('gives a tone, neutral by default', () => {
    expect(toneFor('campaign_status', 'failed')).toBe('error');
    expect(toneFor('weather_level', 'red')).toBe('error');
    expect(toneFor('recipient_source', 'csv')).toBe('neutral');
  });
});
