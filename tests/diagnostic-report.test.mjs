import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {validateReport,generateReport,createReportHandler} from '../server/diagnostic-report.mjs';
import {validatePhotos} from '../server/diagnostic-photos.mjs';
const require=createRequire(import.meta.url),Personal=require('../diagnostic-report.js');
const {context,analysis}=JSON.parse(fs.readFileSync(new URL('./fixtures/personal-report.json',import.meta.url)));
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6n0AAAAASUVORK5CYII=';
const photos=[{question_id:'c21',data_url:png}],sid='00000000-0000-4000-8000-000000000001';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
const response=()=>({headers:{},setHeader(k,v){this.headers[k]=v;},status(s){this.statusCode=s;return this;},json(data){this.data=data;return this;}});
const req=body=>({method:'POST',headers:{authorization:'Bearer test.valid.token'},body:{session_id:sid,adult_confirmed:true,photos,...body}});
test('el informe exige evidencia real y una práctica con criterios observables',()=>{
 assert.deepEqual(validateReport(analysis,context),analysis);
 for(const mutate of [v=>v.improvements[0].evidence='Un paso inventado',v=>v.improvements[0].question_id='stolen',v=>v.study_plan[0].minutes=90,v=>v.transcriptions[0].question_id='other',v=>v.evidence_level='sufficient',v=>v.secret='unexpected']){const copy=structuredClone(analysis);mutate(copy);assert.throws(()=>validateReport(copy,context),e=>e.code==='INVALID_AI_REPORT');}
 const bad=structuredClone(analysis);bad.transcriptions[0].readable=false;bad.transcriptions[0].work='';assert.throws(()=>validateReport(bad,context),e=>e.code==='PHOTO_UNREADABLE');
});
test('fotos: formato, contenido, cantidad y tamaño están limitados antes de llamar a la IA',()=>{
 assert.deepEqual(validatePhotos(photos),photos);
 for(const value of [null,Array(11).fill(photos[0]),[{question_id:'c21',data_url:'https://example.com/picture.png'}],[{question_id:'c21',data_url:'data:image/svg+xml;base64,AAAA'}],[{question_id:'c21',data_url:'data:image/png;base64,'+'A'.repeat(64)}]])assert.throws(()=>validatePhotos(value));
 assert.throws(()=>validatePhotos([{question_id:'c21',data_url:'x'.repeat(400001)}]),e=>e.status===413);
});
test('Gemini recibe las imágenes, las preguntas guardadas y el esquema del diagnóstico',async()=>{
 let body;
 const report=await generateReport(context,{credential:'test',photos,fetchImpl:async(url,options)=>{assert.match(url,/generativelanguage\.googleapis\.com/);body=JSON.parse(options.body);return json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(analysis)}}]});}});
 assert.deepEqual(report.analysis,analysis);assert.equal(body.messages[1].content[0].text,JSON.stringify(context));
 assert.equal(body.messages[1].content[2].image_url.url,png);assert.equal(body.response_format.json_schema.name,'studyflow_personal_diagnosis');
 assert.ok(!body.messages[1].content[0].text.includes('base64'));
});
test('API: usa respuestas del propietario y guarda el informe tras analizar la foto',async()=>{
 const actions=[];let received;
 const handler=createReportHandler({env:{DIAGNOSTIC_SERVER_SECRET:'server',GEMINI_API_KEY:'gemini'},fetchImpl:async(url,options)=>{
  if(url.endsWith('/auth/v1/user'))return json({id:'owner'});
  assert.ok(url.endsWith('/diagnostic_ai_report'));const p=JSON.parse(options.body);actions.push(p.p_action);
  assert.deepEqual(p.p_photo_question_ids,['c21']);
  return p.p_action==='prepare'?json({status:'pending',lease:sid,context}):json({status:'completed',analysis,model:'gemini-3.5-flash-lite'});
 },generate:async(ctx,options)=>{assert.deepEqual(ctx,context);received=options.photos;return {analysis,model:'gemini-3.5-flash-lite'};}});
 const res=response();await handler(req(),res);assert.equal(res.statusCode,200);assert.deepEqual(received,photos);assert.deepEqual(actions,['prepare','complete']);
});
test('API: rechaza imágenes inválidas y contexto inventado sin contactar al modelo',async()=>{
 let calls=0;
 const handler=createReportHandler({fetchImpl:async()=>{calls++;throw Error('unexpected');},env:{}});
 for(const body of [{photos:[{question_id:'c21',data_url:'https://private/secret'}]},{answers:[{question_id:'c21'}]},{reflection:'x'.repeat(2001)}]){const res=response();await handler(req(body),res);assert.equal(res.statusCode,400);}
 assert.equal(calls,0);
});
test('API: un informe guardado no vuelve a enviar fotos a Gemini; el fallo libera la reserva',async()=>{
 for(const cached of [true,false]){
  let generated=0;const actions=[];
  const handler=createReportHandler({env:{DIAGNOSTIC_SERVER_SECRET:'server'},fetchImpl:async(url,options)=>{
   if(url.endsWith('/auth/v1/user'))return json({id:'owner'});
   const p=JSON.parse(options.body);actions.push(p.p_action);return json(p.p_action==='prepare'?(cached?{status:'completed',analysis}:{status:'pending',lease:sid,context}):{status:'failed'});
  },generate:async()=>{generated++;throw Error('temporary provider failure');}});
  const res=response();await handler(req(),res);assert.equal(generated,cached?0:1);assert.deepEqual(actions,cached?['prepare']:['prepare','fail']);
 }
});
test('el informe muestra errores, pasos y plan; todos los textos de IA se escapan',()=>{
 const copy=structuredClone(analysis);copy.summary='<img src=x onerror=bad()> Mi procedimiento';
 const html=Personal.renderReport({analysis:copy,model:'gemini-3.5-flash-lite'});
 assert.match(html,/Qué puedes mejorar y cómo hacerlo/);assert.match(html,/Tu plan de práctica/);assert.match(html,/Cómo mejorarlo/);assert.ok(!html.includes('<img'));assert.match(html,/Lectura de la foto/);
});
