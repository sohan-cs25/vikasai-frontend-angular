import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  TemplateRef,
  computed,
  contentChildren,
  inject,
  input,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatTableModule } from '@angular/material/table';

import { PAGE_SIZES, type ListQuery } from '../core/list-query';

export interface DataColumn<T> {
  readonly id: string;
  readonly header: string;
  /** Plain text for the cell; columns with an `appCell` template use that instead. */
  readonly value?: (row: T) => string;
}

/** A custom cell: `<ng-template appCell="status" let-row>…</ng-template>`. */
@Directive({ selector: 'ng-template[appCell]' })
export class CellDirective {
  readonly appCell = input.required<string>();
  readonly template = inject(TemplateRef<{ $implicit: unknown }>);
}

/**
 * The shared list table (FE-FND-11): Material table with server pagination driven by a
 * ListQuery, so page and page size live in the URL. Page sizes 25, 50, 100; the paginator
 * shows the total count. Loading, empty and error states wrap it (ScreenState).
 */
@Component({
  selector: 'app-data-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatTableModule, MatPaginatorModule, NgTemplateOutlet],
  template: `
    <table mat-table [dataSource]="rows()" [attr.aria-label]="label()">
      @for (column of columns(); track column.id) {
        <ng-container [matColumnDef]="column.id">
          <th mat-header-cell *matHeaderCellDef scope="col">{{ column.header }}</th>
          <td mat-cell *matCellDef="let row">
            @if (templates().get(column.id); as template) {
              <ng-container *ngTemplateOutlet="template; context: { $implicit: row }" />
            } @else {
              {{ column.value?.(row) ?? '' }}
            }
          </td>
        </ng-container>
      }
      <tr mat-header-row *matHeaderRowDef="columnIds()"></tr>
      <tr mat-row *matRowDef="let row; columns: columnIds()"></tr>
    </table>
    <mat-paginator
      [length]="count()"
      [pageIndex]="query().page() - 1"
      [pageSize]="query().pageSize()"
      [pageSizeOptions]="pageSizes"
      [showFirstLastButtons]="true"
      [attr.aria-label]="label() + ' pages'"
      (page)="changePage($event)"
    />
  `,
  styles: `
    table {
      width: 100%;
    }
    td {
      overflow-wrap: anywhere;
    }
  `,
})
export class DataTableComponent<T> {
  readonly rows = input.required<readonly T[]>();
  readonly columns = input.required<readonly DataColumn<T>[]>();
  /** Total number of items (the response's `count`). */
  readonly count = input.required<number>();
  readonly query = input.required<ListQuery>();
  /** Accessible name of the table, for example "Campaigns". */
  readonly label = input.required<string>();

  readonly pageSizes = [...PAGE_SIZES];
  readonly cells = contentChildren(CellDirective);
  readonly templates = computed(
    () => new Map(this.cells().map((cell) => [cell.appCell(), cell.template] as const)),
  );
  readonly columnIds = computed(() => this.columns().map((c) => c.id));

  changePage(event: PageEvent): void {
    if (event.pageSize !== this.query().pageSize()) this.query().setPageSize(event.pageSize);
    else this.query().setPage(event.pageIndex + 1);
  }
}
