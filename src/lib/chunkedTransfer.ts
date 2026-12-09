export const SAFE_BOT_CHUNK_BYTES = 19 * 1024 * 1024;

export interface FileSlicePlan {
  chunkIndex: number;
  start: number;
  end: number;
  size: number;
}

export function buildChunkPlan(totalSize: number, chunkSize = SAFE_BOT_CHUNK_BYTES): FileSlicePlan[] {
  if (totalSize <= 0) return [];
  const plans: FileSlicePlan[] = [];
  let offset = 0;
  let index = 0;
  while (offset < totalSize) {
    const end = Math.min(offset + chunkSize, totalSize);
    plans.push({ chunkIndex: index, start: offset, end, size: end - offset });
    offset = end;
    index += 1;
  }
  return plans;
}

export function getFileChunkBlob(file: File, plan: FileSlicePlan): Blob {
  return file.slice(plan.start, plan.end, "application/octet-stream");
}
