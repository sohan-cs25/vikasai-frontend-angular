import { DestroyRef, computed, inject, signal, type Signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';

import type { TemplateResponse } from '../../api/generated/models/template-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { humanise } from '../../core/labels';
import type { ScreenStatus } from '../../ui/screen-state.component';
import type { CampaignForm } from './campaign.form';
import { CampaignsData } from './campaigns.data';

type Load<T> =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly items: readonly T[] }
  | { readonly kind: 'error'; readonly error: ApiError };

export interface PickerOption {
  readonly id: string;
  readonly label: string;
}

/**
 * What a saved campaign uses now. Its account may since have been disabled and its
 * template may no longer be sendable; they stay selectable so the Setup tab can show and
 * keep them, but nothing else that is not active or sendable is offered.
 */
export interface CurrentChoice {
  readonly account: PickerOption;
  readonly template: PickerOption;
}

/** "solar_pump_offer · gu · Marketing": name, language and category (FE-TPL-11). */
export function templateOptionLabel(template: TemplateResponse): string {
  return `${template.name} · ${template.language} · ${humanise(template.category)}`;
}

/**
 * The account and template pickers of a campaign form (FE-CMP-3, FE-CMP-7, FE-TPL-11):
 * active accounts, then the sendable templates of the chosen account. A chosen template
 * the new account does not offer is cleared. Create in an injection context.
 */
export class CampaignPickers {
  readonly #data = inject(CampaignsData);
  readonly #destroyRef = inject(DestroyRef);

  readonly #accountsReload = signal(0);
  readonly #accounts = signal<Load<PickerOption>>({ kind: 'loading' });
  readonly #templatesReload = signal(0);
  readonly #templates = signal<Load<PickerOption> | null>(null);
  readonly #accountId: Signal<string>;

  readonly accounts = computed(() => this.#withCurrent(this.#accounts(), 'account'));
  readonly accountsError = computed(() => {
    const load = this.#accounts();
    return load.kind === 'error' ? load.error : null;
  });
  /** The accounts' load as a screen state: no active account means nothing to send from. */
  readonly accountsStatus = computed<ScreenStatus>(() => {
    const load = this.#accounts();
    if (load.kind === 'loading') return 'loading';
    if (load.kind === 'error') return load.error.status === 403 ? 'forbidden' : 'error';
    return this.accounts().length === 0 ? 'empty' : 'ready';
  });

  readonly templates = computed(() => {
    const load = this.#templates();
    return load ? this.#withCurrent(load, 'template') : [];
  });
  readonly templatesFailed = computed(() => this.#templates()?.kind === 'error');
  readonly templateHint = computed(() => {
    const load = this.#templates();
    if (!this.#accountId() || load === null) return 'Choose a WhatsApp account first.';
    if (load.kind === 'loading') return 'Loading templates…';
    if (load.kind === 'ready' && this.templates().length === 0) {
      return 'This account has no templates approved for sending.';
    }
    return null;
  });

  constructor(
    private readonly form: CampaignForm,
    private readonly current: Signal<CurrentChoice | null> = signal(null),
  ) {
    const account = form.controls.account_id;
    this.#accountId = toSignal(
      account.valueChanges.pipe(startWith(account.value), distinctUntilChanged()),
      { requireSync: true },
    );
    this.#watchAccounts();
    this.#watchTemplates();
  }

  reloadAccounts(): void {
    this.#accountsReload.update((n) => n + 1);
  }

  reloadTemplates(): void {
    this.#templatesReload.update((n) => n + 1);
  }

  #withCurrent(load: Load<PickerOption>, kind: 'account' | 'template'): readonly PickerOption[] {
    const items = load.kind === 'ready' ? load.items : [];
    const current = this.current();
    if (!current || load.kind !== 'ready') return items;
    const keep = current[kind];
    // The current template belongs to the current account only.
    if (kind === 'template' && this.#accountId() !== current.account.id) return items;
    return items.some((item) => item.id === keep.id) ? items : [keep, ...items];
  }

  #watchAccounts(): void {
    toObservable(this.#accountsReload)
      .pipe(
        switchMap(() =>
          this.#data.activeAccounts().pipe(
            map((accounts): Load<PickerOption> => ({
              kind: 'ready',
              items: accounts.map((a) => ({ id: a.id, label: a.name })),
            })),
            catchError((error: unknown) =>
              of<Load<PickerOption>>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<Load<PickerOption>>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(this.#destroyRef),
      )
      .subscribe((load) => this.#accounts.set(load));
  }

  /**
   * Templates follow the chosen account. A template chosen earlier (or restored after a
   * session end) stays only if the new account still offers it.
   */
  #watchTemplates(): void {
    const template = this.form.controls.template_id;
    toObservable(computed(() => ({ account: this.#accountId(), n: this.#templatesReload() })))
      .pipe(
        switchMap(({ account }) => {
          if (!account) return of(null);
          return this.#data.sendableTemplates(account).pipe(
            map((templates): Load<PickerOption> => ({
              kind: 'ready',
              items: templates.map((t) => ({ id: t.id, label: templateOptionLabel(t) })),
            })),
            catchError((error: unknown) =>
              of<Load<PickerOption>>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<Load<PickerOption>>({ kind: 'loading' }),
          );
        }),
        takeUntilDestroyed(this.#destroyRef),
      )
      .subscribe((load) => {
        this.#templates.set(load);
        if (load?.kind === 'loading') return;
        const offered = load ? this.#withCurrent(load, 'template') : [];
        if (template.value && !offered.some((t) => t.id === template.value)) {
          template.setValue('');
        }
      });
  }
}
