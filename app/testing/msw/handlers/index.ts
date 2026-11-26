import { campaignsHandlers } from './campaigns';
import { foundationHandlers } from './foundation';
import { recipientsHandlers } from './recipients';

/** Default handlers for every area; each feature task adds its own file here. */
export const handlers = [...foundationHandlers, ...campaignsHandlers, ...recipientsHandlers];
