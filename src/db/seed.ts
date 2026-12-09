import { isSeedCliEntrypoint, runSeedDemoCli } from './seed/demo';

// Re-export demo seed for backward compatibility with db:seed
export * from './seed/demo';

if (isSeedCliEntrypoint(import.meta.url)) {
  void runSeedDemoCli();
}
