import { PAPERS } from '../data/papers.js';

export const sections = ['文字・語彙', '文法', '読解', '聴解'];
export const scopes = ['整卷', ...sections];
const writingTypes = ['漢字の読み', '文脈規定', '言い換え', '用法', '文法形式の判断', '文の組み立て', '文章の文法',
  '短文', '中文', '長文', '統合理解', '主張理解', '情報検索'];
const listeningTypes = ['課題理解', 'ポイント理解', '概要理解', '即時応答', '統合理解'];

function expandPages(spec) {
  const pages = [];
  for (const range of spec.split(' ')) {
    const [end, first, last = first] = range.split(/[:-]/).map(Number);
    const group = Array.from({ length: last - first + 1 }, (_, index) => first + index);
    while (pages.length < end) pages.push(group);
  }
  return pages;
}

function questions(key, pageSpec, audio) {
  const pages = expandPages(pageSpec);
  const types = audio ? listeningTypes : writingTypes;
  let number = 0;
  return key.split(' ').flatMap((block, group) => [...block].map((digit, index) => {
    const section = audio ? 4 : group < 4 ? 1 : group < 7 ? 2 : 3;
    const part = group + 1;
    const sub = index + 1;
    // The final listening dialogue has two prompts sharing the same 番.
    const label = audio && part === 5 && sub >= block.length - 1
      ? `${block.length - 1} 番 · 質問 ${sub - block.length + 2}` : `${sub} 番`;
    number++;
    return {
      id: (audio ? 'L' : 'Q') + number, number, section, part, audio,
      type: types[group], label: audio ? label : `第 ${number} 题`,
      choices: audio && part === 4 ? 3 : 4,
      answer: Number(digit), pages: pages[number - 1],
    };
  }));
}

export const exams = PAPERS.map(p => ({
  id: p.id, transcriptOnly: Boolean(p.transcriptOnly),
  title: p.id.slice(0, 4) + ' 年 ' + Number(p.id.slice(5)) + ' 月',
  questions: [...questions(p.written, p.pages, false), ...questions(p.listening, p.audioPages, true)],
}));

export function selectQuestions(exam, scope) {
  return scope ? exam.questions.filter(q => q.section === scope) : exam.questions;
}

export function newAttempt(instant = false) {
  return { answers: {}, flags: [], current: 0, submitted: false, instant, audioTime: 0 };
}

export function restoreAttempt(a, questions) {
  if (!a || !Array.isArray(a.flags) || !a.answers || typeof a.answers !== 'object'
      || !Number.isInteger(a.current) || !questions[a.current]) return null;
  const clean = newAttempt(a.instant === true);
  clean.current = a.current;
  clean.audioTime = Number.isFinite(a.audioTime) && a.audioTime >= 0 ? a.audioTime : 0;
  clean.submitted = a.submitted === true;
  const flags = new Set(a.flags);
  for (const q of questions) {
    if (flags.has(q.id)) clean.flags.push(q.id);
    const choice = a.answers[q.id];
    if (Number.isInteger(choice) && choice >= 1 && choice <= q.choices) clean.answers[q.id] = choice;
  }
  return clean;
}

export function choose(attempt, question, choice) {
  if (attempt.submitted || !Number.isInteger(choice) || choice < 1 || choice > question.choices) return false;
  if (attempt.instant && attempt.answers[question.id]) return false;
  if (attempt.answers[question.id] === choice) delete attempt.answers[question.id];
  else attempt.answers[question.id] = choice;
  return true;
}

export function verdict(a, q) {
  const answer = a.answers[q.id];
  if (!answer) return 'blank';
  if (!a.submitted && !a.instant) return 'answered';
  return answer === q.answer ? 'right' : 'wrong';
}

export function stats(a, list) {
  const result = { right: 0, wrong: 0, blank: 0, answered: 0, total: list.length };
  for (const q of list) result[verdict(a, q)]++;
  result.done = result.total - result.blank;
  return result;
}

export function wrongQuestions(attempt, list) {
  return attempt?.submitted ? list.filter(q => verdict(attempt, q) === 'wrong') : [];
}
