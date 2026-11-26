// covers: FE-CMP-9 (Upload CSV with an idempotency key; the same file reuses the key after an
// unknown outcome, api-usage §4)
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, throwError } from 'rxjs';

import { provideApiConfiguration } from '../../api/generated/api-configuration';
import { CampaignRecipientsService } from '../../api/generated/services/campaign-recipients.service';
import { appInterceptors } from '../../api/interceptors';
import { ApiError } from '../../core/api-error';
import { IDEMPOTENCY_KEY } from '../../core/idempotency.service';
import { RecipientsData } from './recipients.data';

const CAMPAIGN = '00000000-0000-4000-8000-0000000000e1';
const RESULT = {
  added: 1,
  valid: 1,
  invalid: 0,
  duplicate: 0,
  contacts_created: 0,
  excluded: 0,
  total_recipients: 1,
};

function file(name = 'recipients.csv', text = 'phone\n+15550100041\n') {
  return new File([text], name, { type: 'text/csv', lastModified: 1 });
}

describe('RecipientsData.importCsv (FE-CMP-9)', () => {
  let calls: { key: string; contextKey: string | null; body: unknown }[];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(appInterceptors)),
        provideApiConfiguration(''),
      ],
    });
    calls = [];
  });

  function stubImport(responses: (() => unknown)[]) {
    const service = TestBed.inject(CampaignRecipientsService);
    vi.spyOn(
      service,
      'importRecipientsApiV1CampaignsCampaignIdRecipientsImportPost',
    ).mockImplementation(((
      params: { 'Idempotency-Key': string; body: unknown },
      context?: import('@angular/common/http').HttpContext,
    ) => {
      calls.push({
        key: params['Idempotency-Key'],
        contextKey: context?.get(IDEMPOTENCY_KEY) ?? null,
        body: params.body,
      });
      const next = responses.shift()!;
      return next() as never;
    }) as never);
  }

  const unknown = () =>
    throwError(() => new ApiError(0, 'network', 'No response.', [], null, null));

  it('sends the File itself with a key that matches the request context', async () => {
    stubImport([() => of(RESULT)]);
    const csv = file();
    await firstValueFrom(TestBed.inject(RecipientsData).importCsv(CAMPAIGN, csv));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(calls[0]!.contextKey).toBe(calls[0]!.key);
    expect((calls[0]!.body as { file: File }).file).toBe(csv);
  });

  it('after an unknown outcome, the same file gets the same key; a different file a new one', async () => {
    stubImport([unknown, () => of(RESULT), () => of(RESULT)]);
    const data = TestBed.inject(RecipientsData);
    await expect(firstValueFrom(data.importCsv(CAMPAIGN, file()))).rejects.toBeInstanceOf(ApiError);
    await firstValueFrom(data.importCsv(CAMPAIGN, file()));
    await firstValueFrom(data.importCsv(CAMPAIGN, file('other.csv')));
    expect(calls[1]!.key).toBe(calls[0]!.key);
    expect(calls[2]!.key).not.toBe(calls[1]!.key);
  });
});
