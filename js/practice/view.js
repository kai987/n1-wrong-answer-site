import { esc, optLabel } from '../utils.js';
import { exams, scopes, sections, selectQuestions, stats, verdict } from './model.js';
import { unlocked } from './vault.js';
import { hasPaper, media } from './media.js';

const words = { right: '正确', wrong: '错误', blank: '未答', answered: '已答' };

export function yearList(selected, progress) {
  const years = [...new Set(exams.map(e => e.id.slice(0, 4)))];
  return years.map(year => {
    const months = ['07', '12'].map(month => {
      const id = year + '-' + month;
      const exam = exams.find(e => e.id === id);
      if (!exam) return '<span class="missing">' + (year === '2020' ? '7 月停考' : '12 月未收录') + '</span>';
      const status = progress(exam);
      return `<button data-paper="${id}" aria-pressed="${id === selected.id}" aria-label="${exam.title}">
        ${Number(month)} 月 <span>${status || (hasPaper(exam) ? exam.questions.length + ' 题' : '答题卡')}</span>
      </button>`;
    }).join('');
    return `<div class="year-row"><strong>${year}</strong>${months}</div>`;
  }).join('');
}

export function settings(exam, scope, getAttempt, instant, retryAttempt) {
  const list = selectQuestions(exam, scope);
  const attempt = getAttempt(scope);
  const full = hasPaper(exam);
  const options = scopes.map((name, i) => {
    const qs = selectQuestions(exam, i);
    const saved = getAttempt(i);
    const info = saved ? (saved.submitted ? '已交卷' : stats(saved, qs).done + ' / ' + qs.length) : qs.length + ' 题';
    return `<button class="scope" data-scope="${i}" aria-pressed="${i === scope}">${name}<small>${info}</small></button>`;
  }).join('');
  const status = attempt?.submitted ? '查看成绩' : attempt ? '继续答题' : '开始答题';
  const retry = attempt?.submitted && stats(attempt, list).wrong;
  return `<div class="cover">
      <span>JLPT N1　 /　${full ? '原卷练习' : '答题卡模式'}</span>
      <h2>${exam.title}</h2>
      <div>笔试 ${exam.questions.filter(q => !q.audio).length} 题　·　听力 ${selectQuestions(exam, 4).length} 题${exam.transcriptOnly ? '（原文）' : ''}</div>
    </div>
    <div class="setup-body">
      ${full ? '' : '<p class="alert">扫描个人二维码解锁试卷与录音，或选择本机资料夹。未解锁时可配合纸质试卷使用答题卡。</p>'}
      <h3>答题范围</h3><div class="scope-list">${options}</div>
      ${attempt ? `<p class="muted">${attempt.instant ? '逐题判分' : '交卷判分'}　·　${attempt.submitted ? '答对 ' + stats(attempt,list).right : '已答 ' + stats(attempt,list).done} / ${list.length} 题</p>`
        : `<label class="instant"><input id="instant" type="checkbox" ${instant ? 'checked' : ''}> 逐题判分</label>
        <p class="muted" id="instantHint">${modeHint(instant)}</p>`}
      <button class="btn primary launch" data-action="start">${status}<span aria-hidden="true">→</span></button>
      <div class="line extras">
        ${retry ? `<button data-action="retry" class="text-button">${retryAttempt?.submitted ? '查看重练成绩' : retryAttempt ? '继续重练' : '重练错题 · ' + retry + ' 题'}</button>` : ''}
        ${attempt ? '<button class="text-button" data-action="reset">重新开始</button>' : ''}
      </div>
    </div>`;
}

export function modeHint(instant) {
  return instant ? '选定后立即显示答案，不能改选。' : '交卷后统一判分，交卷前可以改选。';
}

export function grid(list, a, all) {
  const groups = sections.map(() => []);
  const flags = new Set(a.flags);
  list.forEach((q, index) => {
    if (all || list[a.current].section === q.section) groups[q.section - 1].push(index);
  });
  return groups.map((indices, i) => {
    if (!indices.length) return '';
    const name = sections[i];
    const done = indices.filter(index => a.answers[list[index].id]).length;
    return `<div class="grid-section"><div class="line"><b>${name}</b><span class="muted">${done} / ${indices.length}</span></div>
      <div class="numbers">${indices.map(index => {
        const q = list[index];
        const mark = flags.has(q.id);
        const state = verdict(a, q);
        return `<button class="${state} ${mark ? 'marked' : ''}" data-jump="${index}" aria-current="${a.current === index}"
          aria-label="${q.id} ${words[state]}${mark ? ' 已标记' : ''}">${q.number}</button>`;
      }).join('')}</div></div>`;
  }).join('');
}

export function controls(list, a, detail) {
  const q = list[a.current];
  const choice = a.answers[q.id];
  const marked = a.flags.includes(q.id);
  const graded = a.submitted || (a.instant && choice);
  const state = verdict(a, q);
  const last = a.current === list.length - 1;
  const choices = Array.from({ length: q.choices }, (_, index) => {
    const n = index + 1;
    const result = graded && (n === q.answer ? 'right' : n === choice ? 'wrong' : '');
    return `<button class="pick ${result || ''}" data-choice="${n}" aria-pressed="${n === choice}" ${graded ? 'disabled' : ''}>${n}</button>`;
  }).join('');
  return `<div class="line question-heading">
      <div><span class="muted">問題 ${q.part} · ${q.type}</span>
        <h2 aria-live="polite">${q.label}</h2></div>
      ${a.submitted ? '' : `<button class="flag" data-action="flag" aria-pressed="${marked}">${marked ? '★ 已标记' : '☆ 标记'}</button>`}
    </div>
    <div class="picks" role="group" aria-label="${q.label}的选项">${choices}</div>
    ${graded ? `<div class="feedback ${state}" role="status">${words[state]}　你的选择 ${optLabel(choice) || '—'}　参考答案 ${optLabel(q.answer)}</div>` : ''}
    ${graded && detail ? `<details class="explanation"><summary>查看解析</summary>${esc(detail.explanation)}</details>` : ''}
    <div class="turn">
      <button class="btn" data-move="-1" ${a.current === 0 ? 'disabled' : ''}>上一题</button>
      <button class="btn primary" ${last ? 'data-action="finish"' : 'data-move="1"'}>${last ? (a.submitted ? '查看成绩' : '交卷') : '下一题'}</button>
    </div>`;
}

export function report(exam, list, a, isRetry, retryAttempt) {
  const total = stats(a, list);
  const percent = Math.round(100 * total.right / total.total);
  const names = [['notes.pdf', '笔试解析'], ['transcript.pdf', '听力原文']];
  const docs = names.map(([file, name], index) => {
    if (exam.transcriptOnly || !list.some(q => q.audio === Boolean(index)) || (exam.id === '2026-07' && !index)) return '';
    const url = media(exam.id, file);
    if (!url && unlocked()) return `<button class="text-button" data-doc="${file}">下载${name}</button>`;
    return url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${name} ↗</a>` : '';
  }).join('');
  const rows = sections.map((name, i) => {
    const s = stats(a, list.filter(q => q.section === i + 1));
    return s.total ? `<tr><th>${name}</th><td>${s.right}</td><td>${s.wrong}</td><td>${s.blank}</td></tr>` : '';
  }).join('');
  return `<div class="line desk-top"><h1>${exam.title} · ${isRetry ? '错题重练' : '答题结果'}</h1><a href="#papers">返回选卷</a></div>
    <div class="report-layout"><div>
      <section class="card score">
        <div class="cover"><span>正确率</span><h2>${percent}%</h2><div>答对 ${total.right}　·　答错 ${total.wrong}　·　未答 ${total.blank}</div></div>
        <div class="setup-body">
          <table><thead><tr><th>分类</th><th>答对</th><th>答错</th><th>未答</th></tr></thead><tbody>${rows}</tbody></table>
          <p class="muted">按答对题数占本次总题数的比例计算，仅供练习参考。JLPT 官方成绩采用尺度得分。</p>
          <div class="tools">${docs}</div>
          ${total.wrong ? `<button class="btn primary launch" data-action="retry">${!isRetry && retryAttempt?.submitted ? '查看重练成绩' : !isRetry && retryAttempt ? '继续重练' : '重练错题 · ' + total.wrong + ' 题'}<span>→</span></button>` : ''}
          <button class="btn launch" data-action="reset">重新开始</button>
        </div>
      </section>
    </div>
    <section class="card breakdown"><h2>逐题回看</h2>
      <p class="muted">点击题号查看试卷、你的选择和参考答案。</p>
      <div class="legend"><b class="right">正确</b><b class="wrong">错误</b><b>未答</b></div>
      ${grid(list, a, true)}
    </section></div>`;
}
