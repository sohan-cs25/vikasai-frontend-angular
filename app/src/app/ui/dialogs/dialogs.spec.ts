// covers: FE-FND-17
import { Component, inject, signal } from '@angular/core';
import { fireEvent, screen, waitFor } from '@testing-library/angular';
import { of } from 'rxjs';

import { renderWithApp } from '../../../../testing/render';
import { fakeClipboard } from '../../../../testing/fixtures/clipboard';
import { DialogsService } from './dialogs.service';

@Component({
  selector: 'app-dialog-host',
  template: `
    <button type="button" (click)="confirm()">Open confirm</button>
    <button type="button" (click)="typed()">Open typed</button>
    <button type="button" (click)="secret()">Open secret</button>
    <p>Result: {{ result() }}</p>
  `,
})
class DialogHostComponent {
  readonly dialogs = inject(DialogsService);
  readonly result = signal('');

  async confirm() {
    const r = await this.dialogs.confirm({
      title: 'Pause campaign?',
      message: 'Sending stops for 120 recipients until you resume.',
      confirmLabel: 'Pause',
    });
    this.result.set(String(r));
  }

  async typed() {
    const r = await this.dialogs.typedConfirm({
      title: 'Erase contact?',
      message: 'This removes the contact for good.',
      expectedText: 'ERASE',
      confirmLabel: 'Erase',
      action: () => of('erased'),
    });
    this.result.set(JSON.stringify(r));
  }

  async secret() {
    await this.dialogs.secretOnce({
      title: 'New API key',
      label: 'API key',
      value: 'fake-secret-value-01',
    });
    this.result.set('closed');
  }
}

describe('Shared dialogs (FE-FND-17)', () => {
  it('confirmation states what will happen and to how many, and returns the choice', async () => {
    await renderWithApp(DialogHostComponent);
    fireEvent.click(screen.getByRole('button', { name: 'Open confirm' }));

    expect(
      await screen.findByText('Sending stops for 120 recipients until you resume.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(await screen.findByText('Result: true')).toBeTruthy();
  });

  it('cancel returns nothing and gives focus back to the button that opened it', async () => {
    await renderWithApp(DialogHostComponent);
    const opener = screen.getByRole('button', { name: 'Open confirm' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(await screen.findByText('Result: undefined')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('typed confirmation is enabled only when the exact text is typed', async () => {
    await renderWithApp(DialogHostComponent);
    fireEvent.click(screen.getByRole('button', { name: 'Open typed' }));

    const confirm = (await screen.findByRole('button', { name: 'Erase' })) as HTMLButtonElement;
    const input = screen.getByLabelText('Type ERASE to confirm');
    fireEvent.input(input, { target: { value: 'erase' } });
    expect(confirm.disabled).toBe(true);
    fireEvent.input(input, { target: { value: 'ERASE' } });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);

    expect(await screen.findByText('Result: {"result":"erased"}')).toBeTruthy();
  });

  it('shown-once secret: copy, the warning, and no closing before "I have copied it"', async () => {
    const clipboard = fakeClipboard();
    await renderWithApp(DialogHostComponent, { providers: [clipboard.provider] });
    fireEvent.click(screen.getByRole('button', { name: 'Open secret' }));

    expect(
      await screen.findByText('You will not be able to see this again.', { exact: false }),
    ).toBeTruthy();
    expect(screen.getByText('fake-secret-value-01')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(clipboard.copy).toHaveBeenCalledWith('fake-secret-value-01');

    const close = screen.getByRole('button', { name: 'Close' }) as HTMLButtonElement;
    expect(close.disabled).toBe(true);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByText('fake-secret-value-01')).toBeTruthy();

    fireEvent.click(screen.getByRole('checkbox', { name: 'I have copied it' }));
    await waitFor(() => expect(close.disabled).toBe(false));
    fireEvent.click(close);
    expect(await screen.findByText('Result: closed')).toBeTruthy();
    expect(screen.queryByText('fake-secret-value-01')).toBeNull();
  });
});
