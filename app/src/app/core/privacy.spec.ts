// covers: FE-FND-19 (nothing sensitive reaches the console)
import { PrivacyErrorHandler } from './privacy-error-handler';
import { redact } from './privacy';

describe('privacy guard (FE-FND-19)', () => {
  it('redacts phone-like and token-like text', () => {
    expect(redact('Failed for +15550100001 and +1 555 010 0002')).toBe(
      'Failed for [number] and [number]',
    );
    expect(redact('Authorization: Bearer fake-access-token-01')).toBe(
      'Authorization: Bearer [token]',
    );
    expect(redact('token eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl')).toBe('token [token]');
    expect(redact('Campaign changed')).toBe('Campaign changed');
  });

  it('the app error handler logs only the name and a redacted message', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new TypeError('Http failure for /api/v1/contacts?q=+15550100001'), {
      body: { phone: '+15550100001' },
    });

    new PrivacyErrorHandler().handleError(error);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      'ERROR TypeError: Http failure for /api/v1/contacts?q=[number]',
    );
  });
});
