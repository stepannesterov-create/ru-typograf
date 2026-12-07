export type Rule = 'quotes' | 'dash' | 'short-word' | 'particle' | 'unit' | 'number-sign';
export type Edit = { from: number; to: number; replacement: string; rule: Rule };
export type TextRun = { text: string };
type Range = { from: number; to: number };

const NBSP = '\u00a0';
const SPACE = /[ \u00a0\u202f]/u;
const CYRILLIC = /[\p{Script=Cyrillic}]/u;
const PROTECTED_TOKEN = /(?:\b(?:https?:\/\/|ftp:\/\/|mailto:|tel:|www\.)[^\s<>]+|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\x60+[^]*?\x60+|&(?:[a-z][a-z0-9]*|#\d+|#x[\da-f]+);|%(?:\d+\$)?[sdif]|\[[^\]]*\]\([^)]*\))/gi;
const RAW_MARKUP = /<!--|<\/?[a-z][\w:-]*(?:\s|\/?>)/i;

function protectedRanges(text: string): Range[] {
  const ranges = Array.from(text.matchAll(PROTECTED_TOKEN), (match) => ({
    from: match.index,
    to: match.index + match[0].length,
  }));

  let position = 0;
  let protectedIndex = 0;
  const openings: number[] = [];
  while (position < text.length) {
    const range = ranges[protectedIndex];
    if (range && position === range.from) {
      position = range.to;
      protectedIndex++;
      continue;
    }
    const character = text[position];
    if (character === '{') {
      openings.push(position);
    } else if (character === '}' && openings.length) {
      const first = openings.pop()!;
      if (!openings.length) ranges.push({ from: first, to: position + 1 });
    }
    position++;
  }
  if (openings.length) ranges.push({ from: openings[0], to: text.length });
  return ranges.sort((a, b) => a.from - b.from);
}

export function applyEdits(text: string, edits: readonly Edit[]): string {
  let cursor = 0;
  let output = '';
  for (const edit of edits) {
    output += text.slice(cursor, edit.from) + edit.replacement;
    cursor = edit.to;
  }
  return output + text.slice(cursor);
}

export function inspectText(text: string): Edit[] {
  const edits: Edit[] = [];
  let offset = 0;
  const protectedSpans = protectedRanges(text);
  let protectedIndex = 0;
  let fence: { marker: string; width: number } | undefined;

  for (const part of text.split(/(\r\n|\n|\r|\u2028|\u2029)/u)) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/u.exec(part);
    if (marker) {
      if (!fence) fence = { marker: marker[1][0], width: marker[1].length };
      else if (marker[1][0] === fence.marker && marker[1].length >= fence.width && !marker[2].trim()) fence = undefined;
    } else if (!fence && part && !RAW_MARKUP.test(part)) {
      while (protectedSpans[protectedIndex]?.to <= offset) protectedIndex++;
      const lineSpans: Range[] = [];
      for (let index = protectedIndex; protectedSpans[index]?.from < offset + part.length; index++) {
        const { from, to } = protectedSpans[index];
        lineSpans.push({ from: from - offset, to: to - offset });
      }
      edits.push(...inspectLine(part, offset, lineSpans));
    }
    offset += part.length;
  }
  const sorted = edits.sort((a, b) => a.from - b.from || a.to - b.to);
  // A preposition and a particle can suggest the same space.
  return sorted.filter((edit, index) => {
    const previous = sorted[index - 1];
    return !previous || previous.from !== edit.from || previous.to !== edit.to;
  });
}

function inspectLine(line: string, offset: number, protectedSpans: readonly Range[]): Edit[] {
  const edits: Edit[] = [];
  function replace(from: number, to: number, replacement: string, rule: Rule, contextFrom = from, contextTo = to) {
    if (line.slice(from, to) === replacement) return;
    if (protectedSpans.some((range) => range.from < contextTo && range.to > contextFrom)) return;
    edits.push({ from: offset + from, to: offset + to, replacement, rule });
  }

  // An unmatched quote may be part of nested plain quotes. Leave that line
  // for review rather than fixing only the inner pair on the first pass.
  const possibleQuotes = /(?<=^|[\s([{«—–])"([^"\r\n]+)"(?=$|[\s.,!?;:)\]}»—–])/gu;
  const pairs = Array.from(line.matchAll(possibleQuotes)).filter((match) => {
    const content = match[1];
    return !SPACE.test(content[0]) && !SPACE.test(content.at(-1)!);
  });
  const pairedMarks = new Set(pairs.flatMap((match) => [match.index, match.index + match[0].length - 1]));
  const ambiguousQuotes = Array.from(line.matchAll(/"/gu)).some(({ index }) => (
    !pairedMarks.has(index)
    && !/\d/u.test(line[index - 1] ?? '')
    && !protectedSpans.some((range) => range.from <= index && range.to > index)
  ));

  if (!ambiguousQuotes) {
    for (const match of pairs) {
      if (!CYRILLIC.test(match[1])) continue;
      const start = match.index;
      const end = start + match[0].length;
      const before = line.slice(0, start);
      const insideOuterQuote = before.lastIndexOf('«') > before.lastIndexOf('»');
      replace(start, start + 1, insideOuterQuote ? '„' : '«', 'quotes', start, end);
      replace(end - 1, end, insideOuterQuote ? '“' : '»', 'quotes', start, end);
    }
  }

  const proseDash = /(\S)([ \u00a0\u202f]+)([-—])([ \u00a0\u202f]+)(?=(\S))/gu;
  for (const match of CYRILLIC.test(line) ? line.matchAll(proseDash) : []) {
    const [, left, before, dash, after, right] = match;
    // A hyphen between technical tokens or numbers is ambiguous.
    if (dash === '-' && (!CYRILLIC.test(left) || !CYRILLIC.test(right))) continue;
    const start = match.index + left.length;
    const end = start + before.length + dash.length + after.length;
    replace(start, start + before.length, NBSP, 'dash', match.index, end + right.length);
    replace(start + before.length, end - after.length, '—', 'dash', match.index, end + right.length);
  }

  const shortWords = /(?<![\p{L}\p{N}_-])(?:в|во|к|ко|на|над|о|об|от|до|за|из|по|при|под|с|со|у|без|для|а|и|но)([ \u00a0\u202f]+)(?=([«„"(\p{L}\p{N}]))/giu;
  for (const match of line.matchAll(shortWords)) {
    const end = match.index + match[0].length;
    replace(end - match[1].length, end, NBSP, 'short-word', match.index, end + match[2].length);
  }

  const particles = /([\p{L}\p{N}»“)])([ \u00a0\u202f]+)(?=(?:бы|же|ли)(?![\p{L}\p{N}_-]))/giu;
  for (const match of line.matchAll(particles)) {
    const end = match.index + match[0].length;
    replace(end - match[2].length, end, NBSP, 'particle', match.index, end + 2);
  }

  const measurements = /(?<![\p{L}\p{N}_.,:/@+\\-])(\d+(?:[,.]\d+)?)([ \u00a0\u202f]*)(₽|%|°[CFС]|мм|см|км|м[²³]|г|кг|мс|мин|ч)(?![\p{L}\p{N}_+/-])/gu;
  for (const match of line.matchAll(measurements)) {
    const start = match.index + match[1].length;
    replace(start, start + match[2].length, NBSP, 'unit', match.index, match.index + match[0].length);
  }

  for (const match of line.matchAll(/№([ \u00a0\u202f]*)(?=\d)/gu)) {
    replace(match.index + 1, match.index + match[0].length, NBSP, 'number-sign', match.index, match.index + match[0].length + 1);
  }

  return edits;
}

export function formatText(text: string): string {
  return applyEdits(text, inspectText(text));
}

export function formatRuns<T extends TextRun>(runs: readonly T[]): T[] {
  const text = runs.map((run) => run.text).join('');
  const edits = inspectText(text);
  const ends = runs.reduce<number[]>((positions, run) => {
    positions.push((positions.at(-1) ?? 0) + run.text.length);
    return positions;
  }, []);
  const chunks = runs.map(() => '');
  let cursor = 0;
  let runIndex = 0;
  let lastRun = 0;

  function advance(to: number, emit: boolean) {
    while (cursor < to) {
      while (ends[runIndex] <= cursor) runIndex++;
      const next = Math.min(ends[runIndex], to);
      if (emit) chunks[runIndex] += text.slice(cursor, next);
      cursor = next;
      lastRun = runIndex;
    }
  }

  for (const edit of edits) {
    advance(edit.from, true);
    if (edit.from === edit.to) {
      chunks[lastRun] += edit.replacement;
    } else {
      while (ends[runIndex] <= cursor) runIndex++;
      chunks[runIndex] += edit.replacement;
      advance(edit.to, false);
    }
  }
  advance(text.length, true);
  return runs.map((run, index) => ({ ...run, text: chunks[index] }));
}
