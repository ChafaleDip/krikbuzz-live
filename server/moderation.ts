import { callLlmText, type AiConfig } from './ai.js';

/**
 * Sliding-window rate limiter:
 * M5 requirement: 5 messages per 10 seconds per user.
 */
export class SlidingWindowRateLimiter {
  private buckets = new Map<string, number[]>();

  constructor(
    private readonly maxRequests: number = 5,
    private readonly windowMs: number = 10_000
  ) {}

  check(key: string, now: number = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSec: number;
  } {
    const cutoff = now - this.windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((t) => t > cutoff);

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0] ?? now;
      const retryAfterMs = Math.max(1000, this.windowMs - (now - oldest));
      this.buckets.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
      };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);

    // Opportunistic cleanup for stale keys
    if (this.buckets.size > 5000) {
      for (const [k, list] of this.buckets.entries()) {
        if (list.every((t) => t <= cutoff)) this.buckets.delete(k);
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - timestamps.length),
      retryAfterSec: 0,
    };
  }

  reset(key?: string): void {
    if (key) this.buckets.delete(key);
    else this.buckets.clear();
  }
}

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  source: 'local-filter' | 'llm' | 'clean';
}

const ABUSIVE_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  // English profanity / severe abuse / slurs (handles simple leetspeak)
  {
    pattern: /\b(f+[\W_]*[u*@#v]+[\W_]*c+[\W_]*k+\w*|m+o+t+h+e+r+f+u+c+k+\w*)\b/i,
    reason: 'Profanity is not allowed in match chat.',
  },
  {
    pattern: /\b(sh[i1!*]+t+\w*|b[i1!*]+t+c+h+\w*|a+s+s+h+o+l+e+\w*|d[i1!*]+c+k+h+e+a+d+\w*|c+u+n+t+\w*|b+a+s+t+a+r+d+\w*)\b/i,
    reason: 'Abusive language is not allowed in match chat.',
  },
  {
    pattern: /\b(idiot|moron|stupid\s+loser|shut\s+the\s+f|kill\s+yourself|kys|go\s+die|i\s+will\s+kill\s+you|hate\s+you\s+all)\b/i,
    reason: 'Harassment or threatening language detected.',
  },
  // Hate speech / slurs
  {
    pattern: /\b(n[i1!]+g+g+[e3a]+r*\w*|f+a+g+g*[o0]+t+\w*|r+e+t+a+r+d+\w*)\b/i,
    reason: 'Hate speech and slurs are strictly prohibited.',
  },
  // Common Hindi/Hinglish abuse in Indian cricket chat
  {
    pattern: /\b(chutiya\w*|madarchod\w*|bhenchod\w*|bhosd\w*|gandu\w*|harami\w*|randi\w*|lodu\w*|kamina\w*|kutta\b|sala\b\s*chor|mc\b|bc\b|bkl\b)\b/i,
    reason: 'Abusive language is not allowed in match chat.',
  },
  // Spam / scam patterns
  {
    pattern: /\b(free\s+crypto|send\s+money|guaranteed\s+fix|match\s+fixed\s+dm|betting\s+link|t\.me\/|bit\.ly\/|tinyurl\.com\/)\b/i,
    reason: 'Spam or promotional scam links are not allowed.',
  },
];

function normalizeForCheck(text: string): string {
  return text
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/(.)\1{3,}/g, '$1$1');
}

export function checkLocalModeration(text: string): ModerationResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Message cannot be empty.', source: 'local-filter' };
  }

  // Repeated character spam (e.g., "aaaaaaaaaaaaaaa")
  if (/(.)\1{9,}/.test(trimmed)) {
    return { allowed: false, reason: 'Excessive repeated characters detected.', source: 'local-filter' };
  }

  // All-caps shouting spam for long messages
  if (trimmed.length > 25 && trimmed === trimmed.toUpperCase() && /[A-Z]{15,}/.test(trimmed)) {
    return { allowed: false, reason: 'Please avoid excessive all-caps shouting.', source: 'local-filter' };
  }

  const normalized = normalizeForCheck(trimmed);
  for (const rule of ABUSIVE_PATTERNS) {
    if (rule.pattern.test(trimmed) || rule.pattern.test(normalized)) {
      return { allowed: false, reason: rule.reason, source: 'local-filter' };
    }
  }

  return { allowed: true, source: 'clean' };
}

/**
 * Defense-in-depth moderation:
 * 1. Instant deterministic filter (catches profanity, slurs, Hinglish abuse, threats, spam even offline).
 * 2. Optional LLM classifier when an API key is configured.
 */
export async function moderateChatMessage(
  text: string,
  aiConfig: AiConfig
): Promise<ModerationResult> {
  const local = checkLocalModeration(text);
  if (!local.allowed) return local;

  const hasLlm = Boolean(
    aiConfig.geminiApiKey || aiConfig.groqApiKey || aiConfig.openaiApiKey
  );
  if (!hasLlm) return local;

  try {
    const prompt = [
      'You are a strict cricket live-chat moderator.',
      'Classify whether the following fan message contains harassment, hate speech, threats, profanity, slurs, severe toxicity, or spam.',
      'Passionate cricket banter like "What a six!", "Come on Bumrah!", "Terrible bowling" is ALLOWED.',
      'Respond with ONLY valid JSON: {"allowed": true} or {"allowed": false, "reason": "short reason"}.',
      `Message: ${JSON.stringify(text)}`,
    ].join('\n');

    const raw = await callLlmText(prompt, aiConfig, {
      system: 'Return JSON only.',
      temperature: 0,
      maxTokens: 60,
      timeoutMs: 2500,
    });
    if (!raw) return local;
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return local;
    const parsed = JSON.parse(match[0]) as { allowed?: boolean; reason?: string };
    if (parsed.allowed === false) {
      return {
        allowed: false,
        reason: parsed.reason || 'Message flagged by AI moderation.',
        source: 'llm',
      };
    }
  } catch {
    // Fail open only to our already-passed local filter when LLM times out
  }

  return { allowed: true, source: 'clean' };
}
