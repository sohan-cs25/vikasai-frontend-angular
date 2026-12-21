import { aagewansHandlers } from './aagewans';
import {
  accountsAdminHandlers,
  adminHandlers,
  apiClientsHandlers,
  grantsHandlers,
  opsHandlers,
} from './admin';
import { audiencesHandlers } from './audiences';
import { campaignsHandlers } from './campaigns';
import { casesHandlers } from './cases';
import { attributeValuesHandlers, contactsHandlers, importsHandlers } from './contacts';
import { deliveriesHandlers } from './deliveries';
import { executionsHandlers } from './executions';
import { foundationHandlers } from './foundation';
import { launchHandlers } from './launch';
import { membersHandlers } from './members';
import { placesHandlers } from './places';
import {
  contactKeysHandlers,
  notificationsHandlers,
  ruleToolsHandlers,
  usersHandlers,
} from './notifications';
import { recipientsHandlers } from './recipients';
import { templatesHandlers } from './templates';
import { accessReviewsHandlers } from './access-reviews';
import { contentHandlers } from './content';
import { conversationsHandlers } from './conversations';
import { interactionsHandlers } from './interactions';
import { termListsHandlers } from './term-lists';
import { textsHandlers } from './texts';
import { weatherHandlers } from './weather';

/** Default handlers for every area; each feature task adds its own file here. */
export const handlers = [
  ...foundationHandlers,
  // Before campaignsHandlers: the stored accounts answer `/whatsapp-accounts` (FE-ADM-5).
  ...accountsAdminHandlers,
  ...campaignsHandlers,
  ...recipientsHandlers,
  ...launchHandlers,
  ...deliveriesHandlers,
  ...notificationsHandlers,
  ...contactKeysHandlers,
  ...usersHandlers,
  ...ruleToolsHandlers,
  ...executionsHandlers,
  ...templatesHandlers,
  // Before contactsHandlers: `/contacts/imports` must not match `/contacts/:id`.
  ...importsHandlers,
  ...attributeValuesHandlers,
  ...contactsHandlers,
  ...audiencesHandlers,
  ...membersHandlers,
  ...placesHandlers,
  ...aagewansHandlers,
  ...casesHandlers,
  ...adminHandlers,
  ...grantsHandlers,
  ...apiClientsHandlers,
  ...opsHandlers,
  ...weatherHandlers,
  ...textsHandlers,
  ...termListsHandlers,
  ...accessReviewsHandlers,
  ...contentHandlers,
  ...conversationsHandlers,
  ...interactionsHandlers,
];
