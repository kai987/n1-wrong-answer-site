// The practice desk only needs the short explanation, not the seed passages
// and option analyses used by the separate cloud review page.
let december2025;
let december2026;

export async function loadDetails(exam, scope) {
  if (exam.id === '2026-12' && !december2026) {
    const { DECEMBER_NOTES } = await import('../data/notes-2026-12.js');
    december2026 = DECEMBER_NOTES;
  }
  if (exam.id === '2025-12' && scope !== 4 && !december2025) {
    const { BASE_QUESTIONS } = await import('../data/base-questions.js');
    december2025 = new Map(BASE_QUESTIONS.map(item => [item.number, item]));
  }
}

export function detailFor(exam, q) {
  if (exam.id === '2026-12' && december2026) return { explanation: december2026[q.id] };
  if (exam.id === '2025-12' && !q.audio) return december2025?.get(q.number);
}
