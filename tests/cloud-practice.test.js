import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import worker, { materialPaths, toDraft, authenticate, generate } from '../worker/index.mjs';
import { transcripts } from '../worker/transcripts.mjs';
import { exams } from '../js/practice/model.js';
import { mergeMaterials } from '../js/material-watch.js';
import { rowToItem } from '../js/questions.js';

test('each booklet and listening question maps to bounded source pages, never to audio or the QR key',()=>{
  let items=0,listening=0;
  for(const exam of exams) {
    const audio=exam.questions.filter(q=>q.audio);
    if (!exam.transcriptOnly) {
      assert.equal(transcripts[exam.id].split(' ').length,audio.length);
      assert.deepEqual(materialPaths(exam,audio.at(-1)),materialPaths(exam,audio.at(-2)));
    }
    for(const q of exam.questions) {
      const paths=materialPaths(exam,q);
      assert.ok(paths.length>0 && paths.length<=6);
      assert.ok(paths.every(p=>p.startsWith(exam.id+'/') && /\/(?:\d+\.png|t\d+\.jpg|cards\.json|part5\.json)$/.test(p)));
      if(q.audio) {
        listening++;
        if(!exam.transcriptOnly)assert(paths.some(p=>/jpg|part5/.test(p)));
      }
      items++;
    }
  }
  assert.equal(items,2120);
  assert.equal(listening,694);
});

const endpoint='https://worker.test/v1/material';
const secret='local-fixture';
const sign=body=>createHmac('sha256',secret).update(body).digest('hex');
function post(json,signature=sign(JSON.stringify(json))){
  return new Request(endpoint,{method:'POST',body:JSON.stringify(json),headers:{'x-n1-signature':signature}});
}
test('only fresh signed wakeups can reach the claim flow',async()=>{
  const env={SIGNING_KEY:secret};
  const wake={ts:Math.floor(Date.now()/1000),request:randomUUID()};
  assert.deepEqual(await authenticate(post(wake),env),wake);
  assert.equal((await worker.fetch(post(wake,'0'.repeat(64)),env)).status,404);
  assert.equal((await worker.fetch(post({...wake,ts:wake.ts-300}),env)).status,404);
  assert.equal((await worker.fetch(new Request(endpoint),env)).status,404);
});

test('answer disagreements, uncertain scans and changed option order cannot produce an explanation',()=>{
  const q={answer:2,choices:3};
  const sample={answer:2,options:['A','B','C'],option_explanations:['甲','乙','丙']};
  assert.throws(()=>toDraft(q,{...sample,uncertain:true}));
  assert.throws(()=>toDraft(q,{...sample,answer:1}));
  assert.throws(()=>toDraft(q,sample,{options:['A','C','B']}));
  assert.throws(()=>toDraft(q,{...sample,options:['A','B']}));
  assert.ok(toDraft(q,sample).option_explanations[1].startsWith('② 正确。'));
});

test('worker gets a new job and returns only an acknowledgement, without exposing the article',async t=>{
  const wake={ts:Math.floor(Date.now()/1000),request:randomUUID()};
  const job={exam:'2026-12',qid:'Q1',chosen:2,correct:1};
  const env={SIGNING_KEY:secret,SUPABASE_URL:'https://project.test',SUPABASE_PUBLISHABLE:'test',
    MATERIAL_KEY:'11'.repeat(32)};
  const card={stem:'試験用の日本語です。',options:['甲','乙','丙','丁']};
  const path='2026-12/cards.json';
  const key=await crypto.subtle.importKey('raw',new Uint8Array(32).fill(17),'AES-GCM',false,['encrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:Buffer.from(path)},key,Buffer.from(JSON.stringify({Q1:card})));
  env.MATERIALS={get:async p=>{assert.equal(p,path);return Uint8Array.from([...iv,...new Uint8Array(encrypted)]).buffer}};
  const content={...card,answer:1,context:'',passage:'',key_point:'先确认词语的含义。',wrong_reason:'误选的词语和句子中的意思不同，不能替换。',
    explanation:'只有第一项符合题干中的意思以及这个句子的语法关系。',
    option_explanations:card.options.map(opt=>opt+'用于校验自动补全时每一条独立选项解释都能写入原来那一道题。')};
  env.AI={run:async()=>({choices:[{message:{content:JSON.stringify(content)}}],usage:{prompt_tokens:210,completion_tokens:314}})};
  assert.equal((await generate({...job,correct:3},env)).failure,'answer');
  let calls=0;
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(url,'https://project.test/rest/v1/rpc/n1_material_exchange');
    const {ticket,proof,result}=JSON.parse(opts.body);
    assert.equal(ticket,wake.request);
    assert.equal(proof,sign('n1-exchange-v1:'+ticket));
    if (++calls===1) {
      assert.equal(result,null);
      return Response.json(job);
    }
    assert.equal(result.content.stem,card.stem);
    assert.equal(result.source.id,job.qid);
    assert.equal(result.content.option_explanations.length,4);
    return Response.json({saved:true});
  });
  const response=await worker.fetch(post(wake),env);
  assert.equal(response.status,204);
  assert.equal(calls,2);
  assert.equal(await response.text(),'');
});

test('background refresh respects device edits and account boundaries',()=>{
  const row={id:'ticket',user_id:'owner',source_exam:'2025-12',category:'読解',source_note:'真题练习 · Q47',
    question_number:47,options:['选项 1','选项 2','选项 3','选项 4'],user_answer:1,correct_answer:2};
  const original=rowToItem(row);
  const previous=new Map([[row.id,original]]);
  const updated={...row,options:['甲','乙','丙','丁'],passage:'本文'};
  const state={items:[original],user:{id:'owner'}};
  assert.equal(mergeMaterials(state,previous,[{...updated,user_id:'other'}]).length,0);
  assert.equal(mergeMaterials(state,previous,[updated]).length,1);
  assert.equal(state.items[0].passage,'本文');
  assert.equal(mergeMaterials(state,previous,[{...updated,passage:'stale'}]).length,0);
});
