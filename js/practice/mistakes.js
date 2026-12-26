import { exams, sections, verdict } from './model.js';
import { detailFor, loadDetails } from './details.js';

// Public question identifiers only. Never copy the locally decrypted stem,
// cards, file paths, or media key into a sync request.
export async function gradedMistakes(slot, payload) {
  const [id, scope] = slot.split(':');
  const exam = exams.find(item => item.id === id);
  const wrong = new Map();
  for (const kind of ['base', 'retry']) {
    const a = payload[kind]?.attempt;
    if (!a?.submitted && !a?.instant) continue;
    for (const q of exam.questions) {
      if (verdict(a, q) === 'wrong' && !wrong.has(q.id)) wrong.set(q.id, { kind, q });
    }
  }
  if (wrong.size) await loadDetails(exam, Number(scope)).catch(() => {});
  return Array.from(wrong.values(), ({ kind, q }) => {
    const page = [...new Set([q.pages[0], q.pages.at(-1)])].join('–');
    return {
      kind, id: q.id, category: sections[q.section - 1], subtype: q.type,
      page, choices: q.choices, answer: q.answer,
      stem: `問題 ${q.part} · ${q.label}（${q.type}）`,
      explanation: detailFor(exam, q)?.explanation || `参考答案为选项 ${q.answer}，请对照原卷第 ${page} 页复习。`,
    };
  });
}

export function practiceRef(item) {
  const id = /^真题练习 · ([QL]\d+)$/.exec(item.sourceNote)?.[1];
  if (!id) return null;
  const exam = exams.find(e => e.id === item.sourceExam);
  const q = exam?.questions.find(question => question.id === id);
  if (!q || item.number !== q.number + (q.audio ? 100 : 0)) return null;
  return { exam, q };
}

export function needsMaterial(item) {
  return Boolean(practiceRef(item)) && item.options?.length > 0 &&
    item.options.every((value, i) => value === '选项 ' + (i + 1)) && !item.passage;
}

export const questionLabel = item => practiceRef(item)?.q.id || 'Q' + item.number;
