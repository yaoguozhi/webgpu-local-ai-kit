export function estimateTokenCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const cjkCount = (trimmed.match(/[\u3400-\u9fff\uf900-\ufaff]/g) ?? []).length;
  const nonCjk = trimmed.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, ' ').trim();
  const wordCount = nonCjk ? nonCjk.split(/\s+/).length : 0;
  return Math.max(1, Math.round(cjkCount * 0.85 + wordCount * 1.3));
}

export function estimateMessagesTokens(
  messages: ReadonlyArray<{ role?: string; content: string }>
): number {
  if (messages.length === 0) return 0;
  // Account for per-message chat template special tokens (~4 tokens per turn)
  const contentSum = messages.reduce((sum, msg) => sum + estimateTokenCount(msg.content), 0);
  return contentSum + messages.length * 4;
}

export function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}
