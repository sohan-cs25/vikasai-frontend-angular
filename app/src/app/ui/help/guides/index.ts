import type { Guide } from '../guide.model';
import { AAGEWAN_GUIDES } from './aagewans';
import { ADMIN_GUIDES } from './admin';
import { ASSISTANT_GUIDES } from './assistant';
import { CAMPAIGN_GUIDES } from './campaigns';
import { CASE_GUIDES } from './cases';
import { CONTACT_GUIDES } from './contacts';
import { CONTENT_GUIDES } from './content';
import { CONVERSATION_GUIDES } from './conversations';
import { MEMBER_GUIDES } from './members';
import { NOTIFICATION_GUIDES } from './notifications';
import { PLACE_GUIDES } from './places';
import { TEMPLATE_GUIDES } from './templates';
import { WEATHER_GUIDES } from './weather';

/**
 * Every guide, in the order of components/08-help.md's guide list: within an area,
 * set-up guides in the order they must be followed (FE-HLP-1, FE-HLP-7).
 */
export const GUIDES: readonly Guide[] = [
  ...CAMPAIGN_GUIDES,
  ...NOTIFICATION_GUIDES,
  ...CONTACT_GUIDES,
  ...PLACE_GUIDES,
  ...MEMBER_GUIDES,
  ...TEMPLATE_GUIDES,
  ...WEATHER_GUIDES,
  ...CASE_GUIDES,
  ...AAGEWAN_GUIDES,
  ...CONVERSATION_GUIDES,
  ...ASSISTANT_GUIDES,
  ...CONTENT_GUIDES,
  ...ADMIN_GUIDES,
];

export function guideById(id: string): Guide | undefined {
  return GUIDES.find((g) => g.id === id);
}
