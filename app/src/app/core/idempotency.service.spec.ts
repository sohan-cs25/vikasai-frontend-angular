// covers: FE-FND-5 (key lifetime rules of api-usage §4)
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { provideApiConfiguration } from '../api/generated/api-configuration';
import { CampaignsService } from '../api/generated/services/campaigns.service';
import { appInterceptors } from '../api/interceptors';
import { IdempotencyService, fingerprintOf } from './idempotency.service';
import { SessionService } from './session.service';

const URL = '/api/v1/campaigns/c-1/start';

describe('IdempotencyService', () => {
  let service: IdempotencyService;
  let backend: HttpTestingController;
  let campaigns: CampaignsService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors(appInterceptors)),
        provideHttpClientTesting(),
        provideApiConfiguration(''),
      ],
    });
    service = TestBed.inject(IdempotencyService);
    backend = TestBed.inject(HttpTestingController);
    campaigns = TestBed.inject(CampaignsService);
  });

  afterEach(() => backend.verify());

  function start(body: { acknowledge_invalid: boolean }) {
    return firstValueFrom(
      service.run('campaign-start:c-1', fingerprintOf({ id: 'c-1', body }), ({ key, context }) =>
        campaigns.startCampaignApiV1CampaignsCampaignIdStartPost(
          { campaign_id: 'c-1', 'Idempotency-Key': key, body },
          context,
        ),
      ),
    ).catch((e: unknown) => e);
  }

  function respond(kind: 'ok' | 'network' | '502' | '400' | '409-idempotency'): string {
    const req = backend.expectOne(URL);
    const key = req.request.headers.get('Idempotency-Key')!;
    if (kind === 'ok') req.flush({ id: 'c-1' });
    else if (kind === 'network') req.error(new ProgressEvent('error'));
    else if (kind === '502')
      req.flush(
        { error: { code: 'provider_unavailable', message: 'x' } },
        { status: 502, statusText: '' },
      );
    else if (kind === '400')
      req.flush(
        { error: { code: 'validation_error', message: 'x' } },
        { status: 400, statusText: '' },
      );
    else
      req.flush(
        { error: { code: 'idempotency_conflict', message: 'x' } },
        { status: 409, statusText: '' },
      );
    return key;
  }

  const body = { acknowledge_invalid: false };

  it('sends a UUID key of 8–128 characters', async () => {
    const done = start(body);
    const key = respond('ok');
    await done;
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each(['network', '502'] as const)(
    'reuses the key after an unknown outcome (%s), with the notice flag',
    async (failure) => {
      const first = start(body);
      const k1 = respond(failure);
      await first;
      expect(
        service.mayHaveGoneThrough('campaign-start:c-1', fingerprintOf({ id: 'c-1', body })),
      ).toBe(true);

      const second = start(body);
      const k2 = respond('ok');
      await second;
      expect(k2).toBe(k1);
      expect(
        service.mayHaveGoneThrough('campaign-start:c-1', fingerprintOf({ id: 'c-1', body })),
      ).toBe(false);
    },
  );

  it.each(['ok', '400', '409-idempotency'] as const)(
    'uses a new key after a definite answer (%s)',
    async (answer) => {
      const first = start(body);
      const k1 = respond(answer);
      await first;
      const second = start(body);
      const k2 = respond('ok');
      await second;
      expect(k2).not.toBe(k1);
    },
  );

  it('uses a new key when the inputs change after an unknown outcome', async () => {
    const first = start(body);
    const k1 = respond('network');
    await first;
    const second = start({ acknowledge_invalid: true });
    const k2 = respond('ok');
    await second;
    expect(k2).not.toBe(k1);
  });

  it('forgets every key at sign-out', async () => {
    const first = start(body);
    respond('network');
    await first;
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const signOut = TestBed.inject(SessionService).signOut();
    backend.expectOne('/api/v1/auth/logout').flush(null);
    await signOut;
    expect(
      service.mayHaveGoneThrough('campaign-start:c-1', fingerprintOf({ id: 'c-1', body })),
    ).toBe(false);
  });
});

describe('fingerprintOf', () => {
  it('is stable for key order and differs for different inputs; keeps no input text', () => {
    const a = fingerprintOf({ to: '+15550100001', parameters: ['Test Member 01'] });
    expect(fingerprintOf({ parameters: ['Test Member 01'], to: '+15550100001' })).toBe(a);
    expect(fingerprintOf({ to: '+15550100002', parameters: ['Test Member 01'] })).not.toBe(a);
    expect(a).not.toContain('5550100001');
    expect(a).not.toContain('Member');
  });
});
