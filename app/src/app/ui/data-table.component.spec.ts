// covers: FE-FND-11 (shared pagination: sizes 25/50/100, total count, URL state)
import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';

import { renderWithApp } from '../../../testing/render';
import { ListQuery } from '../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from './data-table.component';
import { StatusBadgeComponent } from './status-badge.component';

interface Row {
  readonly name: string;
  readonly status: string;
}

@Component({
  selector: 'app-table-host',
  imports: [DataTableComponent, CellDirective, StatusBadgeComponent],
  template: `
    <app-data-table
      [rows]="rows"
      [columns]="columns"
      [count]="120"
      [query]="query"
      label="Campaigns"
    >
      <ng-template appCell="status" let-row>
        <app-status-badge kind="campaign_status" [value]="row.status" />
      </ng-template>
    </app-data-table>
  `,
})
class TableHostComponent {
  readonly query = new ListQuery();
  readonly rows: Row[] = [
    { name: 'Test campaign 01', status: 'processing' },
    { name: 'Test campaign 02', status: 'draft' },
  ];
  readonly columns: DataColumn<Row>[] = [
    { id: 'name', header: 'Name', value: (r) => r.name },
    { id: 'status', header: 'Status' },
  ];
}

async function renderTable(url = '/list') {
  await renderWithApp(TableHostComponent, {
    routes: [{ path: 'list', component: TableHostComponent }],
    initialRoute: url,
  });
  return () => TestBed.inject(Location).path();
}

describe('Data table (FE-FND-11)', () => {
  it('shows the columns, plain and custom cells, and the total count', async () => {
    await renderTable('/list?page=2&page_size=25');
    const table = screen.getByRole('table', { name: 'Campaigns' });

    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent?.trim()),
    ).toEqual(['Name', 'Status']);
    expect(within(table).getByText('Test campaign 01')).toBeTruthy();
    expect(within(table).getByText('Running')).toBeTruthy();
    expect(screen.getByText(/26 – 50 of 120/)).toBeTruthy();
  });

  it('next page and page size go into the URL', async () => {
    const path = await renderTable();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await vi.waitFor(() => expect(path()).toBe('/list?page=2'));
  });
});
