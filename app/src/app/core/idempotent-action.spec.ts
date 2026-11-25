// covers: FE-FND-5, AC-FE-FND-5
import { Component, inject, signal } from '@angular/core';
import { fireEvent, screen, waitFor } from '@testing-library/angular';
import { delay, http, HttpResponse } from 'msw';

import { renderWithApp } from '../../../testing/render';
import { server } from '../../../testing/msw/node';
import { apiPath } from '../../../testing/msw/api';
import { requestsTo } from '../../../testing/msw/requests';
import { CampaignsService } from '../api/generated/services/campaigns.service';
import { DialogsService } from '../ui/dialogs/dialogs.service';
import { IdempotencyService, MAY_HAVE_GONE_THROUGH, fingerprintOf } from './idempotency.service';

/** A test action using the idempotency helper: "Start now" with a confirmation. */
@Component({
  selector: 'app-start-action',
  template: `
    <label
      ><input type="checkbox" (change)="acknowledge.set($any($event.target).checked)" />
      Acknowledge</label
    >
    <button type="button" (click)="open()">Start</button>
    <p>Outcome: {{ outcome() }}</p>
  `,
})
class StartActionComponent {
  readonly #dialogs = inject(DialogsService);
  readonly #idempotency = inject(IdempotencyService);
  readonly #campaigns = inject(CampaignsService);
  readonly acknowledge = signal(false);
  readonly outcome = signal('none');

  async open() {
    const body = { acknowledge_invalid: this.acknowledge() };
    const action = 'campaign-start:c-1';
    const fingerprint = fingerprintOf({ id: 'c-1', body });
    const result = await this.#dialogs.confirm({
      title: 'Start campaign?',
      message: 'Messages go to 120 recipients now.',
      confirmLabel: 'Start now',
      item: 'campaign',
      notice: this.#idempotency.mayHaveGoneThrough(action, fingerprint)
        ? MAY_HAVE_GONE_THROUGH
        : undefined,
      action: () =>
        this.#idempotency.run(action, fingerprint, ({ key, context }) =>
          this.#campaigns.startCampaignApiV1CampaignsCampaignIdStartPost(
            { campaign_id: 'c-1', 'Idempotency-Key': key, body },
            context,
          ),
        ),
    });
    this.outcome.set(result ? 'started' : 'closed');
  }
}

type Answer = 'network' | 'ok' | 'slow-ok';

function startEndpoint(answers: Answer[]) {
  const keys: string[] = [];
  server.use(
    http.post(apiPath('/campaigns/:id/start'), async ({ request }) => {
      keys.push(request.headers.get('Idempotency-Key') ?? '');
      const answer = answers.shift() ?? 'ok';
      if (answer === 'network') return HttpResponse.error();
      if (answer === 'slow-ok') await delay(100);
      return HttpResponse.json({ id: 'c-1', status: 'processing' });
    }),
  );
  return keys;
}

async function openAndConfirm() {
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Start now' }));
}

describe('Idempotent action (AC-FE-FND-5)', () => {
  it('"Try again" after a network failure sends the same key', async () => {
    const keys = startEndpoint(['network', 'ok']);
    await renderWithApp(StartActionComponent);
    await openAndConfirm();

    expect(await screen.findByText(/Could not reach the server/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Outcome: started')).toBeTruthy();
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it('closing and re-opening with the same inputs sends the same key, with the "may have gone through" notice', async () => {
    const keys = startEndpoint(['network', 'ok']);
    await renderWithApp(StartActionComponent);
    await openAndConfirm();
    await screen.findByText(/Could not reach the server/);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByText('Outcome: closed');

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText(`ⓘ ${MAY_HAVE_GONE_THROUGH}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start now' }));

    expect(await screen.findByText('Outcome: started')).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it('after a definite response a new key is used, without the notice', async () => {
    const keys = startEndpoint(['ok', 'ok']);
    await renderWithApp(StartActionComponent);
    await openAndConfirm();
    await screen.findByText('Outcome: started');

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await screen.findByRole('button', { name: 'Start now' });
    expect(screen.queryByText(`ⓘ ${MAY_HAVE_GONE_THROUGH}`)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start now' }));

    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('after changing an input a new key is used', async () => {
    const keys = startEndpoint(['network', 'ok']);
    await renderWithApp(StartActionComponent);
    await openAndConfirm();
    await screen.findByText(/Could not reach the server/);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByText('Outcome: closed');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Acknowledge' }));
    await openAndConfirm();

    expect(await screen.findByText('Outcome: started')).toBeTruthy();
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('the button is disabled while the request runs: a double click sends one request', async () => {
    startEndpoint(['slow-ok']);
    await renderWithApp(StartActionComponent);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const confirm = (await screen.findByRole('button', { name: 'Start now' })) as HTMLButtonElement;
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(confirm.disabled).toBe(true));
    fireEvent.click(confirm);

    expect(await screen.findByText('Outcome: started')).toBeTruthy();
    expect(requestsTo('POST', '/api/v1/campaigns/c-1/start')).toHaveLength(1);
  });
});
