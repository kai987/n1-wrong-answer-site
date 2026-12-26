import { DEFAULT_SOURCE_EXAM, SEED_VERSION } from './constants.js';
import { itemToRow, questionContent, rowToItem } from './questions.js';
import { requireSupabase } from './supabase.js';
import { dateOnly, isoToday } from './utils.js';

async function seedRows() {
  const { SEED_QUESTIONS } = await import('./data/seed-data.js');
  return SEED_QUESTIONS.map(itemToRow);
}

export async function ensureSeed() {
  const sb = requireSupabase();
  const rows = await seedRows();
  const { data, error } = await sb.rpc('initialize_wrong_answers_exam', {
    p_source_exam: DEFAULT_SOURCE_EXAM,
    p_seed_version: SEED_VERSION,
    p_items: rows,
  });
  if (error) throw error;
  return data === true;
}

export async function loadQuestions(userId, { ensureDefault = true } = {}) {
  const sb = requireSupabase();
  if (ensureDefault) await ensureSeed();

  // Imports may exceed the API's response limit. Keep the user/exam/question
  // order stable and advance by the number actually returned by the server.
  const items = [];
  const pageSize = 500;
  let total;
  do {
    const { data, count, error } = await sb
      .from('wrong_answers')
      .select('*', total === undefined ? { count: 'exact' } : {})
      .eq('user_id', userId)
      .order('source_exam', { ascending: false })
      .order('question_number', { ascending: true })
      .range(items.length, items.length + pageSize - 1);
    if (error) throw error;
    total ??= count;
    if (!data?.length) {
      if (items.length < total) throw new Error('同步期间题库已变化，请重新加载');
      break;
    }
    items.push(...data.map(rowToItem));
    if (total == null && data.length < pageSize) break;
  } while (total == null || items.length < total);
  return items;
}

export async function saveReview(question, userId) {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('wrong_answers')
    .update({
      review_step: question.reviewStep,
      review_count: question.reviewCount,
      next_review_at: question.nextReview,
      last_result: question.lastResult,
      mastered: question.mastered,
      last_reviewed_at: new Date().toISOString(),
    })
    .eq('id', question.id)
    .eq('user_id', userId)
    .select()
    .single();

  if (error) throw error;
  return rowToItem(data);
}

export async function saveQuestion(question, userId) {
  const sb = requireSupabase();

  if (question.id) {
    let update = sb.from('wrong_answers').update(questionContent(question))
      .eq('id', question.id).eq('user_id', userId);
    // An editor opened on an incomplete card must not revert a worker update.
    if (question.updatedAt) update = update.eq('updated_at', question.updatedAt);
    const { data, error } = await update.select().single();
    if (error) throw error;
    return rowToItem(data);
  }

  const { data, error } = await sb
    .from('wrong_answers')
    .insert({ ...itemToRow(question), user_id: userId })
    .select()
    .single();

  if (error) throw error;
  return rowToItem(data);
}

export async function deleteQuestion(id, userId) {
  const sb = requireSupabase();
  const { error } = await sb
    .from('wrong_answers')
    .delete()
    .eq('id', id)
    .eq('user_id', userId);
  if (error) throw error;
}

export async function resetProgress(userId) {
  const sb = requireSupabase();
  const { error } = await sb
    .from('wrong_answers')
    .update({
      review_step: 0,
      next_review_at: dateOnly(isoToday()),
      review_count: 0,
      last_result: null,
      mastered: false,
      last_reviewed_at: null,
    })
    .eq('user_id', userId);
  if (error) throw error;
}

export async function restoreDefaultExam() {
  const sb = requireSupabase();
  const rows = await seedRows();
  const { data, error } = await sb.rpc('replace_wrong_answers_for_exam', {
    p_source_exam: DEFAULT_SOURCE_EXAM,
    p_items: rows,
    p_seed_version: SEED_VERSION,
  });
  if (error) throw error;
  return Number.isInteger(data) ? data : rows.length;
}

export async function replaceAllQuestions(items) {
  const sb = requireSupabase();
  const rows = items.map(itemToRow);
  const { data, error } = await sb.rpc('replace_wrong_answers', { p_items: rows });
  if (error) throw error;
  return Number.isInteger(data) ? data : items.length;
}
