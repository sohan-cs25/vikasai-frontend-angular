import { computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, type Params } from '@angular/router';

export const PAGE_SIZES = [25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 50;

export interface ListQueryOptions {
  /** Filter keys kept in the URL (bookmarkable, Back works). */
  readonly filters?: readonly string[];
  /**
   * Filter keys kept in memory only, never in the URL: values that could be a phone
   * number or a name, such as contact search `q` (api-usage §5, constitution §4.6).
   */
  readonly privateFilters?: readonly string[];
}

export type ListParams = Readonly<
  { page: number; page_size: number } & Record<string, string | number>
>;

/**
 * List state for a screen (FE-FND-11): page (from 1), page size (25, 50 or 100; default
 * 50) and filters, in the query string except private filters. Changing a filter or the
 * page size returns to page 1. Create in a page component's injection context.
 */
export class ListQuery {
  readonly #router = inject(Router);
  readonly #route = inject(ActivatedRoute);
  readonly #filterKeys: readonly string[];
  readonly #privateKeys: readonly string[];
  readonly #query = toSignal(this.#route.queryParamMap, { requireSync: true });
  readonly #private = signal<Readonly<Record<string, string>>>({});

  readonly page = computed(() => {
    const page = Number(this.#query().get('page'));
    return Number.isInteger(page) && page >= 1 ? page : 1;
  });

  readonly pageSize = computed(() => {
    const size = Number(this.#query().get('page_size'));
    return (PAGE_SIZES as readonly number[]).includes(size) ? size : DEFAULT_PAGE_SIZE;
  });

  /** Current filter values (URL and private), without empty ones. */
  readonly filters = computed<Readonly<Record<string, string>>>(() => {
    const values: Record<string, string> = {};
    for (const key of this.#filterKeys) {
      const value = this.#query().get(key);
      if (value) values[key] = value;
    }
    return { ...values, ...this.#private() };
  });

  /** Query parameters for the generated list call. */
  readonly params = computed<ListParams>(() => ({
    ...this.filters(),
    page: this.page(),
    page_size: this.pageSize(),
  }));

  constructor(options: ListQueryOptions = {}) {
    this.#filterKeys = options.filters ?? [];
    this.#privateKeys = options.privateFilters ?? [];
  }

  setPage(page: number): void {
    void this.#navigate({ page: page > 1 ? page : null });
  }

  setPageSize(pageSize: number): void {
    const size = (PAGE_SIZES as readonly number[]).includes(pageSize)
      ? pageSize
      : DEFAULT_PAGE_SIZE;
    void this.#navigate({ page_size: size === DEFAULT_PAGE_SIZE ? null : size, page: null });
  }

  /** Sets or clears one filter and returns to page 1. */
  setFilter(key: string, value: string | null): void {
    const cleaned = value?.trim() ? value.trim() : null;
    if (this.#privateKeys.includes(key)) {
      // Back to page 1 first, then the new value, so the params never pair the new search
      // with the old page.
      void this.#navigate({ page: null }).then(() =>
        this.#private.update((current) => {
          const next = { ...current };
          if (cleaned) next[key] = cleaned;
          else delete next[key];
          return next;
        }),
      );
      return;
    }
    if (!this.#filterKeys.includes(key)) throw new Error(`Unknown list filter: ${key}`);
    void this.#navigate({ [key]: cleaned, page: null });
  }

  /**
   * Sets or clears several URL filters at once and returns to page 1. One navigation, so
   * no value is lost: two `setFilter` calls in a row would each merge with the old URL.
   */
  setFilters(values: Readonly<Record<string, string | null>>): void {
    const params: Params = { page: null };
    for (const [key, value] of Object.entries(values)) {
      params[key] = value?.trim() ? value.trim() : null;
    }
    void this.#navigate(params);
  }

  clearFilters(): void {
    const cleared: Params = { page: null };
    for (const key of this.#filterKeys) cleared[key] = null;
    void this.#navigate(cleared).then(() => this.#private.set({}));
  }

  #navigate(queryParams: Params): Promise<boolean> {
    return this.#router.navigate([], {
      relativeTo: this.#route,
      queryParams,
      queryParamsHandling: 'merge',
    });
  }
}
