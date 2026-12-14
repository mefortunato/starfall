import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSection, findRow, toc } from '../tools/doc.mjs';

const doc = `# Title
## 3. Items
intro
### 3.1 Item model
model
### 3.10 Late
late
## 17. Planned
### 17.1 Professions
prof
### 17.17 Aim mode
aim
#### detail
d
### 17.18 Gear
gear
| G.1 | 1 | Item model | todo |
| G.10 | 2 | Other | todo |`;

test('a numbered section runs to the next heading of the same level and keeps its subheadings', () => {
  const s = findSection(doc, '17.17');
  assert.equal(s.text, '### 17.17 Aim mode\naim\n#### detail\nd');
});

test('3.1 does not match 3.10, and a top-level number takes its subsections', () => {
  assert.match(findSection(doc, '3.1').text, /^### 3\.1 Item model\nmodel$/);
  const three = findSection(doc, '§3').text;
  assert.ok(three.includes('### 3.10 Late') && !three.includes('17.'));
});

test('words match a heading, rows match the first cell exactly, unknown gives null', () => {
  assert.match(findSection(doc, 'gear').text, /^### 17\.18 Gear/);
  assert.deepEqual(findRow(doc, 'G.1'), ['| G.1 | 1 | Item model | todo |']);
  assert.equal(findSection(doc, '99'), null);
  assert.match(toc(doc), /^\s+1 {2}# Title/);
});
