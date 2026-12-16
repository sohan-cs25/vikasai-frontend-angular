// covers: FE-FND-11, AC-FE-FND-11
import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen } from '@testing-library/angular';

import { renderWithApp } from '../../../testing/render';
import { ListQuery } from './list-query';

@Component({
  selector: 'app-list',
  template: `
    <p>Params: {{ params() }}</p>
    <button type="button" (click)="query.setPage(2)">Page 2</button>
    <button type="button" (click)="query.setPageSize(100)">Size 100</button>
    <button type="button" (click)="query.setFilter('status', 'paused')">Paused</button>
    <button type="button" (click)="query.setFilter('q', '+15550100001')">Search</button>
    <button type="button" (click)="query.clearFilters()">Clear</button>
    <button type="button" (click)="query.setFilters({ from: '2026-12-01', to: '2026-12-03' })">
      Range
    </button>
  `,
})
class ListComponent {
  readonly query = new ListQuery({ filters: ['status', 'from', 'to'], privateFilters: ['q'] });
  params = () => JSON.stringify(this.query.params());
}

async function renderList(url: string) {
  await renderWithApp(ListComponent, {
    routes: [{ path: 'list', component: ListComponent }],
    initialRoute: url,
  });
  return () => TestBed.inject(Location).path();
}

const shown = () => JSON.parse(screen.getByText(/^Params:/).textContent!.replace('Params: ', ''));

describe('ListQuery (FE-FND-11)', () => {
  // covers: FE-CON-19 (a date range keeps both ends)
  it('sets several filters in one go, so none is lost, and returns to page 1', async () => {
    const path = await renderList('/list?page=2&status=draft');
    fireEvent.click(screen.getByRole('button', { name: 'Range' }));
    await screen.findByText(/"to":"2026-12-03"/);
    expect(shown()).toEqual({
      status: 'draft',
      from: '2026-12-01',
      to: '2026-12-03',
      page: 1,
      page_size: 50,
    });
    expect(path()).toBe('/list?status=draft&from=2026-12-01&to=2026-12-03');
  });

  it('reads page, page size and filters from the URL (they survive a reload)', async () => {
    await renderList('/list?page=3&page_size=25&status=draft');
    expect(shown()).toEqual({ status: 'draft', page: 3, page_size: 25 });
  });

  it('defaults to page 1 and 50 per page, and ignores sizes other than 25, 50 or 100', async () => {
    await renderList('/list?page=0&page_size=1000');
    expect(shown()).toEqual({ page: 1, page_size: 50 });
  });

  it('keeps page changes in the URL', async () => {
    const path = await renderList('/list?status=draft');
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    await screen.findByText(/"page":2/);
    expect(path()).toBe('/list?status=draft&page=2');
  });

  it('changing a filter or the page size returns to page 1', async () => {
    const path = await renderList('/list?page=4&status=draft');
    fireEvent.click(screen.getByRole('button', { name: 'Paused' }));
    await screen.findByText(/"status":"paused"/);
    expect(path()).toBe('/list?status=paused');

    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    await screen.findByText(/"page":2/);
    fireEvent.click(screen.getByRole('button', { name: 'Size 100' }));
    await screen.findByText(/"page_size":100/);
    expect(path()).toBe('/list?status=paused&page_size=100');
  });

  it('AC-FE-FND-11: contact search text is used for the request but never put in the URL', async () => {
    const path = await renderList('/list?page=2');
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText(/"q":"\+15550100001"/);

    expect(shown()).toEqual({ q: '+15550100001', page: 1, page_size: 50 });
    expect(path()).toBe('/list');
    expect(path()).not.toContain('5550100001');
  });

  it('ignores a private filter that someone put in the URL', async () => {
    await renderList('/list?q=Test');
    expect(shown()).toEqual({ page: 1, page_size: 50 });
  });

  it('clears every filter', async () => {
    const path = await renderList('/list?status=draft&page=3');
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText(/"q"/);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await screen.findByText('Params: {"page":1,"page_size":50}');
    expect(path()).toBe('/list');
  });
});
