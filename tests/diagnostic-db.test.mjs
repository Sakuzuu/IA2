import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {execFileSync} from "node:child_process";
const url=process.env.DIAGNOSTIC_TEST_DATABASE_URL;
const uid="00000000-0000-4000-8000-000000000001",other="00000000-0000-4000-8000-000000000002";
const literal=v=>"'"+String(v).replaceAll("'","''")+"'";
function sql(query){return execFileSync("psql",["-X","-qAt","-v","ON_ERROR_STOP=1",url],{input:query,encoding:"utf8",stdio:["pipe","pipe","pipe"]}).trim();}
function rpc(action,id=null,payload={},user=uid){
 const result=sql("begin; set local request.jwt.claim.sub="+literal(user)+"; set local role authenticated; select public.diagnostic_action("+literal(action)+","+(id?literal(id)+"::uuid":"null")+","+literal(JSON.stringify(payload))+"::jsonb); commit;");
 return result?JSON.parse(result):null;
}
test("Postgres: aislamiento, corrección, adaptación y persistencia",{skip:!url},async t=>{
 sql("create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated; insert into auth.users values("+literal(uid)+"),("+literal(other)+");");
 sql(fs.readFileSync(new URL("../supabase/ia1.sql",import.meta.url),"utf8"));
 sql(fs.readFileSync(new URL("../supabase/ia2.sql",import.meta.url),"utf8"));
 sql(fs.readFileSync(new URL("../supabase/ia3.sql",import.meta.url),"utf8"));
 sql("update studyflow_diagnostic.ai_settings set server_secret_hash=encode(sha256(convert_to('test-server','UTF8')),'hex') where id;");
 const bank=JSON.parse(fs.readFileSync(new URL("../supabase/seed/diagnostic-questions.json",import.meta.url)));
 await t.test("soluciones y escrituras bloqueadas al cliente",()=>{
  assert.throws(()=>sql("set role authenticated; select * from public.diagnostic_solutions;"));
  assert.throws(()=>sql("set role anon; select public.diagnostic_action('load');"));
  assert.throws(()=>sql("set role authenticated; select public.diagnostic_action('load');"));
  assert.throws(()=>sql("set role authenticated; insert into public.diagnostic_sessions(user_id,topics,duration_minutes,deadline) values("+literal(uid)+",array['basics'],15,now());"));
 });
 let s;
 await t.test("inicio idempotente y respuestas ocultas",()=>{
  s=rpc("start",null,{topics:["chain"],minutes:15});
  assert.equal(s.question.difficulty,2); assert.ok(!JSON.stringify(s).includes("correct_option"));
  assert.equal(rpc("start",null,{topics:["chain"],minutes:15}).id,s.id);
  assert.equal(rpc("load").id,s.id);
  assert.throws(()=>rpc("load",s.id,{},other));
  assert.equal(sql("begin; set local request.jwt.claim.sub="+literal(other)+"; set local role authenticated; select count(*) from public.diagnostic_sessions; commit;"),"0");
 });
 await t.test("pistas sobreviven recarga y no cuentan como dominio independiente",()=>{
  s=rpc("hint",s.id,{question_id:s.question.id});
  assert.equal(s.question.hints.length,1);assert.equal(rpc("load",s.id).question.hints.length,1);
  const q=bank.find(q=>q.id===s.question.id);
  s=rpc("answer",s.id,{question_id:q.id,option:q.correct_option,explanation:"Procedimiento"});
  assert.equal(s.feedback.correct,true);assert.equal(s.feedback.hints_used,1);
  const duplicate=rpc("answer",s.id,{question_id:q.id,option:"skip"});
  assert.equal(duplicate.answered,1);assert.equal(duplicate.feedback.correct,true);
  s=rpc("next",s.id,{question_id:q.id});
  assert.equal(s.question.difficulty,2);
 });
 await t.test("dos errores conducen a un requisito previo",()=>{
  for(let i=0;i<2;i++){
   const q=s.question;
   s=rpc("answer",s.id,{question_id:q.id,option:"skip"});
   s=rpc("next",s.id,{question_id:q.id});
  }
  assert.equal(s.question.topic,"basics");assert.match(s.reason,/requisito previo/);
 });
 await t.test("una pestaña antigua no altera la pregunta nueva",()=>{
  const before=s.question.id;
  s=rpc("hint",s.id,{question_id:"stale"});
  assert.equal(s.question.id,before);assert.equal(s.question.hints.length,0);
 });
 await t.test("finalizar guarda progreso y permite revisar el historial",()=>{
  const id=s.id;
  s=rpc("finish",id);assert.equal(s.status,"completed");
  assert.equal(rpc("load",id).answered,s.answered);
  assert.equal(rpc("history")[0].id,id);
  assert.ok(Number(sql("select count(*) from public.topic_progress;"))>0);
  assert.equal(rpc("load",null,{},other),null);
 });
 await t.test("dos aciertos sin pistas suben nivel y termina en diez",()=>{
  s=rpc("start",null,{topics:["basics"],minutes:15});
  for(let i=0;i<10;i++){
   const q=bank.find(q=>q.id===s.question.id);
   s=rpc("answer",s.id,{question_id:q.id,option:q.correct_option});
   s=rpc("next",s.id,{question_id:q.id});
   if(i===1) assert.equal(s.question.difficulty,3);
   if(s.status==="completed")break;
  }
  // A single topic has only nine questions: stop cleanly when the bank is exhausted.
  assert.equal(s.status,"completed");assert.equal(s.answered,9);
 });
 await t.test("límite de diez con todos los temas y sin repeticiones",()=>{
  s=rpc("start",null,{topics:["basics","product","chain"],minutes:15});
  const seen=new Set();
  for(let i=0;i<10;i++){
   assert.ok(!seen.has(s.question.id));seen.add(s.question.id);
   const q=bank.find(q=>q.id===s.question.id);
   s=rpc("answer",s.id,{question_id:q.id,option:q.correct_option});
   s=rpc("next",s.id,{question_id:q.id});
  }
  assert.equal(s.status,"completed");assert.equal(s.answered,10);
 });
 await t.test("la fecha límite se aplica en el servidor",()=>{
  s=rpc("start",null,{topics:["product"],minutes:10});
  sql("update public.diagnostic_sessions set deadline=now()-interval '1 second' where id="+literal(s.id));
  s=rpc("load",s.id);assert.equal(s.status,"completed");assert.match(s.reason,/tiempo/);
 });
 await t.test("IA2: autorización, análisis persistente, caché y aislamiento",()=>{
  s=rpc("start",null,{topics:["chain"],minutes:15});
  const q=bank.find(q=>q.id===s.question.id);
  const call=(action,extra={},user=uid)=>{
   const params=[action,s.id,q.id,extra.secret??null,extra.lease??null,extra.analysis?JSON.stringify(extra.analysis):null,extra.model??null];
   const values=params.map((v,i)=>v===null?"null":literal(v)+(i===5?"::jsonb":""));
   return JSON.parse(sql("begin;set local request.jwt.claim.sub="+literal(user)+";set local role authenticated;select public.diagnostic_ai_review("+values.join(",")+");commit;"));
  };
  assert.throws(()=>call("read"));
  s=rpc("answer",s.id,{question_id:q.id,option:q.correct_option,explanation:"Derivé cada capa de la función y multipliqué sus derivadas."});
  assert.equal(call("read").status,"absent");
  assert.throws(()=>call("prepare",{secret:"wrong"}));
  const pending=call("prepare",{secret:"test-server"});assert.equal(pending.status,"pending");
  assert.equal(pending.context.explanation,"Derivé cada capa de la función y multipliqué sus derivadas.");assert.ok(pending.context.verified_solution);
  assert.throws(()=>call("prepare",{secret:"test-server"}));
  assert.throws(()=>call("complete",{secret:"test-server",lease:other,analysis:{}}));
  const analysis={reasoning_status:"partial",summary:"Hay una idea correcta.",first_error:null,next_step:"Escribe el factor interno.",practice:"Deriva (2x+1)²."};
  assert.throws(()=>call("complete",{secret:"test-server",lease:pending.lease,analysis:{summary:"incompleto"},model:"test"}));
  const saved=call("complete",{secret:"test-server",lease:pending.lease,analysis,model:"openai/gpt-5-mini"});assert.equal(saved.status,"completed");
  assert.deepEqual(call("read").analysis,analysis);assert.equal(call("prepare",{secret:"test-server"}).cached,true);
  assert.equal(call("list").length,1);assert.throws(()=>call("read",{},other));
  assert.equal(sql("select count(*) from studyflow_diagnostic.ai_attempts;"),"1");
  s=rpc("next",s.id,{question_id:q.id});
 });
 await t.test("IA3: informe personal, sesión finalizada, evidencia, cuotas y aislamiento",()=>{
  const sid=s.id;
  const call=(action,extra={},user=uid)=>{
   const values=[literal(action),literal(sid),extra.secret===undefined?"null":literal(extra.secret),extra.lease?literal(extra.lease):"null",extra.analysis?literal(JSON.stringify(extra.analysis))+"::jsonb":"null",extra.model?literal(extra.model):"null",literal(extra.reflection||""),literal('{'+(extra.photoIds||[]).join(',')+'}')+"::text[]"];
   return JSON.parse(sql("begin;set local request.jwt.claim.sub="+literal(user)+";set local role authenticated;select public.diagnostic_ai_report("+values.join(',')+");commit;"));
  };
  assert.throws(()=>call('prepare',{secret:'test-server'}),/SESSION_NOT_COMPLETED/);
  s=rpc('finish',sid);
  const initial=call('read');assert.equal(initial.status,'absent');assert.ok(initial.questions.length);
  const qid=initial.questions[0].id;
  assert.throws(()=>call('read',{},other),/SESSION_NOT_FOUND/);
  assert.throws(()=>call('prepare',{secret:'wrong'}),/SERVER_AUTH_REQUIRED/);
  assert.throws(()=>call('prepare',{secret:'test-server',photoIds:['unknown']}),/INVALID_PHOTO_REFERENCE/);
  const before=Number(sql("select count(*) from studyflow_diagnostic.ai_attempts;"));
  const prepared=call('prepare',{secret:'test-server',photoIds:[qid]});assert.equal(prepared.context.answers[0].question_id,qid);assert.ok(prepared.context.answers[0].verified_solution);assert.deepEqual(prepared.context.photo_question_ids,[qid]);
  assert.throws(()=>call('prepare',{secret:'test-server'}),/REVIEW_IN_PROGRESS/);
  const analysis=JSON.parse(fs.readFileSync(new URL('./fixtures/personal-report.json',import.meta.url))).analysis;
  analysis.strengths=[];analysis.improvements[0].question_id=qid;
  const bad=structuredClone(analysis);bad.improvements[0].question_id='stolen';
  assert.throws(()=>call('complete',{secret:'test-server',lease:prepared.lease,analysis:bad,model:'gemini-3.5-flash-lite'}),/INVALID_EVIDENCE/);
  assert.equal(call('complete',{secret:'test-server',lease:prepared.lease,analysis,model:'gemini-3.5-flash-lite'}).status,'completed');
  assert.deepEqual(call('read').analysis,analysis);assert.equal(call('prepare',{secret:'test-server'}).cached,true);assert.equal(Number(sql("select count(*) from studyflow_diagnostic.ai_attempts;")),before+1);
  assert.equal(sql("begin;set local request.jwt.claim.sub="+literal(other)+";set local role authenticated;select count(*) from public.diagnostic_ai_reports;commit;"),'0');
  assert.throws(()=>sql("set role authenticated;insert into public.diagnostic_ai_reports(session_id,user_id,status) values("+literal(sid)+","+literal(uid)+",'completed');"));
  s=rpc('start',null,{topics:['chain'],minutes:15});
 });
 await t.test("IA3: una sesión antigua admite foto en vez de transcribir y respeta el límite compartido",()=>{
  let old=rpc('start',null,{topics:['basics'],minutes:10},other),qid=old.question.id;
  old=rpc('answer',old.id,{question_id:qid,option:'skip'},other);old=rpc('finish',old.id,{},other);
  const call=ids=>JSON.parse(sql("begin;set local request.jwt.claim.sub="+literal(other)+";set local role authenticated;select public.diagnostic_ai_report('prepare',"+literal(old.id)+",'test-server',null,null,null,'',"+literal('{'+ids.join(',')+'}')+"::text[]);commit;"));
  assert.throws(()=>call([]),/PROCEDURE_REQUIRED/);assert.equal(call([qid]).status,'pending');
  sql("insert into studyflow_diagnostic.ai_attempts(user_id) select "+literal(other)+" from generate_series(1,9);");
  sql("update public.diagnostic_ai_reports set status='failed' where session_id="+literal(old.id));
  assert.throws(()=>call([qid]),/USER_DAILY_LIMIT/);
 });
 await t.test("IA2: el límite diario se aplica en la base de datos",()=>{
  const q=bank.find(q=>q.id===s.question.id);
  s=rpc("answer",s.id,{question_id:q.id,option:q.correct_option,explanation:"Apliqué la regla correspondiente y la derivada interna."});
  sql("insert into studyflow_diagnostic.ai_attempts(user_id) select "+literal(uid)+" from generate_series(1,9);");
  assert.throws(()=>sql("begin;set local request.jwt.claim.sub="+literal(uid)+";set local role authenticated;select public.diagnostic_ai_review('prepare',"+literal(s.id)+","+literal(q.id)+",'test-server');commit;"),/USER_DAILY_LIMIT/);
 });

});
