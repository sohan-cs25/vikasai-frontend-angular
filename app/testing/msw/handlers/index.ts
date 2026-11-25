import { campaignsHandlers } from './campaigns';
import { foundationHandlers } from './foundation';

/** Default handlers for every area; each feature task adds its own file here. */
export const handlers = [...foundationHandlers, ...campaignsHandlers];
