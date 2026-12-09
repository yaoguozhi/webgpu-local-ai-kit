import type { RagChunkRecord } from './types';

export interface ChunkOptions {
  chunkSize?: number;
  overlap?: number;
}

/**
 * Splits markdown or plain text into overlapping semantic chunks suitable for
 * bilingual (ZH/EN) client-side embedding models.
 */
export function chunkMarkdownText(
  docId: string,
  title: string,
  content: string,
  options: ChunkOptions = {}
): RagChunkRecord[] {
  const chunkSize = options.chunkSize ?? 360;
  const overlap = options.overlap ?? 60;
  const normalized = content.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer = '';

  for (const para of paragraphs) {
    if (para.length > chunkSize) {
      if (buffer) {
        chunks.push(buffer);
        buffer = '';
      }
      let start = 0;
      while (start < para.length) {
        const slice = para.slice(start, start + chunkSize).trim();
        if (slice) chunks.push(slice);
        if (start + chunkSize >= para.length) break;
        start += Math.max(1, chunkSize - overlap);
      }
      continue;
    }

    const candidate = buffer ? `${buffer}\n\n${para}` : para;
    if (candidate.length <= chunkSize) {
      buffer = candidate;
    } else {
      if (buffer) chunks.push(buffer);
      const tail = overlap > 0 && buffer ? buffer.slice(-overlap).trim() : '';
      buffer = tail ? `${tail}\n\n${para}` : para;
    }
  }

  if (buffer) {
    chunks.push(buffer);
  }

  return chunks.map((text, index) => ({
    id: `${docId}::${index}`,
    docId,
    title,
    content: text,
    chunkIndex: index,
  }));
}
