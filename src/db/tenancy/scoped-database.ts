import type { Database, DatabaseTransaction } from '@/config/db';

type Executor = Database | DatabaseTransaction;
type Replay = (database: Executor) => unknown;
type TransactionConfig = Parameters<Database['transaction']>[1];
type UnitOfWork = <T>(
  callback: (tx: DatabaseTransaction) => Promise<T>,
  config?: TransactionConfig,
) => Promise<T>;

/**
 * Preserve Drizzle's lazy query API while executing each awaited statement in a
 * short RLS transaction. SQL construction/introspection never reserves a pool slot.
 * Multi-statement writes must use transaction(), not independent awaited queries.
 */
export function createScopedDatabase(database: Database, unitOfWork: UnitOfWork): Database {
  function wrap(sample: object, replay: Replay): object {
    const execute = () => unitOfWork(async (tx) => await replay(tx));
    return new Proxy(sample, {
      /**
       * Retrieves the target value.
       * @param target - Input parameter.
       * @param key - Input parameter.
       */
      get(target, key) {
        if (key === 'then') {
          if (typeof Reflect.get(target, key) !== 'function') return undefined;
          return (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
            execute().then(resolve, reject);
        }
        if (key === 'catch')
          return (reject: (error: unknown) => unknown) => execute().catch(reject);
        if (key === 'finally') return (callback: () => void) => execute().finally(callback);
        const value: unknown = Reflect.get(target, key);
        if (typeof value !== 'function') return value;
        // These functions only inspect SQL; they must remain usable in subqueries.
        if (key === 'getSQL' || key === 'toSQL' || key === 'shouldOmitSQLParens')
          return value.bind(target);
        if (key === 'iterator')
          return () => {
            throw new Error('Streaming queries require an explicit tenant transaction');
          };
        return (...args: unknown[]) => {
          const nextReplay: Replay = (tx) => {
            const receiver = replay(tx);
            if (!receiver || (typeof receiver !== 'object' && typeof receiver !== 'function'))
              throw new Error('Invalid scoped query receiver');
            const method: unknown = Reflect.get(receiver, key);
            if (typeof method !== 'function') throw new Error('Invalid scoped query method');
            return Reflect.apply(method, receiver, args);
          };
          // Prepared queries execute immediately; never call their execute on the pool.
          if (key === 'execute' && target !== database)
            return unitOfWork(async (tx) => await nextReplay(tx));
          const result: unknown = Reflect.apply(value, target, args);
          if (result && typeof result === 'object') return wrap(result, nextReplay);
          return result;
        };
      },
    });
  }
  const scoped = wrap(database, (tx) => tx);
  return new Proxy(scoped, {
    /**
     * Retrieves the target value.
     * @param target - Input parameter.
     * @param key - Input parameter.
     */
    get(target, key) {
      if (key === 'transaction')
        return (
          callback: (tx: DatabaseTransaction) => Promise<unknown>,
          config?: TransactionConfig,
        ) => unitOfWork(callback, config);
      // Do not expose an unscoped underlying driver through the repository handle.
      if (key === '$client' || key === 'session')
        throw new Error('Use an explicit tenant transaction');
      return Reflect.get(target, key);
    },
  }) as Database;
}
