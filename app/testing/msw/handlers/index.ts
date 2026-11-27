import { audiencesHandlers } from './audiences';
import { campaignsHandlers } from './campaigns';
import { contactsHandlers, importsHandlers } from './contacts';
import { deliveriesHandlers } from './deliveries';
import { executionsHandlers } from './executions';
import { foundationHandlers } from './foundation';
import { launchHandlers } from './launch';
import {
  contactKeysHandlers,
  notificationsHandlers,
  ruleToolsHandlers,
  usersHandlers,
} from './notifications';
import { recipientsHandlers } from './recipients';
import { templatesHandlers } from './templates';

/** Default handlers for every area; each feature task adds its own file here. */
export const handlers = [
  ...foundationHandlers,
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
  ...contactsHandlers,
  ...audiencesHandlers,
  ...importsHandlers,
];
