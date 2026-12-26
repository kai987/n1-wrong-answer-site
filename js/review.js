import { questionLabel } from './practice/mistakes.js';
import { INTERVALS } from './constants.js';
import { addDaysFrom, dateOnly, isoToday } from './utils.js';

export function todayString() {
  return dateOnly(isoToday());
}

export function isDue(question, today = todayString()) {
  return !question.mastered && (!question.nextReview || question.nextReview <= today);
}

export function applyReviewResult(question, known, today = todayString()) {
  const next = {
    ...question,
    reviewCount: (question.reviewCount || 0) + 1,
    lastResult: known ? 'known' : 'again',
  };

  if (!known) {
    next.reviewStep = 0;
    next.nextReview = addDaysFrom(today, 1);
    next.mastered = false;
    return next;
  }

  next.reviewStep = Math.min((question.reviewStep || 0) + 1, INTERVALS.length);
  const interval = INTERVALS[Math.min(next.reviewStep - 1, INTERVALS.length - 1)];
  next.nextReview = addDaysFrom(today, interval);
  next.mastered = next.reviewStep >= INTERVALS.length;
  return next;
}

// Repository mutations replace rows. Weak keys let a replaced row's search
// text go away with it, including long reading passages.
const searchIndex = new WeakMap();
const fold = text => text.normalize('NFKC').toLowerCase();

function searchText(question) {
  if (!searchIndex.has(question)) {
    const fields = [
      question.sourceExam, questionLabel(question), question.category, question.subtype,
      question.passage, question.context, question.stem, question.keyPoint,
      question.explanation, question.wrongReason,
      ...(question.options || []), ...(question.optionExplanations || []),
    ];
    searchIndex.set(question, fold(fields.join(' ')));
  }
  return searchIndex.get(question);
}

export function filterQuestions(items, filters) {
  const search = fold(String(filters.search || '').trim());
  return items.filter(question =>
    (filters.source === 'all' || question.sourceExam === filters.source)
    && (filters.category === 'all' || question.category === filters.category)
    && (!search || searchText(question).includes(search))
  );
}

export function buildDueQueue(items, filters, today = todayString(), requestedId = null) {
  const scoped = filterQuestions(items, filters);
  let queue = scoped.filter(question => isDue(question, today));
  if (!queue.length) queue = scoped.filter(question => !question.mastered);

  queue.sort((a, b) =>
    b.sourceExam.localeCompare(a.sourceExam)
    || String(a.nextReview || '').localeCompare(String(b.nextReview || ''))
    || a.number - b.number
  );

  // Manual review from the full list can include a mastered or future item.
  const requested = requestedId && scoped.find(q => q.id === requestedId);
  if (requested && !queue.includes(requested)) queue.unshift(requested);
  return queue;
}
