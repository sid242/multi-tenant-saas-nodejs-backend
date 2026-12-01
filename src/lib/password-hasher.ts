import { existsSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { z } from 'zod';

import { env } from '@/config/env';

import { AppError } from './errors';

type HashInput =
  | { operation: 'hash'; value: string; rounds: number }
  | { operation: 'compare'; value: string; hash: string };
type Job = {
  id: number;
  input: HashInput;
  resolve: (result: string | boolean) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
};
type Slot = { worker: Worker; job?: Job };
const responseSchema = z.union([
  z.object({ id: z.number().int(), result: z.union([z.string(), z.boolean()]) }).strict(),
  z.object({ id: z.number().int(), error: z.literal('PASSWORD_HASH_FAILED') }).strict(),
]);

function workerEntry(): URL {
  // Source execution and all tsup entry points (including dist/db/seed.js).
  for (const relative of [
    './password-worker.ts',
    './lib/password-worker.js',
    '../lib/password-worker.js',
    './password-worker.js',
  ]) {
    const candidate = new URL(relative, import.meta.url);
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('Password worker entry is missing; rebuild the backend');
}

/** Bounded process-local CPU pool. Jobs contain credentials and are never logged. */
export class PasswordHashPool {
  private readonly slots = new Set<Slot>();
  private readonly queue: Job[] = [];
  private nextId = 0;
  private closed = false;

  constructor(
    private readonly concurrency = env.PASSWORD_HASH_WORKERS,
    private readonly maxQueue = env.PASSWORD_HASH_MAX_QUEUE,
  ) {
    if (
      !Number.isInteger(concurrency) ||
      concurrency < 1 ||
      !Number.isInteger(maxQueue) ||
      maxQueue < 1
    )
      throw new Error('Invalid password pool bounds');
  }

  run(input: HashInput): Promise<string | boolean> {
    if (
      input.value.length > 8192 ||
      (input.operation === 'compare' && input.hash.length > 256) ||
      (input.operation === 'hash' &&
        (!Number.isInteger(input.rounds) || input.rounds < 4 || input.rounds > 14))
    )
      return Promise.reject(AppError.badRequest('Invalid credential input'));
    if (this.closed || this.queue.length >= this.maxQueue)
      return Promise.reject(
        AppError.serviceUnavailable('Authentication is busy. Please retry shortly.'),
      );
    return new Promise((resolve, reject) => {
      this.queue.push({ id: ++this.nextId, input, resolve, reject });
      this.dispatch();
    });
  }

  private dispatch(): void {
    while (this.queue.length > 0 && !this.closed) {
      let slot = Array.from(this.slots).find((entry) => !entry.job);
      if (!slot) {
        if (this.slots.size >= this.concurrency) return;
        try {
          slot = this.spawn();
        } catch {
          this.queue
            .shift()
            ?.reject(
              AppError.serviceUnavailable('Authentication is unavailable. Please retry shortly.'),
            );
          continue;
        }
      }
      const job = this.queue.shift();
      if (!job) return;
      slot.job = job;
      slot.worker.ref();
      const activeSlot = slot;
      job.timer = setTimeout(() => this.fail(activeSlot), env.PASSWORD_HASH_TIMEOUT_MS);
      job.timer.unref();
      try {
        slot.worker.postMessage({ ...job.input, id: job.id });
      } catch {
        this.fail(slot);
      }
    }
  }

  private spawn(): Slot {
    const slot: Slot = { worker: new Worker(workerEntry(), { execArgv: [] }) };
    this.slots.add(slot);
    slot.worker.on('message', (message: unknown) => {
      const result = responseSchema.safeParse(message);
      const job = slot.job;
      if (!job) return;
      if (!result.success || result.data.id !== job.id) {
        this.fail(slot);
        return;
      }
      clearTimeout(job.timer);
      slot.job = undefined;
      slot.worker.unref();
      if ('result' in result.data) job.resolve(result.data.result);
      else
        job.reject(
          AppError.serviceUnavailable('Authentication is unavailable. Please retry shortly.'),
        );
      this.dispatch();
    });
    slot.worker.on('error', () => this.fail(slot));
    slot.worker.on('exit', () => this.fail(slot));
    slot.worker.unref();
    return slot;
  }

  private fail(slot: Slot): void {
    if (!this.slots.delete(slot)) return;
    if (slot.job) {
      clearTimeout(slot.job.timer);
      slot.job.reject(
        AppError.serviceUnavailable('Authentication is unavailable. Please retry shortly.'),
      );
      slot.job = undefined;
    }
    void slot.worker.terminate();
    this.dispatch();
  }

  getStats() {
    return {
      workers: this.slots.size,
      active: Array.from(this.slots).filter((slot) => slot.job).length,
      queued: this.queue.length,
      capacity: this.concurrency,
    };
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const job of this.queue.splice(0))
      job.reject(AppError.serviceUnavailable('Authentication service is stopping'));
    const workers = Array.from(this.slots);
    for (const slot of workers) {
      clearTimeout(slot.job?.timer);
      slot.job?.reject(AppError.serviceUnavailable('Authentication service is stopping'));
      slot.job = undefined;
    }
    this.slots.clear();
    await Promise.allSettled(workers.map((slot) => slot.worker.terminate()));
  }
}

const pool = new PasswordHashPool();
export const closePasswordHashPool = () => pool.close();
export const getPasswordHashPoolStats = () => pool.getStats();
export const passwordHasher = {
  async hash(value: string, rounds = 12): Promise<string> {
    const result = await pool.run({ operation: 'hash', value, rounds });
    if (typeof result !== 'string') throw AppError.internal('Invalid password worker result');
    return result;
  },
  async compare(value: string, hash: string): Promise<boolean> {
    const result = await pool.run({ operation: 'compare', value, hash });
    if (typeof result !== 'boolean') throw AppError.internal('Invalid password worker result');
    return result;
  },
};
