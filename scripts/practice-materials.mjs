// Local worker only. Never ship cards, source pages or generated learner data
// to the public website. This script does not need a database credential.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sections } from '../js/practice/model.js';
import { loadDetails, detailFor } from '../js/practice/details.js';
import { prepare, question } from '../worker/material.mjs';
export { prepare };

export async function sources(examId, qid) {
  const { exam, q } = question(examId, qid);
  const folder = fileURLToPath(new URL('../papers-local/' + exam.id + '/', import.meta.url));
  const pages = q.pages.map(p => folder + p + '.png');
  if (!pages.every(existsSync)) throw new Error('Missing local question pages');
  const pdf = folder + (q.audio ? 'transcript.pdf' : 'notes.pdf');
  const cards = folder + 'cards.json';
  const card = existsSync(cards) ? JSON.parse(readFileSync(cards, 'utf8'))[qid] : null;
  const siblings = exam.questions.filter(item => item.audio === q.audio && item.part === q.part);
  await loadDetails(exam, q.section);
  return {
    exam: exam.id, qid, part: q.part, label: q.label, category: sections[q.section - 1],
    type: q.type, position: siblings.indexOf(q) + 1, inPart: siblings.length,
    correct: q.answer, choices: q.choices, pages,
    reference: existsSync(pdf) ? pdf : null, shortNote: detailFor(exam, q)?.explanation,
    card: card && { stem: card.stem, options: card.options },
  };
}

export function writeQuery(prepared) {
  // No learner text or transcribed string is evaluated as SQL.
  const encoded = Buffer.from(JSON.stringify(prepared)).toString('base64');
  return `select n1_enrichment.complete(convert_from(decode('${encoded}', 'base64'),'UTF8')::jsonb) as saved;`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [mode, exam, ...ids] = process.argv.slice(2);
  if (mode === 'sources' && ids.length) {
    console.log(JSON.stringify(await Promise.all(ids.map(id => sources(exam, id)))));
  } else if (mode === 'prepare') {
    const { job, content } = JSON.parse(readFileSync(0, 'utf8'));
    console.log(writeQuery(await prepare(job, content)));
  } else {
    throw new Error('Use sources YYYY-MM Q1 L1 ... or pipe a {job,content} object to prepare');
  }
}
