import { AsyncLocalStorage } from 'node:async_hooks';

import type { EnvironmentContext } from '@/modules/access/pbac/engine/pbac.types';

const storage = new AsyncLocalStorage<EnvironmentContext>();

export function runWithPolicyEnvironment<T>(environment: EnvironmentContext, run: () => T): T {
  return storage.run(environment, run);
}

export function policyEnvironment(fallback?: EnvironmentContext): EnvironmentContext {
  return storage.getStore() ?? fallback ?? { currentTime: new Date() };
}
