// Admin-only packaging. The cloud media key is separate from the QR unlock code.
// Upload only encrypted, annotation-free page renditions, never PDFs or audio.
import { createCipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { homedir } from 'node:os';
import { exams } from '../js/practice/model.js';

const output = resolve(process.argv[2] || '.');
if (output === process.cwd() || output.startsWith(process.cwd() + '/')) throw Error('Use a private temporary directory outside Git');
mkdirSync(output, {recursive:true, mode:0o700});
const keys = JSON.parse(readFileSync(join(homedir(),'.local/share/n1-wrong-answer-site/cloud-v1/worker.json'),'utf8'));
const key = Buffer.from(keys.MATERIAL_KEY,'hex');
let batch = [], size = 0, part = 0, count = 0;
function flush() {
  if (!batch.length) return;
  writeFileSync(join(output, 'batch-' + String(++part).padStart(3, '0') + '.json'), JSON.stringify(batch), {flag:'wx',mode:0o600});
  batch = []; size = 0;
}
function store(path, file) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(path));
  const bytes = Buffer.concat([iv, cipher.update(readFileSync(file)), cipher.final(), cipher.getAuthTag()]);
  const value = bytes.toString('base64');
  if (size + value.length > 8000000) flush();
  batch.push({key:path, value, base64:true});
  size += value.length;
  count++;
}

for (const exam of exams) {
  const folder = join('papers-local',exam.id);
  const pages = new Set(exam.questions.flatMap(q=>q.pages));
  for (const page of pages) store(exam.id+'/'+page+'.png',join(folder,page+'.png'));
  if (existsSync(join(folder,'cards.json'))) store(exam.id+'/cards.json',join(folder,'cards.json'));
  if (exam.id === '2025-07') {
    store(exam.id+'/part5.json', join(homedir(),'.local/share/n1-wrong-answer-site/cloud-v1/2025-07-part5.json'));
  }
  if (!exam.transcriptOnly) {
    const dir = join(process.argv[3],exam.id);
    const names = readdirSync(dir).filter(n=>/^t-\d+\.jpg$/.test(n)).sort();
    if (!names.length) throw Error('Missing transcript for '+exam.id);
    names.forEach((name,i)=>{
      if (parseInt(name.slice(2))!==i+1) throw Error('Transcript gap');
      store(exam.id+'/t'+(i+1)+'.jpg',join(dir,name));
    });
  }
}
flush();
console.log(count, 'encrypted keys in',part,'batches');
