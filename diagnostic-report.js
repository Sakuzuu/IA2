(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.StudyFlowPersonalDiagnostic=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function renderReport(result){
  const a=result.analysis;
  const strengths=a.strengths.map(item=>'<article class="personal-strength"><h5>'+esc(item.skill)+'</h5><p>'+esc(item.explanation)+'</p><small>Ejercicio '+esc(item.question_id.toUpperCase())+'</small></article>').join('');
  const areas=a.improvements.map(item=>'<article class="personal-improvement"><h4>'+esc(item.skill)+'</h4><p class="personal-evidence"><strong>'+({procedure:'En tus pasos escribiste',photo:'En tu foto se leyó',reflection:'En tu reflexión escribiste',answer:'Resultado observado'}[item.basis]||'Evidencia')+':</strong> '+esc(item.evidence)+'</p><p>'+esc(item.why)+'</p><h5>Cómo mejorarlo</h5><ol>'+item.steps.map(step=>'<li>'+esc(step)+'</li>').join('')+'</ol><p><strong>Práctica dirigida:</strong> '+esc(item.practice)+'</p><p><strong>Sabrás que mejoraste cuando:</strong> '+esc(item.success_check)+'</p><small>Basado en el ejercicio '+esc(item.question_id.toUpperCase())+'</small></article>').join('');
  const plan=a.study_plan.map(item=>'<li><h5>'+esc(item.title)+' · '+Number(item.minutes)+' minutos</h5><p>'+esc(item.task)+'</p><p><strong>Comprueba:</strong> '+esc(item.success_check)+'</p></li>').join('');
  const transcriptions=(a.transcriptions||[]).map(item=>'<details><summary>Lectura de la foto '+(Number(item.image_index)+1)+' · ejercicio '+esc(item.question_id.toUpperCase())+'</summary><p class="personal-transcription">'+esc(item.readable?item.work:'La imagen no se pudo leer y no se utilizó para atribuir errores.')+'</p></details>').join('');
  return '<p class="eyebrow">DIAGNÓSTICO GENERADO POR IA</p><h3 tabindex="-1">Tu diagnóstico personal</h3><p class="personal-summary">'+esc(a.summary)+'</p>'+(a.evidence_level==='limited'?'<p class="diagnostic-note">Este informe tiene evidencia limitada. Las recomendaciones se refieren únicamente a lo observado en esta sesión.</p>':'')+(strengths?'<h4>Lo que ya estás haciendo bien</h4><div class="personal-strengths">'+strengths+'</div>':'')+'<h4>Qué puedes mejorar y cómo hacerlo</h4>'+areas+'<h4>Tu plan de práctica</h4><ol class="personal-study-plan">'+plan+'</ol>'+(a.follow_up_question?'<p class="personal-follow-up"><strong>Para tu próxima práctica:</strong> '+esc(a.follow_up_question)+'</p>':'')+transcriptions+'<p class="diagnostic-note">'+esc(result.model)+' · Informe guardado en tu cuenta. La IA puede equivocarse; comprueba la lectura de tus fotos y sus explicaciones.</p><button class="button button-secondary" type="button" data-personal="new">Preparar otra sesión</button>';
 }
 function mount({document:doc,service,userId,storage,preparePhoto}){
  const section=doc.getElementById('diagnosticSection'),view=doc.getElementById('diagnosticView');
  let root=doc.getElementById('diagnosticPersonalReport');
  if(!root){root=doc.createElement('div');root.id='diagnosticPersonalReport';view.before(root);}
  root.className='personal-diagnosis';root.hidden=true;
  let state=null,id=null,epoch=0,destroyed=false,pendingMode=null,consent=false,adult=false,reading=false,reportBusy=false,photoBusy=false,result=null,error='',photoError='',reflection='',questions=[],loaded=null;
  const photos=new Map(),win=doc.defaultView;
  const photoReader=preparePhoto||win?.StudyFlowDiagnosticPhotos?.preparePhoto;
  const storageKey=sid=>'studyflow:diagnostic:ai:'+userId+':'+sid;
  function consentFor(sid){try{return JSON.parse(storage?.getItem(storageKey(sid))||'null')?.enabled===true;}catch{return false;}}
  function setup(){const box=doc.getElementById('diagnosticAiSetup');if(box)box.innerHTML='<div class="personal-consent"><p><strong>Recibirás un diagnóstico real de tus pasos:</strong> errores concretos, explicación y un plan de práctica al finalizar.</p><p>Puedes escribir el procedimiento o subir una foto en cada ejercicio. No hace falta transcribirlo.</p><label class="diagnostic-check"><input id="personalSetupConsent" type="checkbox"><span>Tengo 18 años o más y quiero que Gemini analice mis respuestas y las fotos que adjunte.</span></label><p class="diagnostic-note">La cuota gratuita de Google puede usar el contenido para mejorar sus productos. Evita incluir nombres o datos personales. Las fotos no se guardan en StudyFlow y se pierden al recargar; el informe sí se guarda.</p></div>';}
  function thumbnail(qid,data){return '<figure class="personal-photo-preview"><img src="'+esc(data)+'" alt="Foto de tus pasos del ejercicio '+esc(qid)+'"><figcaption>Ejercicio '+esc(qid.toUpperCase())+'<button type="button" class="button button-secondary" data-personal="remove" data-question="'+esc(qid)+'">Quitar foto</button></figcaption></figure>';}
  function attachment(){
   const box=doc.getElementById('diagnosticPhotoAttachment');if(!box||!state?.question)return;
   const qid=state.question.id;
   box.innerHTML='<div class="personal-photo-box"><label for="personalQuestionPhoto">Tomar o subir una foto de tus pasos</label><input id="personalQuestionPhoto" type="file" accept="image/jpeg,image/png,image/webp" data-personal-photo="'+esc(qid)+'" '+(photoBusy?'disabled':'')+'><p class="diagnostic-note">Fotografía el ejercicio y tu procedimiento con buena luz. Se analizará al terminar el diagnóstico.</p>'+(photos.has(qid)?thumbnail(qid,photos.get(qid)):'')+(photoBusy?'<p role="status">Preparando tu foto…</p>':'')+(photoError?'<p class="diagnostic-status is-error" role="alert">'+esc(photoError)+'</p>':'')+'</div>';
  }
  function render(){
   if(destroyed)return;setup();attachment();root.hidden=state?.status!=='completed';if(root.hidden)return;
   if(result?.status==='completed'){root.innerHTML=renderReport(result);return;}
   if(!Number(state.answered)){root.innerHTML='<h3>Tu diagnóstico necesita un ejercicio</h3><p>Responde al menos un ejercicio y muestra tus pasos escritos o en una foto para recibir recomendaciones personales.</p><button type="button" class="button" data-personal="new">Comenzar una sesión</button>';return;}
   if(reading||reportBusy){root.innerHTML='<p class="eyebrow">GEMINI · DIAGNÓSTICO PERSONAL</p><h3>Analizando cómo resolviste…</h3><p role="status">'+(reading?'Recuperando el informe de tu sesión…':'La IA está revisando tus pasos y las fotos adjuntas para identificar qué mejorar y preparar tu plan de práctica.')+'</p><p class="diagnostic-note">Tus respuestas ya están guardadas. El informe aparecerá aquí.</p>';return;}
   const options=questions.map(q=>'<option value="'+esc(q.id)+'">'+esc(q.id.toUpperCase()+': '+q.prompt.slice(0,110))+'</option>').join('');
   root.innerHTML='<p class="eyebrow">TU DIAGNÓSTICO CON IA</p><h3>Descubre qué mejorar y cómo practicarlo</h3><p>La IA usará tus respuestas, los pasos que escribiste y las fotos que adjuntes. Obtendrás errores concretos, acciones para corregirlos y un plan de práctica.</p>'+(questions.length?'<div class="personal-photo-box"><label for="personalPhotoQuestion">¿A qué ejercicio corresponde la foto?</label><select id="personalPhotoQuestion">'+options+'</select><label for="personalReportPhoto">Tomar o subir foto del procedimiento</label><input id="personalReportPhoto" type="file" accept="image/jpeg,image/png,image/webp" data-personal-photo="report" '+(photoBusy?'disabled':'')+'></div>':'')+'<div class="personal-photo-gallery">'+[...photos].map(([qid,data])=>thumbnail(qid,data)).join('')+'</div><label for="personalReflection">Añade algo sobre cómo lo resolviste <span class="muted">(opcional si ya escribiste pasos o adjuntaste fotos)</span></label><textarea id="personalReflection" rows="3" maxlength="2000" placeholder="Por ejemplo: no sé cómo identificar la función de dentro…">'+esc(reflection)+'</textarea><label class="diagnostic-check"><input id="personalReportConsent" type="checkbox" '+(adult?'checked':'')+'><span>Tengo 18 años o más y autorizo el análisis con Gemini.</span></label><p class="diagnostic-note">Google puede revisar el contenido de su cuota gratuita. Envía solo el ejercicio y tus pasos, sin datos personales. Las fotos no se guardan; el informe y la lectura de tus pasos sí quedan en tu cuenta.</p><button class="button" type="button" data-personal="generate" '+(photoBusy?'disabled':'')+'>'+(error?'Reintentar mi diagnóstico con IA':'Generar mi diagnóstico personal con IA')+'</button>'+(photoBusy?'<p role="status">Preparando tu foto…</p>':'')+(photoError?'<p class="diagnostic-status is-error" role="alert">'+esc(photoError)+'</p>':'')+(error?'<p class="diagnostic-status is-error" role="alert">'+esc(error)+'</p>':'');
  }
  async function generate(){
   if(reportBusy||photoBusy||!state||state.status!=='completed')return;
   adult=adult||!!doc.getElementById('personalReportConsent')?.checked;
   reflection=doc.getElementById('personalReflection')?.value??reflection;
   if(!adult){error='Confirma que tienes 18 años o más y autorizas el análisis para generar tu diagnóstico.';render();return;}
   if(!service.diagnose){error='No se pudo cargar la conexión del diagnóstico. Recarga la página.';render();return;}
   const requestEpoch=epoch,sid=id,allowed=new Set(questions.map(q=>q.id));
   const payload=[...photos].filter(([qid])=>allowed.has(qid)).map(([question_id,data_url])=>({question_id,data_url}));
   reportBusy=true;error='';render();
   try{const data=await service.diagnose(sid,{adultConfirmed:true,reflection,photos:payload});if(destroyed||epoch!==requestEpoch)return;result=data;photos.clear();}
   catch(e){if(!destroyed&&epoch===requestEpoch)error=e.message||'No se pudo generar el informe. Puedes reintentarlo sin perder tus respuestas.';}
   finally{if(!destroyed&&epoch===requestEpoch){reportBusy=false;render();}}
  }
  async function load(){
   if(loaded===id)return;loaded=id;reading=true;const requestEpoch=epoch;render();
   try{const data=await service.readReport(id);if(destroyed||epoch!==requestEpoch)return;questions=data?.questions||[];reflection=data?.reflection||'';result=data?.status==='completed'?data:null;}
   catch(e){if(!destroyed&&epoch===requestEpoch)error=e.message||'No se pudo recuperar tu informe. Vuelve a intentarlo.';}
   finally{if(!destroyed&&epoch===requestEpoch){reading=false;render();if(consent&&!result&&Number(state.answered)>0&&!error)void generate();}}
  }
  function update(next){
   if(destroyed)return;
   const sid=next?.id||null;
   if(sid!==id){epoch++;id=sid;photos.clear();result=null;questions=[];reflection='';error='';photoError='';reading=false;reportBusy=false;photoBusy=false;loaded=null;consent=pendingMode===null?consentFor(sid):pendingMode;adult=consent;if(sid&&pendingMode!==null){try{storage?.setItem(storageKey(sid),JSON.stringify({enabled:consent}));}catch{}pendingMode=null;}}
   state=next;render();if(state?.status==='completed'&&service.readReport)void load();
  }
  async function change(event){
   const input=event.target;if(!input?.matches?.('[data-personal-photo]'))return;
   const file=input.files?.[0];if(!file)return;
   const qid=input.dataset.personalPhoto==='report'?doc.getElementById('personalPhotoQuestion')?.value:input.dataset.personalPhoto;
   if(!qid||!id)return;
   const requestEpoch=epoch;
   if(!photoReader){photoError='No se pudo cargar el lector de fotos. Recarga la página.';render();return;}
   if(!photos.has(qid)&&photos.size>=10){photoError='Puedes adjuntar hasta 10 fotos, una por ejercicio.';render();return;}
   photoBusy=true;photoError='';render();
   try{const data=await photoReader(file,win);if(destroyed||epoch!==requestEpoch)return;photos.set(qid,data);}
   catch(e){if(!destroyed&&epoch===requestEpoch)photoError=e.message||'No se pudo preparar la foto.';}
   finally{if(!destroyed&&epoch===requestEpoch){photoBusy=false;render();}}
  }
  function input(event){if(event.target?.id==='personalReflection')reflection=event.target.value;}
  function click(event){
   const button=event.target.closest?.('[data-personal]');if(!button||!section.contains(button))return;
   if(button.dataset.personal==='generate')void generate();
   if(button.dataset.personal==='remove'){photos.delete(button.dataset.question);photoError='';render();}
   if(button.dataset.personal==='new')view.querySelector('[data-diag="new"]')?.click();
  }
  section.addEventListener('change',change);section.addEventListener('input',input);section.addEventListener('click',click);
  return {update,enabled:()=>consent,hasPhoto:qid=>photos.has(qid),acceptSetup(container){if(!container.querySelector('#personalSetupConsent')?.checked)return false;pendingMode=true;return true;},practice(){pendingMode=false;},canSubmit(qid,explanation){return !photoBusy&&(!consent||photos.has(qid)||String(explanation).trim().length>=10);},destroy(){destroyed=true;epoch++;photos.clear();section.removeEventListener('change',change);section.removeEventListener('input',input);section.removeEventListener('click',click);root.innerHTML='';root.hidden=true;}};
 }
 return {mount,renderReport};
});
