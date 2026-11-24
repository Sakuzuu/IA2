import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import Auth from '../auth.js';
const require=createRequire(import.meta.url),{JSDOM}=require('jsdom'),Diagnostic=require('../diagnostic.js');
const flush=()=>new Promise(resolve=>setImmediate(resolve));

async function account({hash='',diagnostic=Diagnostic,academic=true}={}) {
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://studyflow.test/'+hash}),win=dom.window,doc=win.document;
 const user={id:'student-1',email:'student@example.test'},profile={id:user.id,username:'student',display_name:'Estudiante'};
 let finishCloud,authChanged;
 const client={auth:{getSession:async()=>({data:{session:{user}}}),onAuthStateChange:callback=>{authChanged=callback;return {data:{subscription:{unsubscribe(){}}}};}},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:profile,error:null})})})}),rpc:async(name,args)=>({data:args.p_action==='history'?[]:null,error:null})};
 if(academic) {
  win.StudyFlowCloud={createService:()=>({})};
  win.StudyFlowApp={connectCloud:()=>new Promise(resolve=>{finishCloud=resolve;}),disconnectCloud(){}};
 }
 win.StudyFlowDiagnostic=diagnostic;
 Auth.initBrowser({document:doc,window:win,config:{url:'https://test.supabase.co',publishableKey:'sb_publishable_test'},sdk:{createClient:()=>client}});
 await flush();
 return {win,doc,async open(){doc.getElementById('auth-enter-app').click();await flush();},async signOut(){authChanged('SIGNED_OUT',null);await flush();},async finish(){finishCloud?.({error:null});await flush();},async close(){finishCloud?.({error:null});await flush();win.StudyFlowDiagnosticController?.destroy();dom.window.close();}};
}

test('el diagnóstico aparece al abrir la cuenta aunque las notas sigan cargando',async()=>{
 const a=await account();
 try {
  await a.open();
  assert.equal(a.doc.querySelector('main.shell').hidden,false);
  assert.equal(a.doc.getElementById('diagnosticSection').hidden,false,'El diagnóstico no debe esperar a las notas');
  assert.ok(a.doc.getElementById('diagnosticSetupForm'));
  assert.equal(a.doc.querySelector('a[href="#diagnosticSection"]').hidden,false);
 }finally{await a.close();}
});

test('el enlace directo al diagnóstico abre la sección con una sesión existente',async()=>{
 const a=await account({hash:'#diagnosticSection'});
 try {
  assert.equal(a.doc.getElementById('studyflow-auth-root').hidden,true);
  assert.equal(a.doc.getElementById('diagnosticSection').hidden,false);
  assert.ok(a.doc.getElementById('diagnosticSetupForm'));
 }finally{await a.close();}
});

test('un fallo del módulo muestra un aviso visible y permite volver a iniciarlo',async()=>{
 const a=await account({diagnostic:null});
 try {
  await a.open();
  assert.equal(a.doc.getElementById('diagnosticSection').hidden,false);
  assert.match(a.doc.getElementById('diagnosticStatus').textContent,/No se pudo iniciar/);
  assert.equal(a.doc.getElementById('diagnosticRetry').hidden,false);
  a.win.StudyFlowDiagnostic=Diagnostic;
  a.doc.getElementById('diagnosticRetry').click();await flush();
  assert.ok(a.doc.getElementById('diagnosticSetupForm'));
  assert.equal(a.doc.getElementById('diagnosticRetry').hidden,true);
 }finally{await a.close();}
});

test('el diagnóstico funciona aunque la sincronización académica no se inicialice',async()=>{
 const a=await account({academic:false});
 try {
  await a.open();
  assert.ok(a.doc.getElementById('diagnosticSetupForm'));
  assert.equal(a.doc.getElementById('diagnosticSection').hidden,false);
  assert.match(a.doc.getElementById('cloudSyncStatus').textContent,/No se pudo inicializar/);
 }finally{await a.close();}
});

test('cerrar sesión durante la carga no vuelve a mostrar secciones privadas',async()=>{
 const a=await account();
 try {
  await a.open();await a.signOut();await a.finish();
  assert.equal(a.doc.querySelector('main.shell').hidden,true);
  assert.equal(a.doc.getElementById('diagnosticSection').hidden,true);
  assert.equal(a.doc.getElementById('diagnosticView').innerHTML,'');
  assert.ok([...a.doc.querySelectorAll('[data-account-nav]')].every(link=>link.hidden));
 }finally{await a.close();}
});
