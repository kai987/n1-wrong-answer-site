import { exams, newAttempt } from '../js/practice/model.js';
import { gradedMistakes } from '../js/practice/mistakes.js';
import { normalizeImportItem } from '../js/validator.js';

export function question(examId, qid) {
  const exam = exams.find(e => e.id === examId);
  const q = exam?.questions.find(q => q.id === qid);
  if (!q) throw new Error('Unknown exam/question ID');
  return { exam, q };
}

const labels = ['①','②','③','④'];
function check(condition, message) {
  if (!condition) throw new Error(message);
}

export async function prepare(job, draft) {
  check(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(job.id) &&
    typeof job.version === 'string' && Number.isFinite(Date.parse(job.version)), 'Missing or invalid job identity');
  const { id, version, exam, chosen } = job;
  return { id, version, exam, chosen, ...await formatMaterial(job, draft) };
}

export async function formatMaterial(job, draft) {
  const { exam, q } = question(job.exam, job.qid);
  check(job.correct === q.answer && Number.isInteger(job.chosen) && job.chosen !== q.answer &&
    job.chosen >= 1 && job.chosen <= q.choices, 'Inconsistent answer key or learner selection');
  const attempt = newAttempt(true);
  attempt.answers[q.id] = job.chosen;
  const [source] = await gradedMistakes(exam.id + ':0', { base: { attempt } });
  const item = normalizeImportItem({
    ...draft, sourceExam: exam.id, number: q.number + (q.audio ? 100 : 0),
    category: source.category, correctAnswer: q.answer, userAnswer: job.chosen,
  });
  const options = item.options;
  check(options.length === q.choices && new Set(options).size === q.choices &&
    options.every(opt => !/^(?:选项|選択肢)?\s*[1-4①②③④]$/.test(opt)), 'Provide every actual option in paper order');
  check(item.stem !== source.stem && !item.stem.startsWith('問題 ' + q.part + ' · ') &&
    !/暂无|尚未补充|请对照原卷|练习时选择了选项|答题卡模式|待补充|#unlock=|papers-local\//.test(
      [item.stem, item.passage, item.context, ...options, ...item.optionExplanations, item.explanation, item.wrongReason, item.keyPoint].join('\n')),
  'Remove placeholder text and private paths');
  if (q.section === 3 || (!q.audio && q.part === 7)) {
    check(item.passage.length >= 20 && item.context.length >= 5 && item.context !== item.passage,
      'Include the entire passage and a separate Japanese summary');
  }
  if (q.audio) check(item.context.length >= 5, 'Include the listening transcript or a faithful listening extract');
  check(item.explanation.length >= 15 && item.wrongReason.length >= 15 && item.keyPoint.length >= 5,
    'Include the answer rationale, actual error analysis and a concrete review point');
  check(Array.isArray(draft.option_explanations) && draft.option_explanations.length === q.choices,
    'Missing per-choice analysis');
  const analyses = item.optionExplanations;
  check(new Set(analyses.map(s => s.slice(5))).size === q.choices, 'Explain each choice separately');
  for (const [i, text] of analyses.entries()) {
    const prefix = labels[i] + (i + 1 === q.answer ? ' 正确。' : ' 错误。');
    check(text.startsWith(prefix) && text.length >= 25 && /[\u4e00-\u9fff]/u.test(text.slice(5)),
      'Check choice ' + (i + 1) + ' verdict, order and detailed Chinese explanation');
  }
  return {
    source,
    content: {
      stem: item.stem, passage: item.passage, context: item.context, options,
      option_explanations: analyses, explanation: item.explanation, wrong_reason: item.wrongReason, key_point: item.keyPoint,
    },
  };
}
