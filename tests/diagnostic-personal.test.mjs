import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{JSDOM}=require('jsdom'),Diagnostic=require('../diagnostic.js'),Personal=require('../diagnostic-report.js');
const {analysis}=JSON.parse(fs.readFileSync(new URL('./fixtures/personal-report.json',import.meta.url)));
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6n0AAAAASUVORK5CYII=';
const flush=()=>new Promise(resolve=>setImmediate(resolve)),sid='00000000-0000-4000-8000-000000000001';
async function fixture({failOnce=false,preparePhoto=async()=>png,deferred=false}={}) {
 const dom=new JSDOM('<section id="diagnosticSection"><p id="diagnosticStatus"></p><button id="diagnosticRetry" hidden></button><div id="diagnosticView"></div></section>',{url:'https://studyflow.test'}),doc=dom.window.document;
 let state=null,saved={status:'absent'},generated=0,release;const calls=[],payloads=[];
 const question={id:'c21',topic:'chain',difficulty:2,prompt:'Deriva (3x²+1)⁴.',hints:[],options:[{id:'a',text:'4(3x²+1)³'},{id:'b',text:'24x(3x²+1)³'}]};
 const service={async act(action,id,payload){calls.push({action,id,payload});if(action==='history')return [];if(action==='start')state={id:sid,status:'active',answered:0,deadline:new Date(Date.now()+600000).toISOString(),question,feedback:null,report:[],reason:'Inicio'};if(action==='answer')state={...state,answered:1,feedback:{correct:false,selected_option:'a',correct_option:'b',explanation:payload.explanation,solution:'24x(3x²+1)³',message:'Revisa el factor interno',hints_used:0}};if(action==='finish')state={...state,status:'completed'};return state;},async readReport(){return {...saved,questions:[{id:'c21',prompt:question.prompt}]};},async diagnose(id,payload){generated++;payloads.push(payload);if(failOnce&&generated===1)throw Error('No pude leer tus pasos en las fotos. Toma una foto más nítida.');if(deferred)await new Promise(resolve=>{release=resolve;});saved={status:'completed',analysis,model:'gemini-3.5-flash-lite'};return saved;}};
 const mount=()=>Diagnostic.mount({document:doc,userId:'student',service,storage:dom.window.sessionStorage,personalFactory:Personal,preparePhoto});
 let controller=mount();await controller.ready;await flush();
 const submit=id=>doc.getElementById(id).dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
 return {doc,dom,calls,payloads,get generated(){return generated;},async start(){doc.getElementById('personalSetupConsent').checked=true;submit('diagnosticSetupForm');await flush();},async photo(){const input=doc.getElementById('personalQuestionPhoto');Object.defineProperty(input,'files',{value:[new dom.window.File(['photo'],'steps.png',{type:'image/png'})]});input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await flush();},async answer(){doc.querySelector('input[name="answer"][value="a"]').checked=true;submit('diagnosticAnswerForm');await flush();},async finish(){doc.querySelector('[data-diag="finish"]').click();await flush();await flush();},async reload(){controller.destroy();controller=mount();await controller.ready;await flush();},submit,release(){release?.();},destroy(){controller.destroy();},close(){controller.destroy();dom.window.close();}};
}
test('el diagnóstico con IA requiere consentimiento y pasos o una foto, sin ocultar el motivo',async()=>{
 const a=await fixture();try{
  a.submit('diagnosticSetupForm');await flush();assert.equal(a.calls.filter(c=>c.action==='start').length,0);assert.match(a.doc.getElementById('diagnosticStatus').textContent,/Confirma/);
  await a.start();await a.answer();assert.equal(a.calls.filter(c=>c.action==='answer').length,0);assert.match(a.doc.getElementById('diagnosticStatus').textContent,/foto/);
 }finally{a.close();}
});
test('foto sin transcribir: vista previa, respuesta, diagnóstico automático, plan y recarga',async()=>{
 const a=await fixture();try{
  await a.start();await a.photo();assert.ok(a.doc.querySelector('.personal-photo-preview img'));
  assert.equal(a.doc.getElementById('diagnosticExplanation').value,'');
  await a.answer();assert.equal(a.calls.find(c=>c.action==='answer').payload.explanation,'');
  await a.finish();assert.equal(a.generated,1);assert.deepEqual(a.payloads[0].photos,[{question_id:'c21',data_url:png}]);assert.equal(a.payloads[0].adultConfirmed,true);
  const report=a.doc.getElementById('diagnosticPersonalReport');assert.match(report.textContent,/Qué puedes mejorar/);assert.match(report.textContent,/Multiplica 4u³ por 6x/);assert.match(report.textContent,/Tu plan de práctica/);assert.match(report.textContent,/Lectura de la foto/);
  await a.reload();assert.equal(a.generated,1);assert.match(a.doc.getElementById('diagnosticPersonalReport').textContent,/Tu diagnóstico personal/);
 }finally{a.close();}
});
test('foto ilegible: avisa, conserva la foto para reemplazarla y permite reintentar',async()=>{
 const a=await fixture({failOnce:true});try{
  await a.start();await a.photo();await a.answer();await a.finish();
  assert.match(a.doc.getElementById('diagnosticPersonalReport').textContent,/foto más nítida/);assert.ok(a.doc.querySelector('#diagnosticPersonalReport img'));
  a.doc.querySelector('[data-personal="generate"]').click();await flush();assert.equal(a.generated,2);assert.match(a.doc.getElementById('diagnosticPersonalReport').textContent,/Tu diagnóstico personal/);
 }finally{a.close();}
});
test('si no se puede abrir una foto, informa el error y no pierde el texto escrito',async()=>{
 const a=await fixture({preparePhoto:async()=>{throw Error('La foto es demasiado pequeña');}});try{
  await a.start();a.doc.getElementById('diagnosticExplanation').value='Derivé ambas capas de la función.';await a.photo();assert.match(a.doc.getElementById('diagnosticPhotoAttachment').textContent,/demasiado pequeña/);assert.equal(a.doc.getElementById('diagnosticExplanation').value,'Derivé ambas capas de la función.');
 }finally{a.close();}
});
test('cerrar sesión mientras la IA responde no vuelve a mostrar fotos ni informes privados',async()=>{
 const a=await fixture({deferred:true});try{
  await a.start();await a.photo();await a.answer();await a.finish();a.destroy();a.release();await flush();assert.equal(a.doc.getElementById('diagnosticPersonalReport').innerHTML,'');
 }finally{a.release();a.close();}
});
