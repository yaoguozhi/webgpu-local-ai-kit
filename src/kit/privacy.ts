import type {
  ChatMessage,
  RedactionEntry,
  SensitiveEntityKind,
} from './types';

// Whole-document / whole-prompt confidentiality tags (ignoring backtick-quoted doc examples like `[隐私]`).
// These mark entire prose passages as confidential and cannot be safely sent to public cloud via field redaction alone.
const CLASSIFICATION_TAG_REGEX = /(?:^|[^`])\[(?:隐私|保密|内网)\](?!`)/i;

interface EntityRule {
  kind: SensitiveEntityKind;
  label: string;
  pattern: RegExp;
  mask: (raw: string) => string;
}

const ENTITY_RULES: readonly EntityRule[] = [
  {
    kind: 'SECRET',
    label: '密钥凭证',
    pattern:
      /\b(?:sk-[A-Za-z0-9_-]{16,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g,
    mask: (raw) =>
      raw.length <= 10 ? `${raw.slice(0, 3)}****` : `${raw.slice(0, 5)}••••${raw.slice(-4)}`,
  },
  {
    kind: 'EMAIL',
    label: '电子邮箱',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    mask: (raw) => {
      const [local, domain] = raw.split('@');
      const head = local.length <= 2 ? local[0] ?? '*' : local.slice(0, 2);
      return `${head}***@${domain}`;
    },
  },
  {
    kind: 'ID_CARD',
    label: '身份证号',
    pattern:
      /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
    mask: (raw) => `${raw.slice(0, 4)}**********${raw.slice(-4)}`,
  },
  {
    kind: 'PHONE',
    label: '手机号码',
    pattern: /(?<!\d)1[3-9]\d{9}(?!\d)/g,
    mask: (raw) => `${raw.slice(0, 3)}****${raw.slice(-4)}`,
  },
  {
    kind: 'INTERNAL_IP',
    label: '内网 IP',
    pattern:
      /(?<!\d)(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})(?!\d)/g,
    mask: (raw) => {
      const parts = raw.split('.');
      return `${parts[0]}.${parts[1]}.*.*`;
    },
  },
];

// Trailing incomplete placeholder prefix during SSE streaming (e.g. "{{PHO" or "{INTERNAL_")
const TRAILING_PARTIAL_PLACEHOLDER_REGEX = /(?:\{\{?|\[\[?)[A-Z0-9_]{0,24}[}\]]?$/;

export function hasConfidentialClassificationTag(text: string): boolean {
  return CLASSIFICATION_TAG_REGEX.test(text);
}

export function hasRedactablePii(text: string): boolean {
  return ENTITY_RULES.some((rule) => {
    rule.pattern.lastIndex = 0;
    return rule.pattern.test(text);
  });
}

export function containsSensitiveData(text: string): boolean {
  return hasConfidentialClassificationTag(text) || hasRedactablePii(text);
}

export interface CloudRedactionSession {
  outboundMessages: ChatMessage[];
  entries: RedactionEntry[];
  totalReplacements: number;
  outboundUserPreview: string;
  restoreStreamText: (
    rawText: string,
    isFinal: boolean
  ) => { text: string; restoredCount: number };
}

export function redactMessagesForCloud(messages: ChatMessage[]): CloudRedactionSession {
  const byOriginal = new Map<string, RedactionEntry>();
  const byTokenKey = new Map<string, RedactionEntry>();
  const counters: Record<SensitiveEntityKind, number> = {
    SECRET: 0,
    ID_CARD: 0,
    PHONE: 0,
    EMAIL: 0,
    INTERNAL_IP: 0,
  };
  let totalReplacements = 0;

  const sanitizeText = (input: string): string => {
    let text = input;
    for (const rule of ENTITY_RULES) {
      rule.pattern.lastIndex = 0;
      text = text.replace(rule.pattern, (matched) => {
        totalReplacements += 1;
        const existing = byOriginal.get(matched);
        if (existing) {
          existing.count += 1;
          return existing.placeholder;
        }
        counters[rule.kind] += 1;
        const tokenKey = `${rule.kind}_${counters[rule.kind]}`;
        const placeholder = `{{${tokenKey}}}`;
        const entry: RedactionEntry = {
          placeholder,
          tokenKey,
          kind: rule.kind,
          label: rule.label,
          original: matched,
          masked: rule.mask(matched),
          count: 1,
        };
        byOriginal.set(matched, entry);
        byTokenKey.set(tokenKey, entry);
        return placeholder;
      });
    }
    return text;
  };

  const sanitized = messages.map((msg) => ({
    role: msg.role,
    content: sanitizeText(msg.content),
  }));

  const entries = Array.from(byOriginal.values());
  const lastUser = [...sanitized].reverse().find((m) => m.role === 'user');
  const outboundUserPreview = lastUser?.content ?? '';

  let outboundMessages = sanitized;
  if (entries.length > 0) {
    const instruction =
      '【脱敏占位符约束】上下文与提问中形如 {{PHONE_1}}、{{SECRET_1}}、{{INTERNAL_IP_1}} 的标记代表客户端已脱敏的真实实体。在回答引用这些实体时，请原样保留完整占位符（含双花括号），不要改写、拆分或省略。';
    const sysIdx = sanitized.findIndex((m) => m.role === 'system');
    if (sysIdx >= 0) {
      outboundMessages = sanitized.map((m, idx) =>
        idx === sysIdx ? { ...m, content: `${m.content}\n\n${instruction}` } : m
      );
    } else {
      outboundMessages = [{ role: 'system', content: instruction }, ...sanitized];
    }
  }

  // Tolerant matcher handles canonical {{TOKEN_1}}, single-brace {TOKEN_1}, or bracketed [TOKEN_1]
  const tokenKeys = entries.map((e) => e.tokenKey);
  const restoreRegex =
    tokenKeys.length > 0
      ? new RegExp(
          `(?:\\{\\{(${tokenKeys.join('|')})\\}\\}|\\{(${tokenKeys.join('|')})\\}|\\[(${tokenKeys.join('|')})\\])`,
          'g'
        )
      : null;

  const restoreStreamText = (
    rawText: string,
    isFinal: boolean
  ): { text: string; restoredCount: number } => {
    if (!restoreRegex) {
      return { text: rawText, restoredCount: 0 };
    }

    let working = rawText;
    if (!isFinal) {
      // Hold back trailing partial "{{PHO..." prefix until closing braces arrive so raw tokens never flicker
      working = working.replace(TRAILING_PARTIAL_PLACEHOLDER_REGEX, '');
    }

    let restoredCount = 0;
    restoreRegex.lastIndex = 0;
    const restored = working.replace(
      restoreRegex,
      (full, g1?: string, g2?: string, g3?: string) => {
        const key = g1 ?? g2 ?? g3 ?? '';
        const entry = byTokenKey.get(key);
        if (!entry) return full;
        restoredCount += 1;
        return entry.original;
      }
    );

    return { text: restored, restoredCount };
  };

  return {
    outboundMessages,
    entries,
    totalReplacements,
    outboundUserPreview,
    restoreStreamText,
  };
}
