import { campaignsHandlers } from './campaigns';
import { deliveriesHandlers } from './deliveries';
import { executionsHandlers } from './executions';
import { foundationHandlers } from './foundation';
import { launchHandlers } from './launch';
import { notificationsHandlers } from './notifications';
import { recipientsHandlers } from './recipients';

/** Default handlers for every area; each feature task adds its own file here. */
export const handlers = [
  ...foundationHandlers,
  ...campaignsHandlers,
  ...recipientsHandlers,
  ...launchHandlers,
  ...deliveriesHandlers,
  ...notificationsHandlers,
  ...executionsHandlers,
];
