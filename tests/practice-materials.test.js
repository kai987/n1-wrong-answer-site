import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { exams } from '../js/practice/model.js';
import { needsMaterial } from '../js/practice/mistakes.js';
import { preQuestionMaterialHtml, readingSummaryHtml } from '../js/ui/render.js';
import { prepare, sources, writeQuery } from '../scripts/practice-materials.mjs';

const job = {
  id: '00000000-0000-4000-8000-000000000001', version: '2026-12-27T01:02:03.123456+00:00',
  exam: '2025-12', qid: 'Q47', chosen: 1, correct: 2,
};

function example(n = 4, correct = 2) {
  return {
    stem: '筆者はどのように考えているか。', options: ['甲','乙','丙','丁'].slice(0, n),
    passage: '練習専用の文章です。\n\nこの文章には注釈もあります。', context: '本文の短い要約です。',
    explanation: '正确选项同时概括了作者在最后一段提出的两个条件。',
    wrong_reason: '误选项只引用了例子中的部分情况，忽略了限制条件。',
    key_point: '区分例子与作者结论。',
    option_explanations: Array.from({length:n}, (_, i) => '①②③④'[i] + (i+1===correct?' 正确。':' 错误。') +
      '这里用不同的测试文字检查每个选项能否按原卷顺序保存到云端。' + i),
  };
}

test('worker binds learner choice and canonical question, sends only content and expected metadata', async () => {
  const draft = { ...example(), review_count: 0, id: 'other', user_id: 'other', audio: 'private' };
  const result = await prepare(job, draft);
  assert.equal(result.version, job.version);
  assert.equal(result.id, job.id);
  assert.equal(result.chosen, 1);
  assert.equal(result.source.id, 'Q47');
  assert.equal(result.source.answer, 2);
  assert.equal(result.source.page, '15');
  assert.equal(result.source.category, '読解');
  assert.deepEqual(result.content, example());
  const query = writeQuery(result);
  assert.doesNotMatch(query, /筆者|练习|other|private/);
  const encoded = query.match(/decode\('([^']+)'/)[1];
  assert.deepEqual(JSON.parse(Buffer.from(encoded, 'base64')), result);
});

test('worker rejects mismatched, incomplete and repeated explanations', async () => {
  const draft = example();
  for (const patch of [{ correct: 1 }, { chosen: 2 }, { chosen: 5 }, { qid: 'L99' }, { exam: '../../' }]) {
    await assert.rejects(prepare({ ...job, ...patch }, draft));
  }
  for (const patch of [
    { passage: '' }, { context: '' }, { context: draft.passage }, { stem: '問題 8 · 第 47 题（短文）' },
    { options: ['选项 1','乙','丙','丁'] }, { options: ['甲','甲','丙','丁'] },
    { option_explanations: draft.option_explanations.toReversed() },
    { option_explanations: draft.option_explanations.map(s => s.slice(0,-1)) },
    { explanation: '参考答案为选项 2，请对照原卷第 15 页复习。' },
    { key_point: '#unlock=not-a-key' }, { wrong_reason: '' },
  ]) await assert.rejects(prepare(job, { ...draft, ...patch }));
});

test('listening keeps three choices, transcript follows reveal, cloze passages precede answers', async () => {
  const listening = { ...job, qid: 'L20', correct: 3 };
  const draft = { ...example(3,3), context: '男：試験は明日です。', passage: '' };
  const result = await prepare(listening,draft);
  assert.equal(result.source.choices,3);
  await assert.rejects(prepare(listening, example(4,3)));
  await assert.rejects(prepare(listening, {...draft, context: ''}));
  const audio = { ...draft, category:'聴解', sourceExam:job.exam, number:120, sourceNote:'真题练习 · L20' };
  assert.match(preQuestionMaterialHtml(audio), /review-paper/);
  assert.doesNotMatch(preQuestionMaterialHtml(audio), /明日/);
  assert.match(readingSummaryHtml(audio), /明日/);
  const grammar = { ...example(), category:'文法', sourceExam:job.exam, number:41, sourceNote:'真题练习 · Q41' };
  assert.match(preQuestionMaterialHtml(grammar), /練習専用/);
  assert.doesNotMatch(preQuestionMaterialHtml(grammar), /短い要約/);
  assert.match(readingSummaryHtml(grammar), /短い要約/);
  const word = {...grammar,category:'文字・語彙',number:1,sourceNote:'真题练习 · Q1',passage:'',context:''};
  assert.equal(preQuestionMaterialHtml(word),'');
  const pending = {...word,options:['选项 1','选项 2','选项 3','选项 4']};
  assert.equal(needsMaterial(pending),true);
  assert.match(preQuestionMaterialHtml(pending), /review-paper/);
});

test('local worker resolves every question, reference PDF and multi-page passage', {
  skip: !existsSync(new URL('../papers-local/', import.meta.url)),
}, async () => {
  let count = 0;
  for (const exam of exams) for (const q of exam.questions) {
    const details = await sources(exam.id,q.id);
    assert.equal(details.pages.length,q.pages.length);
    assert.equal(details.correct, q.answer);
    assert.equal(details.choices,q.choices);
    if (q.audio && !exam.transcriptOnly) assert.match(details.reference,/transcript\.pdf$/);
    if (!q.audio && !['2026-07','2026-12'].includes(exam.id)) assert.match(details.reference,/notes\.pdf$/);
    count++;
  }
  assert.equal(count,2120);
});
