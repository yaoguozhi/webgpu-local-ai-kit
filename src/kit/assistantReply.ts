import type { ChatTurn } from './types';

export function getReplyInterruption(turn: ChatTurn) {
  if (turn.interrupted || turn.metrics?.finishReason === 'abort') return 'cancelled';
  if (!turn.metrics) return;
  if (turn.metrics.finishReason === 'length') return 'length';
  if (turn.thinking?.pending) return 'thinking';
}

// Both inference paths supply the entire response so far, including partial tags.
export function parseAssistantReply(
  text: string,
  streaming: boolean
): Pick<ChatTurn, 'content' | 'thinking'> {
  const lastAngle = text.lastIndexOf('<');
  if (streaming && lastAngle >= 0 && text.length - lastAngle < '</think>'.length) {
    const tail = text.slice(lastAngle).toLowerCase();
    if ('<think'.startsWith(tail) || '</think'.startsWith(tail)) text = text.slice(0, lastAngle);
  }
  if (!/<\/?think\s*>/i.test(text)) return { content: text, thinking: undefined };

  let content = '';
  let thoughts = '';
  let depth = 0;
  let cursor = 0;
  let codeDelimiter = '';

  // Ignore escaped tags and literal examples inside Markdown code spans and fences.
  for (const match of text.matchAll(/\\[\\`<]|`+|^ {0,3}~{3,}|<\/?think\s*>/gim)) {
    const token = match[0].trimStart();
    if (token.startsWith('\\')) continue;
    if (!token.startsWith('<')) {
      if (!codeDelimiter) codeDelimiter = token;
      else if (token === codeDelimiter || (codeDelimiter.length >= 3 && token.startsWith(codeDelimiter))) {
        codeDelimiter = '';
      }
      continue;
    }
    if (codeDelimiter) continue;

    const segment = text.slice(cursor, match.index);
    if (depth > 0) thoughts += segment;
    else content += segment;
    cursor = match.index + token.length;

    if (token.startsWith('</')) {
      depth = Math.max(0, depth - 1);
    } else {
      if (depth === 0 && thoughts) thoughts += '\n\n';
      depth += 1;
    }
  }

  if (depth > 0) thoughts += text.slice(cursor);
  else content += text.slice(cursor);
  if (cursor > 0) content = content.trim() ? content.replace(/^[\r\n]+/, '') : '';
  const pending = depth > 0;
  const reasoning = thoughts.trim();
  return {
    content,
    thinking: pending || reasoning ? { text: reasoning, pending } : undefined,
  };
}
