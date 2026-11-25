/**
 * Every permission code the contract names (`x-permission` in contract/openapi.yaml,
 * 0.3.1). The UI is gated by these codes only, never by role name (constitution §4.2).
 */
export const PERMISSION_CODES = [
  'api_clients.manage',
  'audiences.manage',
  'audiences.read',
  'audit.read',
  'business_settings.manage',
  'business_settings.read',
  'campaigns.control',
  'campaigns.launch',
  'campaigns.read',
  'campaigns.write',
  'contacts.export',
  'contacts.read',
  'contacts.write',
  'notifications.manage',
  'notifications.read',
  'ops.read',
  'templates.manage',
  'templates.read',
  'templates.sync',
  'users.manage',
  'users.read',
  'weather.manage',
  'weather.read',
  'weather.trigger',
  'whatsapp_accounts.manage',
  'whatsapp_accounts.read',
] as const;

export type PermissionCode = (typeof PERMISSION_CODES)[number];
