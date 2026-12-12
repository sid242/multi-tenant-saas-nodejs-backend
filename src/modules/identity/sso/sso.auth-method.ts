/**
 * Auth methods that satisfy a workspace's mandatory SSO policy.
 * Use an allow-list so a new sign-in method is never accepted by accident.
 */
const SSO_SATISFYING_AUTH_METHODS: ReadonlySet<string> = new Set(['SSO']);

/** True when a session was created through the workspace's identity provider. */
export function isSsoAuthMethod(authMethod: string | undefined | null): boolean {
  return SSO_SATISFYING_AUTH_METHODS.has(authMethod ?? '');
}
