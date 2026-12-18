import type { PermissionCode } from '../../core/permission-codes';
import type { Guide } from './guide.model';

/**
 * A guide is shown only to users who have its permission code (FE-HLP-3, FD-6), and the
 * codes its screens also need (for example Aagewan settings, which reads templates).
 */
export function canSeeGuide(guide: Guide, can: (code: PermissionCode) => boolean): boolean {
  return can(guide.permission) && (guide.alsoNeeds ?? []).every(can);
}

export function visibleGuides(
  guides: readonly Guide[],
  can: (code: PermissionCode) => boolean,
): Guide[] {
  return guides.filter((g) => canSeeGuide(g, can));
}
