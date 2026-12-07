import { applyEdits, inspectText } from './format.ts';
import type { Rule } from './format.ts';

export type Finding = { offset: number; rule: Rule };
type Result = { text: string; findings: Finding[] };

export function formatDocument(source: string, type: '.txt' | '.json'): Result {
  if (type === '.txt') {
    const edits = inspectText(source);
    return {
      text: applyEdits(source, edits),
      findings: edits.map(({ from, rule }) => ({ offset: from, rule })),
    };
  }

  JSON.parse(source.replace(/^\uFEFF/u, ''));
  const findings: Finding[] = [];
  const text = source.replace(/"(?:\\[\s\S]|[^"\\])*"/gu, (token, offset: number) => {
    // After JSON validation a colon can only follow a property name.
    if (/^\s*:/u.test(source.slice(offset + token.length))) return token;
    const value = JSON.parse(token) as string;
    const edits = inspectText(value);
    if (!edits.length) return token;

    for (const rule of new Set(edits.map((edit) => edit.rule))) {
      findings.push({ offset, rule });
    }
    return JSON.stringify(applyEdits(value, edits));
  });
  return { text, findings };
}
