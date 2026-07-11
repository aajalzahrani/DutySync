export async function collectPaginatedResults<T>(fetchPage: (cursor: T | null) => Promise<T[]>): Promise<T[]> {
  const result: T[] = [];
  let cursor: T | null = null;
  for (;;) {
    const page = await fetchPage(cursor);
    if (!page.length) return result;
    result.push(...page);
    cursor = page[page.length - 1];
  }
}

export function splitSchedulingWriteBatches<T>(items: T[], maximumBatchSize = 400): T[][] {
  if (!Number.isInteger(maximumBatchSize) || maximumBatchSize < 1 || maximumBatchSize > 500) throw new Error('Scheduling batch size must be between 1 and 500.');
  const batches: T[][] = [];
  for (let offset = 0; offset < items.length; offset += maximumBatchSize) batches.push(items.slice(offset, offset + maximumBatchSize));
  return batches;
}

export async function executeSchedulingWriteBatches<T>(input: { items: T[]; key: (item: T) => string; commit: (batch: T[]) => Promise<void>; maximumBatchSize?: number }): Promise<{ totalRequested: number; totalSucceeded: number; totalFailed: number; failedKeys: string[]; completedBatchCount: number; failedBatchCount: number }> {
  const result = { totalRequested: input.items.length, totalSucceeded: 0, totalFailed: 0, failedKeys: [] as string[], completedBatchCount: 0, failedBatchCount: 0 };
  for (const batch of splitSchedulingWriteBatches(input.items, input.maximumBatchSize)) {
    try {
      await input.commit(batch);
      result.totalSucceeded += batch.length;
      result.completedBatchCount += 1;
    } catch {
      result.totalFailed += batch.length;
      result.failedKeys.push(...batch.map(input.key));
      result.failedBatchCount += 1;
    }
  }
  return result;
}
