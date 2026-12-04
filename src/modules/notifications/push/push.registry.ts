import type { PushChannel, PushProvider } from './push.types';
import { webPushProvider } from './webpush.provider';

const providers = new Map<PushChannel, PushProvider>([['webpush', webPushProvider]]);

/**
 * Retrieves push provider.
 * @param channel - Input parameter.
 */
export function getPushProvider(channel: PushChannel): PushProvider | undefined {
  return providers.get(channel);
}

/**
 * Registers push provider.
 * @param provider - Input parameter.
 */
export function registerPushProvider(provider: PushProvider): void {
  providers.set(provider.channel, provider);
}
