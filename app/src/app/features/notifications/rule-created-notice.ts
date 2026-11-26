import { Injectable, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

import { NoticeService } from '../../ui/notice.service';

const ID = 'rule-created';
export const RULE_CREATED_TEXT =
  'Rules start switched off. Preview and test it, then switch it on.';

/**
 * After creating a rule (FE-NTF-2): "Rules start switched off. …" in the shell's notice
 * area on that rule's page, and gone as soon as the user goes anywhere else.
 */
@Injectable({ providedIn: 'root' })
export class RuleCreatedNotice {
  readonly #notices = inject(NoticeService);
  #url: string | null = null;

  constructor() {
    inject(Router)
      .events.pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe((event) => {
        const path = event.urlAfterRedirects.split(/[?#]/)[0];
        if (this.#url !== null && path !== this.#url) {
          this.#url = null;
          this.#notices.remove(ID);
        }
      });
  }

  showOn(url: string): void {
    this.#url = url;
    this.#notices.show({ id: ID, order: 50, tone: 'info', lines: [{ text: RULE_CREATED_TEXT }] });
  }
}
