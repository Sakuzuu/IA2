import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{JSDOM}=require('jsdom');
const App=require('../app.js'),Workspace=require('../workspace.js');
const flush=()=>new Promise(resolve=>setImmediate(resolve));

async function setup(hash='') {
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://studyflow.test/'+hash}),win=dom.window,doc=win.document;
 win.scrollTo=()=>{};
 doc.querySelector('main.shell').hidden=false;
 doc.getElementById('studyflow-auth-root').hidden=true;
 win.StudyFlowApp=App.init(doc);
 const ui=Workspace.mount({document:doc,window:win});
 const submit=id=>doc.getElementById(id).dispatchEvent(new win.Event('submit',{bubbles:true,cancelable:true}));
 const click=selector=>doc.querySelector(selector).click();
 const visible=()=>[...doc.querySelectorAll('[data-workspace-view]')].filter(el=>!el.hidden).map(el=>el.dataset.workspaceView);
 return {win,doc,ui,submit,click,visible,close:()=>win.close()};
}

test('la navegación muestra una sola tarea y mantiene los enlaces directos de diagnóstico',async()=>{
 const a=await setup('#diagnosticSection');
 try {
  assert.deepEqual(a.visible(),['diagnostic']);
  a.click('.section-nav a[href="#workspace"]');
  assert.deepEqual(a.visible(),['academic']);
  assert.equal(a.win.location.hash,'#workspace');
  assert.equal(a.doc.querySelector('.section-nav a[aria-current="page"]').hash,'#workspace');
  assert.equal(a.doc.activeElement.id,'workspaceTitle');
  a.ui.navigate('calendarSection');assert.deepEqual(a.visible(),['calendar']);
  a.win.history.back();await new Promise(resolve=>a.win.setTimeout(resolve,25));
  assert.deepEqual(a.visible(),['academic']);
 }finally{a.close();}
});

test('amigos y ajedrez comparten comunidad y conservan las vistas al alternar',async()=>{
 const a=await setup();
 try {
  a.ui.navigate('friendsSection');
  a.doc.getElementById('chessBoard').dataset.game='partida-en-curso';
  a.click('.community-tabs a[href="#chessSection"]');
  assert.deepEqual(a.visible(),['community']);
  assert.equal(a.doc.querySelector('[data-community-view="friends"]').hidden,true);
  assert.equal(a.doc.querySelector('[data-community-view="chess"]').hidden,false);
  a.ui.navigate('summary');a.ui.navigate('chessSection');
  assert.equal(a.doc.getElementById('chessBoard').dataset.game,'partida-en-curso');
 }finally{a.close();}
});

test('registrar la primera nota guía a crear materia y vuelve al formulario de nota',async()=>{
 const a=await setup();
 try {
  const trigger=a.doc.querySelector('.recent-card [data-open-dialog="gradeDialog"]');trigger.click();
  assert.equal(a.doc.getElementById('subjectDialog').open,true);
  assert.match(a.doc.getElementById('workspaceNotice').textContent,/Primero crea una materia/);
  a.submit('subjectForm');await flush();
  assert.equal(a.doc.getElementById('subjectDialog').open,true,'Una validación fallida no debe cerrar el formulario');
  a.doc.getElementById('subjectName').value='Cálculo';a.submit('subjectForm');await flush();
  assert.equal(a.doc.getElementById('subjectDialog').open,false);
  assert.equal(a.doc.getElementById('gradeDialog').open,true);
  a.doc.getElementById('gradeValue').value='87';a.doc.getElementById('gradeLabel').value='Parcial 1';
  a.submit('gradeForm');await flush();
  assert.equal(a.doc.getElementById('gradeDialog').open,false);
  assert.match(a.doc.getElementById('overallAverage').textContent,/87\/100/);
  assert.match(a.doc.getElementById('homeRecentGrades').textContent,/Cálculo/);
  assert.match(a.doc.getElementById('homeRecentGrades').textContent,/Parcial 1/);
  assert.deepEqual(a.visible(),['home']);
  assert.equal(a.doc.activeElement,trigger);
 }finally{a.close();}
});

test('un error de sincronización conserva el formulario abierto y sus datos',async()=>{
 const a=await setup();
 try {
  const service={loadAcademicData:async()=>({data:{subjects:[],grades:[]}}),addSubject:async()=>({error:new Error('offline')})};
  await a.win.StudyFlowApp.connectCloud(service,'student');
  a.click('[data-open-dialog="subjectDialog"]');
  a.doc.getElementById('subjectName').value='Álgebra';a.submit('subjectForm');await flush();
  assert.equal(a.doc.getElementById('subjectDialog').open,true);
  assert.equal(a.doc.getElementById('subjectName').value,'Álgebra');
  assert.match(a.doc.getElementById('subjectError').textContent,/No se pudo guardar/);
 }finally{a.close();}
});

test('editar la meta y cambiar de tema conserva la sección y actualiza el resumen',async()=>{
 const a=await setup('#workspace');
 try {
  a.click('[data-open-dialog="goalDialog"]');a.doc.getElementById('goal').value='90';a.submit('goalForm');
  assert.equal(a.doc.getElementById('goalDialog').open,false);
  assert.equal(a.doc.getElementById('goalDisplay').textContent,'90/100');
  a.doc.getElementById('themeToggle').click();
  assert.equal(a.doc.documentElement.dataset.theme,'dark');
  assert.deepEqual(a.visible(),['academic']);
  a.click('[data-open-dialog="subjectDialog"]');a.ui.closeDialogs();
  assert.equal(a.doc.getElementById('subjectDialog').open,false);
 }finally{a.close();}
});

test('el resumen trata nombres y descripciones como texto y el salto al contenido conserva la vista',async()=>{
 const a=await setup('#workspace');
 try {
  const state=a.win.StudyFlowApp.state;
  state.subjects.push({id:1,name:'<img src=x onerror=alert(1)>'});
  state.grades.push({id:1,subjectId:1,date:'2026-11-24',value:90,label:'<script>bad()</script>',academicYear:'2026-2027'});
  a.win.StudyFlowApp.render();
  assert.equal(a.doc.querySelectorAll('#homeRecentGrades img,#homeRecentGrades script').length,0);
  assert.match(a.doc.getElementById('homeRecentGrades').textContent,/<script>bad/);
  a.click('.skip-link');assert.deepEqual(a.visible(),['academic']);
  assert.equal(a.doc.activeElement.id,'workspaceTitle');
 }finally{a.close();}
});
