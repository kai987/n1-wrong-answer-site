import { practiceRef, questionLabel } from '../practice/mistakes.js';
import { DEFAULT_SOURCE_EXAM } from '../constants.js';
import { dateOnly, isoToday, normalizeSource, optLabel } from '../utils.js';
import { getOptionExplanations } from '../questions.js';

function syncReadingPassageField() {
  const category = document.getElementById('qCategory');
  const field = document.getElementById('readingPassageField');
  const passage = document.getElementById('qPassage');
  if (!category || !field || !passage) return;

  const isReading = category.value === '読解';
  field.classList.toggle('is-hidden', !isReading && !passage.value);
  passage.required = isReading && !document.getElementById('qNumber').readOnly;
}

export function setupOptionEditor() {
  const editor = document.getElementById('optionEditor');
  if (!editor) return;

  editor.innerHTML = [1, 2, 3, 4].map(number => `
    <div class="option-edit option-edit-detailed">
      <strong>${optLabel(number)}</strong>
      <div class="option-edit-body">
        <input class="control" id="opt${number}" required placeholder="选项内容">
        <textarea class="control option-explanation-input" id="optEx${number}" required placeholder="解释这个选项为什么正确或错误"></textarea>
      </div>
    </div>`).join('');

  document.getElementById('qCategory')?.addEventListener('change', syncReadingPassageField);
  syncReadingPassageField();
}

function setQuestionFields(question) {
  const ref = question && practiceRef(question);
  const count = question?.options.length || 4;
  document.getElementById('qSourceExam').readOnly = Boolean(ref);
  document.getElementById('qNumber').readOnly = Boolean(ref);
  document.getElementById('qCategory').disabled = Boolean(ref);
  document.getElementById('opt4').closest('.option-edit').classList.toggle('is-hidden', count === 3);
  document.getElementById('opt4').required = count === 4;
  for (const n of [1, 2, 3, 4]) document.getElementById('optEx' + n).required = !ref && n <= count;
  for (const id of ['qUserAnswer', 'qCorrectAnswer']) document.getElementById(id).options[3].disabled = count === 3;
}

export function clearEditor() {
  setQuestionFields();
  document.getElementById('editorTitle').textContent = '添加错题';
  document.getElementById('editId').value = '';
  document.getElementById('editorForm').reset();
  document.getElementById('qSourceExam').value = DEFAULT_SOURCE_EXAM;
  document.getElementById('qUserAnswer').value = '1';
  document.getElementById('qCorrectAnswer').value = '1';
  document.getElementById('qPassage').value = '';
  [1, 2, 3, 4].forEach(number => {
    const input = document.getElementById(`optEx${number}`);
    if (input) input.value = '';
  });
  syncReadingPassageField();
}

export function fillEditor(question) {
  setQuestionFields(question);
  document.getElementById('editorTitle').textContent = `编辑 ${question.sourceExam} · ${questionLabel(question)}`;
  document.getElementById('editId').value = question.id;
  document.getElementById('qSourceExam').value = question.sourceExam;
  document.getElementById('qNumber').value = practiceRef(question) ? questionLabel(question) : question.number;
  document.getElementById('qCategory').value = question.category;
  document.getElementById('qSubtype').value = question.subtype || '';
  document.getElementById('qPassage').value = question.passage || '';
  document.getElementById('qStem').value = question.stem;
  document.getElementById('qContext').value = question.context || '';
  question.options.forEach((option, index) => {
    document.getElementById(`opt${index + 1}`).value = option;
  });
  getOptionExplanations(question).forEach((explanation, index) => {
    document.getElementById(`optEx${index + 1}`).value = explanation;
  });
  document.getElementById('qUserAnswer').value = question.userAnswer;
  document.getElementById('qCorrectAnswer').value = question.correctAnswer;
  document.getElementById('qExplanation').value = question.explanation;
  document.getElementById('qWrongReason').value = question.wrongReason;
  document.getElementById('qKeyPoint').value = question.keyPoint || '';
  syncReadingPassageField();
}

export function readEditor(existingQuestion = null) {
  const choices = existingQuestion?.options.length === 3 ? [1, 2, 3] : [1, 2, 3, 4];
  return {
    ...(existingQuestion || {}),
    id: existingQuestion?.id || null,
    sourceExam: normalizeSource(document.getElementById('qSourceExam').value),
    number: existingQuestion && practiceRef(existingQuestion) ? existingQuestion.number : Number(document.getElementById('qNumber').value),
    category: document.getElementById('qCategory').value,
    subtype: document.getElementById('qSubtype').value.trim(),
    passage: document.getElementById('qPassage').value.trim(),
    stem: document.getElementById('qStem').value.trim(),
    context: document.getElementById('qContext').value.trim(),
    options: choices.map(number => document.getElementById(`opt${number}`).value.trim()),
    optionExplanations: choices.map(number => document.getElementById(`optEx${number}`).value.trim()),
    userAnswer: Number(document.getElementById('qUserAnswer').value),
    correctAnswer: Number(document.getElementById('qCorrectAnswer').value),
    explanation: document.getElementById('qExplanation').value.trim(),
    wrongReason: document.getElementById('qWrongReason').value.trim(),
    keyPoint: document.getElementById('qKeyPoint').value.trim(),
    page: existingQuestion?.page || '—',
    reviewStep: existingQuestion?.reviewStep || 0,
    nextReview: existingQuestion?.nextReview || dateOnly(isoToday()),
    reviewCount: existingQuestion?.reviewCount || 0,
    lastResult: existingQuestion?.lastResult || null,
    mastered: existingQuestion?.mastered || false,
  };
}
