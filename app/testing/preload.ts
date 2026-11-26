/**
 * Loads the lazily loaded shell and campaigns pages before a page-level test file runs
 * them through the router. The first test of a file would otherwise also pay for loading
 * and compiling those chunks, which under a full parallel run can exceed the per-test time
 * limit. Call from `beforeAll`; it changes nothing the tests check.
 */
export async function preloadCampaignPages(): Promise<void> {
  await Promise.all([
    import('../src/app/ui/app-shell.component'),
    import('../src/app/features/foundation/sign-in.component'),
    import('../src/app/features/campaigns/campaigns-list.component'),
    import('../src/app/features/campaigns/new-campaign.component'),
    import('../src/app/features/campaigns/campaign-page.component'),
  ]);
}
