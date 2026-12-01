import { parentPort } from 'node:worker_threads';
import bcrypt from 'bcryptjs';
import { z } from 'zod';

const jobSchema = z.discriminatedUnion('operation', [
  z
    .object({
      id: z.number().int(),
      operation: z.literal('hash'),
      value: z.string(),
      rounds: z.number().int().min(4).max(14),
    })
    .strict(),
  z
    .object({
      id: z.number().int(),
      operation: z.literal('compare'),
      value: z.string(),
      hash: z.string(),
    })
    .strict(),
]);

if (!parentPort) throw new Error('Password worker requires a worker thread');
parentPort.on('message', (input: unknown) => {
  const parsed = jobSchema.safeParse(input);
  if (!parsed.success) return;
  const job = parsed.data;
  try {
    const result =
      job.operation === 'hash'
        ? bcrypt.hashSync(job.value, job.rounds)
        : bcrypt.compareSync(job.value, job.hash);
    parentPort?.postMessage({ id: job.id, result });
  } catch {
    parentPort?.postMessage({ id: job.id, error: 'PASSWORD_HASH_FAILED' });
  }
});
