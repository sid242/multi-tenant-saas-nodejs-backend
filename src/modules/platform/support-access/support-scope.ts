/**
 * Identify scopes that require write permission and independent support approval.
 * @param scope Requested support access scope.
 * @returns Whether the scope permits writes.
 */
export function requiresSupportWriteAccess(
  scope: 'READ_ONLY' | 'ASSIST' | 'FULL' | 'FULL_ADMIN',
): boolean {
  return scope !== 'READ_ONLY';
}
