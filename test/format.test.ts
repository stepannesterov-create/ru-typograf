import assert from 'node:assert/strict';
import test from 'node:test';
import { formatRuns, formatText, inspectText } from '../scripts/format.ts';
import { formatDocument } from '../scripts/document.ts';

const examples = [
  ['Кнопка "Новый отчёт"', 'Кнопка «Новый отчёт»'],
  ['«Папка "Черновики"»', '«Папка „Черновики“»'],
  ['Статус - готово', 'Статус\u00a0— готово'],
  ['Отчёт в архиве и на витрине', 'Отчёт в\u00a0архиве и\u00a0на\u00a0витрине'],
  ['Можно ли опубликовать', 'Можно\u00a0ли опубликовать'],
  ['Тариф 12,5%, лимит 800₽, заявка №15', 'Тариф 12,5\u00a0%, лимит 800\u00a0₽, заявка №\u00a015'],
  ['Лимит 8 кг, интервал 5–7 секунд', 'Лимит 8\u00a0кг, интервал 5–7 секунд'],
  ['В\nотчёте\r\nСтатус в архиве', 'В\nотчёте\r\nСтатус в\u00a0архиве'],
  ['Если бы в примере. Ну а же?', 'Если\u00a0бы в\u00a0примере. Ну а\u00a0же?'],
  ['Диагональ 15" и "Режим"', 'Диагональ 15" и\u00a0«Режим»'],
] as const;

for (const [source, expected] of examples) {
  test(source, () => {
    assert.equal(formatText(source), expected);
    assert.deepEqual(inspectText(expected), []);
  });
}

test('protects expressions, links, literal code, identifiers, and raw markup', () => {
  const values = [
    'В {count, plural, other {# в архиве}}',
    'В {{название}}',
    'В https://example.test/x?q=10%',
    'Почта example+test@example.test',
    'Сборка v1.2.3 и https://example.test/a',
    'Параметр ключ-v2.5/мин',
    '<span data-key="в архиве">В отчёте</span>',
    'Проверьте \x60в архиве\x60',
    '[В архиве](https://example.test)',
    '\x60\x60\x60txt\nв архиве\n\x60\x60\x60',
    'Размер 10%-ный',
    'Build "AI - module"',
    'Отчёт &nbsp; обновлён',
  ];
  for (const value of values) assert.equal(formatText(value), value);
});

test('formats visible text around protected content', () => {
  const input = 'Отчёт в папке \x60и до завтра\x60. Новый тариф 5%.';
  assert.equal(formatText(input), 'Отчёт в\u00a0папке \x60и до завтра\x60. Новый тариф 5\u00a0%.');
});

test('rich text keeps fragment metadata, character ownership, and explicit breaks', () => {
  const input = [
    { text: 'В ', bold: false },
    { text: 'архиве\nНорма 15', bold: true },
    { text: 'кг', bold: false },
    { text: '\nВ\nархиве', bold: true },
    { text: '', bold: false },
  ];
  const actual = formatRuns(input);
  assert.deepEqual(actual, [
    { text: 'В\u00a0', bold: false },
    { text: 'архиве\nНорма 15\u00a0', bold: true },
    { text: 'кг', bold: false },
    { text: '\nВ\nархиве', bold: true },
    { text: '', bold: false },
  ]);
  assert.equal(actual.map(({ text }) => text).join(''), formatText(input.map(({ text }) => text).join('')));
  assert.deepEqual(formatRuns(actual), actual);
  assert.deepEqual(formatRuns([]), []);
});

test('formats quotes and their text across runs, including empty runs', () => {
  assert.deepEqual(formatRuns([
    { text: '', style: 'empty' },
    { text: '"', style: 'plain' },
    { text: 'В архиве', style: 'emphasis' },
    { text: '"', style: 'plain' },
  ]), [
    { text: '', style: 'empty' },
    { text: '«', style: 'plain' },
    { text: 'В\u00a0архиве', style: 'emphasis' },
    { text: '»', style: 'plain' },
  ]);
});

test('JSON keeps keys, layout, machine fields, and protected placeholders', () => {
  const input = '\uFEFF{\r\n  "В архиве"  : "В архиве",\r\n  "nested": [ "Открыть в {place}", "https://example.test", "Порог 10%", 0.23 ],\r\n  "untouched": "\\u0041"\r\n}\r\n';
  const expected = input.replace('  : "В архиве"', '  : "В\u00a0архиве"').replace('Порог 10%', 'Порог 10\u00a0%');
  const actual = formatDocument(input, '.json');
  assert.equal(actual.text, expected);
  assert.deepEqual(actual.findings.map(({ rule }) => rule), ['short-word', 'unit']);
  assert.equal(formatDocument(actual.text, '.json').findings.length, 0);
  assert.throws(() => formatDocument('{"bad": ', '.json'), SyntaxError);
});


test('handles standalone displays and preserves multiline template expressions', () => {
  assert.equal(formatText('35%'), '35\u00a0%');
  assert.equal(formatText('№31'), '№\u00a031');
  const template = 'Результат {n, plural,\n  other {в разделе "Отчёты" — 20%}}\nВ архиве';
  assert.equal(formatText(template), template.replace(/В архиве$/u, 'В\u00a0архиве'));
});

test('ambiguous plain quotes are left intact across repeated checks', () => {
  const input = 'Раздел "Сохранённые "Отчёты" сегодня"';
  assert.equal(formatText(input), input);
});
