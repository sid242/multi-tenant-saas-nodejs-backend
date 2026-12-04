import { logger } from '@/config/logger';

import { EncryptedDbSecretStore } from './encrypted-db.store';
import type { SecretStore } from './secret-store.interface';

interface AwsSecretsManagerModule {
  SecretsManagerClient: new (config: Record<string, unknown>) => {
    send: (command: unknown) => Promise<{ SecretString?: string }>;
  };
  GetSecretValueCommand: new (input: { SecretId: string }) => unknown;
  CreateSecretCommand: new (input: { Name: string; SecretString: string }) => unknown;
  PutSecretValueCommand: new (input: { SecretId: string; SecretString: string }) => unknown;
  DeleteSecretCommand: new (input: {
    SecretId: string;
    ForceDeleteWithoutRecovery: boolean;
  }) => unknown;
}

async function loadAwsSecretsSdk(): Promise<AwsSecretsManagerModule | null> {
  try {
    // @ts-expect-error Optional dependency @aws-sdk/client-secrets-manager
    const mod: unknown = await import('@aws-sdk/client-secrets-manager').catch(() => null);
    if (!mod || typeof mod !== 'object') return null;
    return mod as AwsSecretsManagerModule;
  } catch {
    return null;
  }
}

/**
 * AWS Secrets Manager Driver.
 * Dynamically utilizes @aws-sdk/client-secrets-manager when available,
 * otherwise transparently delegates to EncryptedDbSecretStore.
 */
export class AwsSecretsManagerStore implements SecretStore {
  private fallbackStore = new EncryptedDbSecretStore();

  /**
   * Retrieves the target value.
   * @param ref - Input parameter.
   */
  async get(ref: string): Promise<string | null> {
    try {
      const awsSdk = await loadAwsSecretsSdk();
      if (!awsSdk) {
        return this.fallbackStore.get(ref);
      }

      const { SecretsManagerClient, GetSecretValueCommand } = awsSdk;
      const client = new SecretsManagerClient({});
      const response = await client.send(new GetSecretValueCommand({ SecretId: ref }));
      return response.SecretString ?? null;
    } catch {
      return this.fallbackStore.get(ref);
    }
  }

  /**
   * Handles put.
   * @param name - Input parameter.
   * @param value - Input parameter.
   * @param tenantId - Input parameter.
   */
  async put(name: string, value: string, tenantId?: string): Promise<string> {
    try {
      const awsSdk = await loadAwsSecretsSdk();
      if (!awsSdk) {
        return this.fallbackStore.put(name, value, tenantId);
      }

      const { SecretsManagerClient, CreateSecretCommand, PutSecretValueCommand } = awsSdk;

      const client = new SecretsManagerClient({});
      const secretId = `tenants/${tenantId ?? 'default'}/${name}`;

      try {
        await client.send(
          new CreateSecretCommand({
            Name: secretId,
            SecretString: value,
          }),
        );
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'ResourceExistsException') {
          await client.send(
            new PutSecretValueCommand({
              SecretId: secretId,
              SecretString: value,
            }),
          );
        } else {
          throw err;
        }
      }

      return secretId;
    } catch (err: unknown) {
      logger.warn(
        { err },
        'AWS Secrets Manager not accessible, persisting to encrypted DB fallback',
      );
      return this.fallbackStore.put(name, value, tenantId);
    }
  }

  /**
   * Deletes the target value.
   * @param ref - Input parameter.
   */
  async delete(ref: string): Promise<void> {
    try {
      const awsSdk = await loadAwsSecretsSdk();
      if (!awsSdk) {
        return this.fallbackStore.delete(ref);
      }

      const { SecretsManagerClient, DeleteSecretCommand } = awsSdk;
      const client = new SecretsManagerClient({});
      await client.send(
        new DeleteSecretCommand({ SecretId: ref, ForceDeleteWithoutRecovery: true }),
      );
    } catch {
      await this.fallbackStore.delete(ref);
    }
  }
}
