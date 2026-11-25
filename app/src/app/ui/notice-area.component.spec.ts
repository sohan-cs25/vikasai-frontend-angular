// covers: FE-FND-20, AC-FE-FND-14
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen } from '@testing-library/angular';

import { renderWithApp } from '../../../testing/render';
import { NoticeAreaComponent } from './notice-area.component';
import { NoticeService } from './notice.service';

/** The shell's layout around the notice area: header, notices, then the page. */
@Component({
  selector: 'app-host',
  imports: [NoticeAreaComponent],
  template: `
    <header><h1>Campaigns</h1></header>
    <app-notice-area />
    <main>
      <button type="button" (click)="clicks.set(clicks() + 1)">New campaign</button>
      <p>Clicked {{ clicks() }}</p>
    </main>
  `,
})
class HostComponent {
  readonly clicks = signal(0);
  readonly notices = inject(NoticeService);
}

const heldAlerts = (minutes: number) => ({
  id: 'weather-held',
  order: 10,
  tone: 'warning' as const,
  lines: [
    {
      text: `Heatwave alert (Orange, 2 places) sends automatically at 11:00 IST, in about ${minutes} min.`,
      link: { label: 'Review', url: '/weather/alerts/1' },
    },
  ],
  announcement: '1 weather alert waiting to send.',
});

async function setup() {
  const announce = vi.fn().mockResolvedValue(undefined);
  await renderWithApp(HostComponent, {
    providers: [{ provide: LiveAnnouncer, useValue: { announce } }],
  });
  return { announce, notices: TestBed.inject(NoticeService) };
}

describe('Notice area (FE-FND-20)', () => {
  it('stacks notices in their fixed order, between the page header and the page content', async () => {
    const { notices } = await setup();
    notices.show(heldAlerts(23));
    notices.show({ id: 'maintenance', order: 1, tone: 'info', lines: [{ text: 'Info first.' }] });

    const area = await screen.findByRole('region', { name: 'Notices' });
    expect(area.textContent?.indexOf('Info first.')).toBeLessThan(
      area.textContent!.indexOf('Heatwave'),
    );
    const header = screen.getByRole('banner');
    const main = screen.getByRole('main');
    expect(header.compareDocumentPosition(area) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(area.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Review' }).getAttribute('href')).toBe(
      '/weather/alerts/1',
    );
  });

  it('AC-FE-FND-14: page controls below a notice stay visible and usable; the notice is in normal flow', async () => {
    const { notices } = await setup();
    notices.show(heldAlerts(23));

    const area = await screen.findByRole('region', { name: 'Notices' });
    expect(['fixed', 'absolute', 'sticky']).not.toContain(getComputedStyle(area).position);
    fireEvent.click(screen.getByRole('button', { name: 'New campaign' }));
    expect(await screen.findByText('Clicked 1')).toBeTruthy();
  });

  it('AC-FE-FND-14: announces a notice once, not again when a refresh keeps its announcement', async () => {
    const { announce, notices } = await setup();
    notices.show(heldAlerts(23));
    await screen.findByText(/in about 23 min/);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('1 weather alert waiting to send.', 'polite');

    notices.show(heldAlerts(22)); // refresh: new countdown text, same announcement
    await screen.findByText(/in about 22 min/);
    expect(announce).toHaveBeenCalledTimes(1);

    notices.show({ ...heldAlerts(21), announcement: '2 weather alerts waiting to send.' });
    await screen.findByText(/in about 21 min/);
    expect(announce).toHaveBeenCalledTimes(2);
  });

  it('removes a notice, and announces it again if it comes back', async () => {
    const { announce, notices } = await setup();
    notices.show(heldAlerts(23));
    await screen.findByRole('region', { name: 'Notices' });

    notices.remove('weather-held');
    await vi.waitFor(() => expect(screen.queryByRole('region', { name: 'Notices' })).toBeNull());

    notices.show(heldAlerts(5));
    await screen.findByText(/in about 5 min/);
    expect(announce).toHaveBeenCalledTimes(2);
  });

  it('shows status with a symbol and words, not colour alone', async () => {
    const { notices } = await setup();
    notices.show(heldAlerts(23));
    const area = await screen.findByRole('region', { name: 'Notices' });
    expect(area.textContent).toContain('⚠');
  });
});
