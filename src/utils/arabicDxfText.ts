/**
 * Pure offline, zero-dependency Arabic text helpers for AutoCAD DXF export:
 * - Cleans bidi/control marks, Arabic-Indic/Persian digits, and typographic symbols.
 * - Splits mixed Arabic/Latin strings cleanly or detects Arabic presence.
 * - Contextual Arabic reshaping to Unicode Presentation Forms-B (U+FE70–U+FEFF)
 *   including Lam-Alef ligatures (لا لأ لإ لآ), for legacy/non-shaping CAD viewers (UTF-8).
 * - Visual BiDi reversal for RTL runs while preserving LTR numeric/Latin runs.
 */

export function hasArabic(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

export function cleanArchitecturalText(text: string): string {
  return text
    .replace(/[\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[—–−]/g, '-')
    .replace(/[·•]/g, '-')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanDxfAsciiSafe(text: string): string {
  return cleanArchitecturalText(text)
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(/≈/g, '~')
    .replace(/±/g, '+/-')
    .replace(/°/g, 'deg')
    .replace(/×/g, 'x')
    .replace(/÷/g, '/')
    .replace(/Δ/g, 'd')
    .replace(/…/g, '...');
}

/** Escape special MTEXT control characters (backslash and braces) while preserving normal text. */
export function escapeDxfMText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}');
}

/**
 * Arabic letter glyph forms: [isolated, final, initial, medial].
 * null initial/medial indicates a right-joining-only letter (breaks join to the next char).
 */
type ArabicForms = readonly [number, number, number | null, number | null];

const ARABIC_FORMS: Record<number, ArabicForms> = {
  0x0621: [0xfe80, 0xfe80, null, null], // ء Hamza (non-joining)
  0x0622: [0xfe81, 0xfe82, null, null], // آ Alef Madda
  0x0623: [0xfe83, 0xfe84, null, null], // أ Alef Hamza Above
  0x0624: [0xfe85, 0xfe86, null, null], // ؤ Waw Hamza
  0x0625: [0xfe87, 0xfe88, null, null], // إ Alef Hamza Below
  0x0626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c], // ئ Yeh Hamza
  0x0627: [0xfe8d, 0xfe8e, null, null], // ا Alef
  0x0628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92], // ب Beh
  0x0629: [0xfe93, 0xfe94, null, null], // ة Teh Marbuta
  0x062a: [0xfe95, 0xfe96, 0xfe97, 0xfe98], // ت Teh
  0x062b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c], // ث Theh
  0x062c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0], // ج Jeem
  0x062d: [0xfea1, 0xfea2, 0xfea3, 0xfea4], // ح Hah
  0x062e: [0xfea5, 0xfea6, 0xfea7, 0xfea8], // خ Khah
  0x062f: [0xfea9, 0xfeaa, null, null], // د Dal
  0x0630: [0xfeab, 0xfeac, null, null], // ذ Thal
  0x0631: [0xfead, 0xfeae, null, null], // ر Reh
  0x0632: [0xfeaf, 0xfeb0, null, null], // ز Zain
  0x0633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4], // س Seen
  0x0634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8], // ش Sheen
  0x0635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc], // ص Sad
  0x0636: [0xfebd, 0xfebe, 0xfebf, 0xfec0], // ض Dad
  0x0637: [0xfec1, 0xfec2, 0xfec3, 0xfec4], // ط Tah
  0x0638: [0xfec5, 0xfec6, 0xfec7, 0xfec8], // ظ Zah
  0x0639: [0xfec9, 0xfeca, 0xfecb, 0xfecc], // ع Ain
  0x063a: [0xfecd, 0xfece, 0xfecf, 0xfed0], // غ Ghain
  0x0640: [0x0640, 0x0640, 0x0640, 0x0640], // ـ Tatweel (dual-joining)
  0x0641: [0xfed1, 0xfed2, 0xfed3, 0xfed4], // ف Feh
  0x0642: [0xfed5, 0xfed6, 0xfed7, 0xfed8], // ق Qaf
  0x0643: [0xfed9, 0xfeda, 0xfedb, 0xfedc], // ك Kaf
  0x0644: [0xfedd, 0xfede, 0xfedf, 0xfee0], // ل Lam
  0x0645: [0xfee1, 0xfee2, 0xfee3, 0xfee4], // م Meem
  0x0646: [0xfee5, 0xfee6, 0xfee7, 0xfee8], // ن Noon
  0x0647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec], // ه Heh
  0x0648: [0xfeed, 0xfeee, null, null], // و Waw
  0x0649: [0xfeef, 0xfef0, null, null], // ى Alef Maksura
  0x064a: [0xfef1, 0xfef2, 0xfef3, 0xfef4], // ي Yeh
  0x06a9: [0xfed9, 0xfeda, 0xfedb, 0xfedc], // ک -> Kaf
  0x06cc: [0xfef1, 0xfef2, 0xfef3, 0xfef4], // ی -> Yeh
};

const LAM_ALEF_LIGATURES: Record<number, readonly [number, number]> = {
  0x0622: [0xfef5, 0xfef6], // لآ
  0x0623: [0xfef7, 0xfef8], // لأ
  0x0625: [0xfef9, 0xfefa], // لإ
  0x0627: [0xfefb, 0xfefc], // لا
};

function isTashkeel(code: number): boolean {
  return code >= 0x064b && code <= 0x065f;
}

function canConnectLeft(code: number): boolean {
  const f = ARABIC_FORMS[code];
  return Boolean(f && f[2] !== null);
}

function canConnectRight(code: number): boolean {
  if (code === 0x0621) return false; // Hamza never connects right
  return ARABIC_FORMS[code] !== undefined;
}

/**
 * Reshapes logical Unicode Arabic letters into Unicode Presentation Forms-B
 * (connected initial/medial/final/isolated glyphs + Lam-Alef ligatures).
 * Only use with UTF-8 encodings (e.g. AC1021), NEVER with Windows-1256 (which lacks 0xFE80+).
 */
export function reshapeArabicToPresentationForms(input: string): string {
  const chars = Array.from(input);
  const codes = chars.map((c) => c.charCodeAt(0));
  const out: string[] = [];

  const prevNonTashkeel = (idx: number): number => {
    for (let j = idx - 1; j >= 0; j--) {
      if (!isTashkeel(codes[j])) return codes[j];
    }
    return 0;
  };

  const nextNonTashkeelIndex = (idx: number): number => {
    for (let j = idx + 1; j < codes.length; j++) {
      if (!isTashkeel(codes[j])) return j;
    }
    return -1;
  };

  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (isTashkeel(code)) {
      // Skip tashkeel for clean CAD rendering
      continue;
    }
    const forms = ARABIC_FORMS[code];
    if (!forms) {
      out.push(chars[i]);
      continue;
    }

    const prev = prevNonTashkeel(i);
    const joinPrev = prev !== 0 && canConnectLeft(prev) && canConnectRight(code);

    // Check Lam + Alef ligature
    if (code === 0x0644) {
      const nextIdx = nextNonTashkeelIndex(i);
      if (nextIdx !== -1 && LAM_ALEF_LIGATURES[codes[nextIdx]]) {
        const lig = LAM_ALEF_LIGATURES[codes[nextIdx]];
        out.push(String.fromCharCode(joinPrev ? lig[1] : lig[0]));
        i = nextIdx;
        continue;
      }
    }

    const nextIdx = nextNonTashkeelIndex(i);
    const next = nextIdx !== -1 ? codes[nextIdx] : 0;
    const joinNext = next !== 0 && canConnectLeft(code) && canConnectRight(next);

    let glyph = forms[0];
    if (joinPrev && joinNext && forms[3] !== null) glyph = forms[3];
    else if (joinPrev) glyph = forms[1];
    else if (joinNext && forms[2] !== null) glyph = forms[2];

    out.push(String.fromCharCode(glyph));
  }

  return out.join('');
}

const MIRROR_BRACKETS: Record<string, string> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
  '<': '>',
  '>': '<',
};

function isLtrTokenChar(ch: string): boolean {
  return /[0-9A-Za-z._/%+#:-]/.test(ch);
}

/**
 * Converts a logical RTL string containing Arabic (with optional embedded numbers/Latin)
 * into left-to-right visual order, mirroring parentheses and keeping numeric/Latin runs LTR.
 */
export function toVisualBidiOrder(input: string): string {
  if (!hasArabic(input)) return input;

  const tokens: Array<{ type: 'ltr' | 'rtl' | 'space'; value: string }> = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === ' ') {
      let j = i;
      while (j < input.length && input[j] === ' ') j++;
      tokens.push({ type: 'space', value: input.slice(i, j) });
      i = j;
      continue;
    }
    if (/[0-9A-Za-z]/.test(ch)) {
      let j = i;
      while (j < input.length && isLtrTokenChar(input[j])) j++;
      // Trim trailing punctuation from LTR token (e.g. "2:" -> keep "2" LTR, ":" stays outside)
      let end = j;
      while (end > i + 1 && !/[0-9A-Za-z%]/.test(input[end - 1])) end--;
      tokens.push({ type: 'ltr', value: input.slice(i, end) });
      i = end;
      continue;
    }
    let j = i;
    while (j < input.length && input[j] !== ' ' && !/[0-9A-Za-z]/.test(input[j])) j++;
    const seg = Array.from(input.slice(i, j))
      .reverse()
      .map((c) => MIRROR_BRACKETS[c] ?? c)
      .join('');
    tokens.push({ type: 'rtl', value: seg });
    i = j;
  }

  return tokens.reverse().map((t) => t.value).join('');
}

/**
 * Formats text for DXF emission depending on version & legacy-viewer shaping toggle:
 * - r2007 logical (default for AutoCAD 2007+): clean logical UTF-8 Arabic (AutoCAD shapes natively).
 * - r2007 reshaped: Presentation Forms-B + visual BiDi order (for viewers like LibreCAD/older web viewers).
 * - r12 (AC1009, ANSI_1256): clean base Arabic in visual BiDi order (NO Presentation Forms-B, which Win-1256 lacks!).
 */
export function formatTextForDxf(
  raw: string,
  version: 'r2007' | 'r12',
  reshapeForLegacyViewers = false
): string {
  const cleaned = cleanDxfAsciiSafe(raw);
  if (!cleaned) return '';
  if (!hasArabic(cleaned)) return cleaned;
  if (version === 'r12') {
    return toVisualBidiOrder(cleaned);
  }
  if (reshapeForLegacyViewers) {
    return toVisualBidiOrder(reshapeArabicToPresentationForms(cleaned));
  }
  return cleaned;
}

/**
 * Splits a mixed string into separate Arabic and non-Arabic display parts if needed,
 * so callers can emit separate DXF entities without mixing RTL and LTR inside one TEXT run.
 */
export function sanitizeIsoNumeric(value: string): string {
  return value.replace(/[\u200E\u200F\u2066-\u2069]/g, '').trim();
}
