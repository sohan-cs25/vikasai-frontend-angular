import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import type { AagewanListResponse } from '../../api/generated/models/aagewan-list-response';
import type { AagewanResponse } from '../../api/generated/models/aagewan-response';
import type { AagewanSettingsRequest } from '../../api/generated/models/aagewan-settings-request';
import type { AagewanSettingsResponse } from '../../api/generated/models/aagewan-settings-response';
import type { CoverageResponse } from '../../api/generated/models/coverage-response';
import type { CreateAagewanRequest } from '../../api/generated/models/create-aagewan-request';
import type { InchargeItem } from '../../api/generated/models/incharge-item';
import type { InchargeResponse } from '../../api/generated/models/incharge-response';
import type { PlaceResponse } from '../../api/generated/models/place-response';
import type { SignInCodeResponse } from '../../api/generated/models/sign-in-code-response';
import type { TemplateCategory } from '../../api/generated/models/template-category';
import type { TemplateResponse } from '../../api/generated/models/template-response';
import type { UpdateAagewanRequest } from '../../api/generated/models/update-aagewan-request';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import { AagewansAndCasesService } from '../../api/generated/services/aagewans-and-cases.service';
import { LocationsService } from '../../api/generated/services/locations.service';
import { TemplatesService } from '../../api/generated/services/templates.service';
import { WhatsAppAccountsService } from '../../api/generated/services/whats-app-accounts.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';

/** FE-AGW-5: the tick she must have agreed to. */
export const CONSENT_TEXT = 'She agreed to get messages from SEWA on WhatsApp';
/** FE-AGW-5: asked before switching an Aagewan off. */
export const SWITCH_OFF_WARNING = 'Her open cases stay with her until you reassign them.';
/** FE-AGW-6. */
export const CASES_DO_NOT_MOVE = 'Cases already open do not move.';
/** FE-AGW-7: said before a sign-in code is made. */
export const CODE_WARNING =
  'Call her on her registered number and read the code out. Never give it to anybody who calls you.';
/** FE-AGW-7. */
export const CODE_WORKS_ONCE = 'It works once, for 10 minutes.';
/** FE-AGW-9. */
export const TEMPLATES_SUBMIT_NOTHING = 'Choosing a template submits nothing to Meta.';
export const WRITE_ONCE_FIRST =
  'Each Aagewan must write to this number once before free messages reach her there.';

/** The four template choices of Aagewan settings (FE-AGW-9) and the category each takes. */
export const SETTINGS_TEMPLATES: readonly {
  readonly key: keyof Pick<
    AagewanSettingsRequest,
    'case_template_id' | 'code_template_id' | 'closing_template_id' | 'deletion_notice_template_id'
  >;
  readonly label: string;
  readonly hint: string;
  readonly category: TemplateCategory;
}[] = [
  {
    key: 'case_template_id',
    label: 'Case template',
    hint: 'Tells an Aagewan about a case when she has not written for 24 hours.',
    category: 'utility',
  },
  {
    key: 'code_template_id',
    label: 'Sign-in code template',
    hint: 'Sends an Aagewan her sign-in code.',
    category: 'authentication',
  },
  {
    key: 'closing_template_id',
    label: 'Closing template',
    hint: 'Tells a member her case is solved after 24 hours. None: she is not told then.',
    category: 'utility',
  },
  {
    key: 'deletion_notice_template_id',
    label: 'Deletion notice template',
    hint: 'Tells a member her saved details will be deleted in 48 hours. None: such a deletion waits until she can be told.',
    category: 'utility',
  },
];

/** Aagewans, their villages, sign-in codes, Incharges and settings (component 12). */
@Injectable({ providedIn: 'root' })
export class AagewansData {
  readonly #api = inject(AagewansAndCasesService);
  readonly #locations = inject(LocationsService);
  readonly #templates = inject(TemplatesService);
  readonly #accounts = inject(WhatsAppAccountsService);

  /** One page of Aagewans by name (FE-AGW-5); `active` null: all. */
  list(active: boolean | null, page: number, pageSize: number): Observable<AagewanListResponse> {
    return this.#api.listAagewansApiV1AagewansGet({ active, page, page_size: pageSize });
  }

  /** Every Aagewan (or only the active ones), for pickers and for one Aagewan's page. */
  all(active: boolean | null = null): Observable<AagewanResponse[]> {
    return allPages((page) => this.list(active, page, MAX_PAGE_SIZE));
  }

  /**
   * One Aagewan: the contract has no `GET /aagewans/{id}`, so she is found in the list
   * (by id); undefined when she is not there.
   */
  one(id: string): Observable<AagewanResponse | undefined> {
    return this.all().pipe(map((list) => list.find((a) => a.id === id)));
  }

  create(body: CreateAagewanRequest): Observable<AagewanResponse> {
    return this.#api.createAagewanApiV1AagewansPost({ body });
  }

  update(id: string, body: UpdateAagewanRequest): Observable<AagewanResponse> {
    return this.#api.updateAagewanApiV1AagewansAagewanIdPatch({ aagewan_id: id, body });
  }

  coverage(id: string): Observable<CoverageResponse> {
    return this.#api.getCoverageApiV1AagewansAagewanIdCoverageGet({ aagewan_id: id });
  }

  /** FE-AGW-6: the whole list of her villages. */
  saveCoverage(id: string, villageIds: readonly string[]): Observable<CoverageResponse> {
    return this.#api.putCoverageApiV1AagewansAagewanIdCoveragePut({
      aagewan_id: id,
      body: { village_ids: [...villageIds] },
    });
  }

  /** FE-AGW-7: a new code; shown once, never kept. */
  signInCode(id: string): Observable<SignInCodeResponse> {
    return this.#api.giveSignInCodeApiV1AagewansAagewanIdSignInCodePost({ aagewan_id: id });
  }

  incharges(): Observable<InchargeResponse[]> {
    return this.#api.getInchargesApiV1InchargeAssignmentsGet().pipe(map((r) => r.results));
  }

  /** FE-AGW-8: the whole list, one Incharge per district at most. */
  saveIncharges(assignments: readonly InchargeItem[]): Observable<InchargeResponse[]> {
    return this.#api
      .putInchargesApiV1InchargeAssignmentsPut({ body: { assignments: [...assignments] } })
      .pipe(map((r) => r.results));
  }

  /** FE-AGW-8: every active district, by name. */
  districts(): Observable<PlaceResponse[]> {
    return allPages((page) =>
      this.#locations.listLocationsApiV1LocationsGet({
        level: 'district',
        active: true,
        page,
        page_size: MAX_PAGE_SIZE,
      }),
    );
  }

  settings(): Observable<AagewanSettingsResponse> {
    return this.#api.getAagewanSettingsApiV1AagewanSettingsGet();
  }

  saveSettings(body: AagewanSettingsRequest): Observable<AagewanSettingsResponse> {
    return this.#api.putAagewanSettingsApiV1AagewanSettingsPut({ body });
  }

  /** FE-AGW-9: the approved templates, every account. */
  approvedTemplates(): Observable<TemplateResponse[]> {
    return allPages((page) =>
      this.#templates.listTemplatesApiV1TemplatesGet({
        status: 'approved',
        page,
        page_size: MAX_PAGE_SIZE,
      }),
    );
  }

  /** FE-AGW-9: the WhatsApp accounts in use. */
  accounts(): Observable<WhatsAppAccountResponse[]> {
    return allPages((page) =>
      this.#accounts.listAccountsApiV1WhatsappAccountsGet({ page, page_size: MAX_PAGE_SIZE }),
    );
  }
}
