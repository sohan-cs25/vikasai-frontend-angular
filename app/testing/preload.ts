/**
 * Loads the lazily loaded shell and feature pages before a page-level test file runs
 * them through the router. The first test of a file would otherwise also pay for loading
 * and compiling those chunks, which under a full parallel run can exceed the per-test time
 * limit. Call from `beforeAll`; it changes nothing the tests check.
 */
export async function preloadPages(): Promise<void> {
  await Promise.all([
    import('../src/app/ui/app-shell.component'),
    import('../src/app/features/foundation/sign-in.component'),
    import('../src/app/features/campaigns/campaigns-list.component'),
    import('../src/app/features/campaigns/new-campaign.component'),
    import('../src/app/features/campaigns/campaign-page.component'),
    import('../src/app/features/notifications/rules-list.component'),
    import('../src/app/features/notifications/rule-form.component'),
    import('../src/app/features/notifications/executions-list.component'),
    import('../src/app/features/notifications/execution-page.component'),
    import('../src/app/features/contacts/contacts-list.component'),
    import('../src/app/features/contacts/new-contact.component'),
    import('../src/app/features/contacts/contact-page.component'),
    import('../src/app/features/contacts/import.component'),
    import('../src/app/features/contacts/import-result.component'),
    import('../src/app/features/contacts/tags-page.component'),
    import('../src/app/features/contacts/audiences-list.component'),
    import('../src/app/features/contacts/audience-page.component'),
    import('../src/app/features/templates/templates-list.component'),
    import('../src/app/features/templates/template-page.component'),
    import('../src/app/features/templates/template-editor.component'),
    import('../src/app/features/admin/users-page.component'),
    import('../src/app/features/admin/roles-page.component'),
    import('../src/app/features/admin/business-settings.component'),
    import('../src/app/features/admin/whatsapp-accounts.component'),
    import('../src/app/features/admin/api-clients.component'),
    import('../src/app/features/admin/audit-page.component'),
    import('../src/app/features/admin/failed-work.component'),
    import('../src/app/features/help/help-index.component'),
    import('../src/app/features/help/guide-page.component'),
  ]);
}
