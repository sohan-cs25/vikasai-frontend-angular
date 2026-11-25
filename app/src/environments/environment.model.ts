/** Build-time settings (architecture.md §7). The front end holds no secrets. */
export interface Environment {
  /**
   * Origin of the backend API. Contract paths already start with `/api/v1`, so this is
   * only the origin; an empty string means the app's own origin.
   */
  readonly apiBaseUrl: string;
}
