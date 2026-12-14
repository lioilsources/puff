// Strings come from the Flutter app's ARB files (scripts/gen-l10n.ts); the web adds no copy of its own
// beyond l10n/web_*.arb. Placeholders only ({name}); the web shows no plural strings.
import { MESSAGES, type MessageKey } from './generated/l10n';

const TRADITIONAL = /^zh-(TW|HK|MO)\b/i;

/** Best ARB locale for the browser's language list; English when nothing matches. */
export function pickLocale(languages: readonly string[]): string {
  for (const raw of languages) {
    const l = TRADITIONAL.test(raw) ? 'zh-Hant' : raw;
    const exact = Object.keys(MESSAGES).find((k) => k.toLowerCase() === l.toLowerCase());
    if (exact) return exact;
    const base = l.split('-')[0].toLowerCase();
    if (MESSAGES[base]) return base;
  }
  return 'en';
}

export function format(locale: string, key: MessageKey, args: Record<string, string | number> = {}): string {
  const msg = MESSAGES[locale]?.[key] ?? MESSAGES.en[key] ?? key;
  return msg.replace(/\{(\w+)\}/g, (m, name: string) => (name in args ? String(args[name]) : m));
}

export const locale = typeof navigator === 'undefined' ? 'en' : pickLocale(navigator.languages ?? [navigator.language]);
export const t = (key: MessageKey, args?: Record<string, string | number>): string => format(locale, key, args);
