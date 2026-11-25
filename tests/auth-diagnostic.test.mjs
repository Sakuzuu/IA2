import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import Auth from '../auth.js';
const require=createRequire(import.meta.url),{JSDOM}=require('jsdom'),Diagnostic=require('../diagnostic.js'),Workspace=require('../workspace.js');
const flush=()=>new Promise(resolve=>setImmediate(resolve));

async function account({hash='',diagnostic=Diagnostic,academic=true,loggedIn=true}={}) {
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://studyflow.test/'+hash}),win=dom.window,doc=win.document;
 win.scrollTo=()=>{};win.StudyFlowWorkspace=Workspace.mount({document:doc,window:win});
 const user={id:'student-1',email:'student@example.test'},profile={id:user.id,username:'student',display_name:'Estudiante'};
 let finishCloud,authChanged,currentSession=loggedIn?{user,access_token:'test-access-token'}:null;
 const client={auth:{getSession:async()=>({data:{session:currentSession}}),onAuthStateChange:callback=>{authChanged=callback;return {data:{subscription:{unsubscribe(){}}}};}},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:profile,error:null})})})}),rpc:async(name,args)=>({data:args.p_action==='history'?[]:null,error:null})};
 if(academic) {
  win.StudyFlowCloud={createService:()=>({})};
  win.StudyFlowApp={connectCloud:()=>new Promise(resolve=>{finishCloud=resolve;}),disconnectCloud(){}};
 }
 win.StudyFlowDiagnostic=diagnostic;
 Auth.initBrowser({document:doc,window:win,config:{url:'https://test.supabase.co',publishableKey:'sb_publishable_test'},sdk:{createClient:()=>client}});
 await flush();
 return {win,doc,client,async open(){doc.querySelector('.section-nav a[href="#diagnosticSection"]').click();await flush();},async signIn(){currentSession={user,access_token:'test-access-token'};authChanged('SIGNED_IN',currentSession);await flush();},async signOut(){currentSession=null;authChanged('SIGNED_OUT',null);await flush();},async finish(){finishCloud?.({error:null});await flush();},async close(){finishCloud?.({error:null});await flush();win.StudyFlowDiagnosticController?.destroy();dom.window.close();}};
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

test('la pantalla de acceso ofrece diagnóstico y conserva ese destino al iniciar sesión',async()=>{
 const a=await account({loggedIn:false});
 try {
  const entry=a.doc.querySelector('[data-action="diagnostic"]');
  assert.ok(entry,'Debe existir una opción de diagnóstico antes de entrar');
  assert.match(a.doc.querySelector('.auth-diagnostic-entry').textContent,/Diagnóstico personalizado con IA/);
  entry.click();
  assert.equal(a.win.location.hash,'#diagnosticSection');
  assert.match(a.doc.getElementById('studyflow-auth-root').textContent,/Inicia sesión para configurar/);
  await a.signIn();await flush();
  assert.equal(a.doc.getElementById('diagnosticSection').hidden,false);
  assert.ok(a.doc.getElementById('diagnosticSetupForm'));
 }finally{await a.close();}
});

test('desde el botón del perfil se configura el diagnóstico, responde y obtiene análisis de IA',async()=>{
 const a=await account();
 const session='00000000-0000-4000-8000-000000000001',calls=[];
 let state=null,review={status:'absent'};
 const analysis={reasoning_status:'incorrect',summary:'Falta la derivada de la función interna.',first_error:'Omitiste el factor 6x.',next_step:'Multiplica por 6x.',practice:'Deriva (2x²+1)⁴.'};
 a.client.rpc=async(name,p)=>{
  calls.push({name,...p});
  if(name==='diagnostic_ai_review')return {data:p.p_action==='list'?[{question:state.question.prompt,...review}]:review,error:null};
  if(p.p_action==='history')return {data:[],error:null};
  if(p.p_action==='start')state={id:session,status:'active',answered:0,deadline:new Date(Date.now()+600000).toISOString(),reason:'Inicio',question:{id:'c21',topic:'chain',difficulty:2,prompt:'Deriva (3x²+1)⁴.',hints:[],options:[{id:'a',text:'4(3x²+1)³'},{id:'b',text:'24x(3x²+1)³'}]},feedback:null,report:[]};
  if(p.p_action==='answer')state={...state,answered:1,feedback:{correct:false,selected_option:'a',correct_option:'b',explanation:p.p_payload.explanation,hints_used:0,solution:'24x(3x²+1)³',message:'Revisa el factor interno'}};
  if(p.p_action==='finish')state={...state,status:'completed'};
  return {data:state,error:null};
 };
 const service=Diagnostic.createService(a.client,{fetch:async(url,options)=>{
  assert.equal(url,'/api/diagnostic/evaluate');
  assert.equal(options.headers.Authorization,'Bearer test-access-token');
  assert.deepEqual(JSON.parse(options.body),{session_id:session,question_id:'c21',adult_confirmed:true});
  review={status:'completed',analysis,model:'gemini-3.5-flash-lite'};
  return new Response(JSON.stringify(review),{status:200,headers:{'Content-Type':'application/json'}});
 }});
 // Replace the fixture's initial controller with the service under test.
 a.win.StudyFlowDiagnosticController.destroy();a.win.StudyFlowDiagnosticController=null;
 a.win.StudyFlowDiagnostic={mount:options=>Diagnostic.mount({...options,service})};
 try {
  a.doc.getElementById('auth-open-profile').click();await flush();
  const entry=a.doc.getElementById('auth-enter-diagnostic');
  assert.ok(entry,'El perfil debe ofrecer una entrada directa');entry.click();await flush();
  assert.equal(a.win.location.hash,'#diagnosticSection');
  assert.ok(a.doc.querySelector('.section-nav a[href="#diagnosticSection"]'));
  assert.equal(a.doc.querySelector('[data-workspace-view="diagnostic"]').hidden,false);
  assert.ok(a.doc.getElementById('diagnosticSection').compareDocumentPosition(a.doc.getElementById('summary'))&a.win.Node.DOCUMENT_POSITION_FOLLOWING);
  a.doc.querySelectorAll('input[name="topic"]').forEach(el=>{el.checked=el.value==='chain';});
  a.doc.getElementById('diagnosticDuration').value='10';
  a.doc.getElementById('diagnosticSetupForm').dispatchEvent(new a.win.Event('submit',{bubbles:true,cancelable:true}));await flush();
  assert.deepEqual(calls.find(c=>c.p_action==='start').p_payload,{topics:['chain'],minutes:10});
  a.doc.querySelector('input[name="answer"][value="a"]').checked=true;
  a.doc.getElementById('diagnosticExplanation').value='Bajé el exponente, pero no derivé lo que está dentro.';
  a.doc.getElementById('diagnosticAnswerForm').dispatchEvent(new a.win.Event('submit',{bubbles:true,cancelable:true}));await flush();
  a.doc.getElementById('diagnosticAiAdult').checked=true;
  a.doc.querySelector('[data-diag="analyze"]').click();await flush();
  assert.match(a.doc.querySelector('.diagnostic-ai').textContent,/Falta la derivada/);
  a.doc.querySelector('[data-diag="finish"]').click();await flush();
  assert.match(a.doc.getElementById('diagnosticView').textContent,/Análisis de IA guardados/);
 }finally{await a.close();}
});

test('entrar abre el resumen directamente y consultar el perfil conserva la práctica en curso',async()=>{
 const a=await account();
 try {
  assert.equal(a.doc.getElementById('studyflow-auth-root').hidden,true);
  assert.equal(a.doc.querySelector('[data-workspace-view="home"]').hidden,false);
  const controller=a.win.StudyFlowDiagnosticController;
  a.doc.getElementById('auth-open-profile').click();await flush();
  assert.equal(a.doc.getElementById('studyflow-auth-root').hidden,false);
  a.doc.getElementById('auth-enter-app').click();await flush();
  assert.equal(a.win.StudyFlowDiagnosticController,controller,'Consultar la privacidad no debe borrar fotos o respuestas de la sesión');
  a.doc.querySelector('.section-nav a[href="#workspace"]').click();
  a.doc.querySelector('[data-open-dialog="subjectDialog"]').click();
  assert.equal(a.doc.getElementById('subjectDialog').open,true);
  await a.signOut();
  assert.equal(a.doc.getElementById('subjectDialog').open,false,'Salir debe cerrar las ventanas de la cuenta');
 }finally{await a.close();}
});
