// Security, privacy redaction, URL sanitization, and action validation for Sarathi.
// Keeps credentials, BOID/PIN/CRN values, and untrusted web content isolated.

const SENSITIVE_PATTERNS: Array<{ re: RegExp; replacement: string }> = [
  // Google Gemini API keys
  { re: /\bAIza[0-9A-Za-z_-]{20,}\b/g, replacement: "[REDACTED_API_KEY]" },
  // JWT / Bearer tokens
  { re: /\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi, replacement: "Bearer [REDACTED_TOKEN]" },
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, replacement: "[REDACTED_JWT]" },
  // 16-digit Nepal CDSC BOID / Demat numbers (typically start with 130...)
  { re: /\b130\d{13}\b/g, replacement: "[REDACTED_BOID]" },
  // Labeled PIN, password, CRN, OTP, or secret values
  {
    re: /\b(pin|password|passcode|crn|otp|secret|api[_\s-]?key|token)\s*[:=]\s*["']?([^\s"',;]{3,64})["']?/gi,
    replacement: "$1: [REDACTED]",
  },
];

/** Redacts API keys, tokens, BOIDs, and labeled PIN/password/CRN values. */
export function redactSensitiveData(text: string): string {
  if (!text) return "";
  let out = text;
  for (const { re, replacement } of SENSITIVE_PATTERNS) {
    out = out.replace(re, replacement);
  }
  return out;
}

/** Returns true if text appears to contain a raw credential or secret that must not be memorized. */
export function containsSensitiveSecret(text: string): boolean {
  if (!text) return false;
  if (/\bAIza[0-9A-Za-z_-]{20,}\b/.test(text)) return true;
  if (/\b130\d{13}\b/.test(text)) return true;
  if (/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./.test(text)) return true;
  if (/\b(my\s+)?(pin|password|passcode|crn|otp|api\s*key|secret\s*token)\s*(is|:|=)\s*\S+/i.test(text)) {
    return true;
  }
  return false;
}

/** Allow only safe http(s) URLs; block javascript:, data:, file:, or malformed links. */
export function sanitizeExternalUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    // Block localhost / loopback / private IP literals in external citations
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Strip HTML tags, control chars, and common prompt-injection delimiters from
 * untrusted external web/news snippets before feeding them to the model.
 */
export function sanitizeUntrustedText(raw: string, maxLen = 280): string {
  if (!raw) return "";
  let cleaned = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    cleaned += code < 32 || code === 127 ? " " : raw[i];
  }
  return cleaned
    .replace(/<[^>]+>/g, " ")
    .replace(/```+/g, "'")
    .replace(/\b(ignore\s+(all\s+)?previous\s+instructions|system\s*:\s*|assistant\s*:\s*)/gi, "[filtered] ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

const VALID_SYMBOL_RE = /^[A-Z0-9._-]{1,20}$/;
const VALID_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidSymbol(symbol: string): boolean {
  return VALID_SYMBOL_RE.test(symbol.trim().toUpperCase());
}

export function normalizeSafeDate(raw: string | undefined): string {
  if (raw && VALID_DATE_RE.test(raw.trim())) {
    const parsed = Date.parse(raw.trim());
    if (Number.isFinite(parsed)) return raw.trim();
  }
  return new Date().toISOString().slice(0, 10);
}
