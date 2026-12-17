// Strings come from the Flutter app's ARB files (scripts/gen-l10n.ts); the web adds no copy of its own
// beyond l10n/web_*.arb. Placeholders ({name}) and ICU plurals ({n, plural, =0{…} one{…} other{…}}),
// the plural category from Intl.PluralRules as Flutter's intl does.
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

type Args = Record<string, string | number>;

/** Index of the '}' closing the '{' at open. */
function closing(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

const PLURAL = /^\s*(\w+)\s*,\s*plural\s*,/;

function plural(locale: string, body: string, args: Args): string | null {
  const m = PLURAL.exec(body);
  if (!m) return null;
  const n = Number(args[m[1]]);
  const options = new Map<string, string>();
  let i = m[0].length;
  while (i < body.length) {
    const open = body.indexOf('{', i);
    if (open < 0) break;
    const end = closing(body, open);
    if (end < 0) break;
    options.set(body.slice(i, open).trim(), body.slice(open + 1, end));
    i = end + 1;
  }
  let category = 'other';
  try {
    category = new Intl.PluralRules(locale).select(n);
  } catch {
    // unknown locale: 'other'
  }
  const chosen = options.get(`=${n}`) ?? options.get(category) ?? options.get('other') ?? '';
  return render(locale, chosen, args).replace(/#/g, String(n));
}

function render(locale: string, msg: string, args: Args): string {
  let out = '';
  let i = 0;
  while (i < msg.length) {
    const open = msg.indexOf('{', i);
    if (open < 0) {
      out += msg.slice(i);
      break;
    }
    out += msg.slice(i, open);
    const end = closing(msg, open);
    if (end < 0) {
      out += msg.slice(open);
      break;
    }
    const body = msg.slice(open + 1, end);
    const name = /^\s*(\w+)\s*$/.exec(body)?.[1];
    if (name !== undefined) out += name in args ? String(args[name]) : `{${body}}`;
    else out += plural(locale, body, args) ?? `{${body}}`;
    i = end + 1;
  }
  return out;
}

export function format(locale: string, key: MessageKey, args: Args = {}): string {
  const msg = MESSAGES[locale]?.[key] ?? MESSAGES.en[key] ?? key;
  return render(locale, msg, args);
}

export const locale = typeof navigator === 'undefined' ? 'en' : pickLocale(navigator.languages ?? [navigator.language]);
export const t = (key: MessageKey, args?: Args): string => format(locale, key, args);
