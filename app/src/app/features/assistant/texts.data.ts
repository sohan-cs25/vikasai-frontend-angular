import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import type { CreateMessageTextVersionRequest } from '../../api/generated/models/create-message-text-version-request';
import type { MessageTextListResponse } from '../../api/generated/models/message-text-list-response';
import type { MessageTextVersion } from '../../api/generated/models/message-text-version';
import type { MessageTextVersionListResponse } from '../../api/generated/models/message-text-version-list-response';
import { MessageTextsService } from '../../api/generated/services/message-texts.service';
import type { ApiError } from '../../core/api-error';

/** FE-GOV-1: the second sentence of the not-ready warning. */
export const NOT_READY_NOTE = 'In production the bot says nothing until every text is approved.';
/** FE-GOV-2: who wrote a version with `created_by: null` (owner, 2026-12-18). */
export const SAMPLE_WRITER = "SEWA's sample";
/** FE-GOV-3. */
export const REPLACES_DRAFT = 'This replaces the open draft.';
export const BUTTONS_FIXED = 'Buttons cannot be added or removed.';
export const RENEWS_CONSENT_LABEL =
  "The use of members' data changed: ask everybody who agreed before to agree again";
/** FE-GOV-3: the confirmation of the consent tick (owner, 2026-12-18). */
export const RENEWS_CONSENT_CONFIRM =
  'Everybody who agreed before will be asked to agree again when this version is approved. Continue?';
/** FE-GOV-4. */
export const APPROVE_NOTE = 'Members get this version from now on.';
/** FE-GOV-4: shown to the draft's writer instead of [Approve this draft]. */
export const OWN_DRAFT_NOTE = 'You wrote this draft; another person must approve it.';
/** The contract's limit for a text (`CreateMessageTextVersionRequest.body`). */
export const MAX_TEXT_LENGTH = 4096;
/** WhatsApp's limit for a message with buttons (owner, 2026-12-18). */
export const MAX_BUTTON_TEXT_LENGTH = 1024;

/**
 * FE-GOV-3: how long a text may be: 1,024 characters with buttons (WhatsApp's limit for
 * an interactive message), else 4,096. The backend also keeps room for the values of the
 * placeholders; its `too_long` is shown at the field.
 */
export function textLimit(hasButtons: boolean): number {
  return hasButtons ? MAX_BUTTON_TEXT_LENGTH : MAX_TEXT_LENGTH;
}

/** FE-GOV-1: "3 texts are not approved yet. In production …". */
export function notReadyWarning(count: number): string {
  const what = count === 1 ? '1 text is' : `${count} texts are`;
  return `${what} not approved yet. ${NOT_READY_NOTE}`;
}

const PLACEHOLDER = /\{(\w+)\}/g;

/** FE-GOV-3 (AC-FE-GOV-2): the placeholders the body lost, in the text's order. */
export function missingPlaceholders(body: string, placeholders: readonly string[]): string[] {
  const kept = new Set([...body.matchAll(PLACEHOLDER)].map((m) => m[1]));
  return placeholders.filter((p) => !kept.has(p));
}

/** "Keep {name} in the text." / "Keep {name} and {village} in the text." */
export function keepPlaceholdersMessage(missing: readonly string[]): string {
  const names = missing.map((p) => `{${p}}`);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `Keep ${list} in the text.`;
}

/** A piece of a text: plain, or a placeholder to highlight (FE-GOV-2: never filled in). */
export interface TextPart {
  readonly text: string;
  readonly placeholder: boolean;
}

/** Splits a body into plain text and its placeholders such as `{name}`. */
export function textParts(body: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of body.matchAll(PLACEHOLDER)) {
    if (m.index > last) parts.push({ text: body.slice(last, m.index), placeholder: false });
    parts.push({ text: m[0], placeholder: true });
    last = m.index + m[0].length;
  }
  if (last < body.length) parts.push({ text: body.slice(last), placeholder: false });
  return parts;
}

/** The buttons of a version as name and title, in the version's order. */
export function buttonsOf(v: MessageTextVersion): { name: string; title: string }[] {
  return Object.entries(v.buttons).map(([name, title]) => ({ name, title }));
}

/** FE-GOV-4: `409 same_person` or `not_a_draft`; the page shows the message and reloads. */
export function approveRefused(error: ApiError): boolean {
  return (
    error.status === 409 &&
    error.details.some((d) => d.code === 'same_person' || d.code === 'not_a_draft')
  );
}

/** The bot's texts (component 14, FE-GOV-1..4), through the generated client. */
@Injectable({ providedIn: 'root' })
export class TextsData {
  readonly #api = inject(MessageTextsService);

  /** FE-GOV-1: every text, in the order of the conversation, and `ready`. */
  list(): Observable<MessageTextListResponse> {
    return this.#api.listTextsApiV1MessageTextsGet();
  }

  /** FE-GOV-2: a text's versions, newest first. */
  versions(key: string): Observable<MessageTextVersionListResponse> {
    return this.#api.listVersionsApiV1MessageTextsKeyVersionsGet({ key });
  }

  /** FE-GOV-3: a new draft; it replaces the open one. */
  create(key: string, body: CreateMessageTextVersionRequest): Observable<MessageTextVersion> {
    return this.#api.createVersionApiV1MessageTextsKeyVersionsPost({ key, body });
  }

  /** FE-GOV-4: approve the draft; no body is sent. */
  approve(key: string, versionNo: number): Observable<MessageTextVersion> {
    return this.#api.approveVersionApiV1MessageTextsKeyVersionsVersionNoApprovePost({
      key,
      version_no: versionNo,
    });
  }
}
