import { Directive, TemplateRef, ViewContainerRef, effect, inject, input } from '@angular/core';

import type { PermissionCode } from './permission-codes';
import { PermissionService } from './permission.service';

/**
 * Shows its element only when the user has the permission code (FE-FND-8):
 * `<button *appCan="'campaigns.write'">New campaign</button>`. Hiding is guidance only;
 * the backend still decides (constitution §4.1).
 */
@Directive({ selector: '[appCan]' })
export class CanDirective {
  readonly appCan = input.required<PermissionCode>();

  readonly #template = inject(TemplateRef<unknown>);
  readonly #container = inject(ViewContainerRef);
  readonly #permissions = inject(PermissionService);

  constructor() {
    effect(() => {
      const allowed = this.#permissions.can(this.appCan());
      if (allowed && this.#container.length === 0) {
        this.#container.createEmbeddedView(this.#template);
      } else if (!allowed) {
        this.#container.clear();
      }
    });
  }
}
