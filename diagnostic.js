(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.StudyFlowDiagnostic = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const TOPICS = Object.freeze({ basics: "Reglas básicas", product: "Regla del producto", chain: "Regla de la cadena" });
  const LEVELS = ["", "Básica", "Intermedia", "Avanzada"];
  const escapeHtml = value => String(value == null ? "" : value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function summarize(row) {
    const attempted = Number(row.attempted || 0), wins = Number(row.independent_correct || 0);
    if (attempted < 3) return { label: "Evidencia insuficiente", recommendation: "Resuelve más preguntas de este tema para obtener un diagnóstico." };
    if (Number(row.errors) >= 2) return { label: "Necesita refuerzo", recommendation: "Repasa los procedimientos de esta sesión y practica sin pistas." };
    if (Number(row.helped_correct) > 0) return { label: "En desarrollo", recommendation: "Vuelve a resolver ejercicios de este tema sin apoyo." };
    if (wins >= 3 && Number(row.highest_level) >= 2) return { label: "Buen desempeño observado", recommendation: "Comprueba tu comprensión con ejercicios nuevos de mayor dificultad." };
    return { label: "En desarrollo", recommendation: "Practica en el siguiente nivel y vuelve a evaluarte." };
  }
  function createService(client, options) {
    const fetcher = options?.fetch || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    return {
      async readReport(sessionId) {
        const result=await client.rpc('diagnostic_ai_report',{p_action:'read',p_session_id:sessionId});
        if(result.error)throw result.error;return result.data;
      },
      async diagnose(sessionId,{adultConfirmed=false,reflection='',photos=[]}={}) {
        if(!adultConfirmed)throw new Error('Confirma que tienes 18 años o más para generar el diagnóstico con IA.');
        const auth=await client.auth.getSession(),token=auth.data?.session?.access_token;
        if(!token)throw new Error('Inicia sesión para generar tu diagnóstico.');
        if(!fetcher)throw new Error('Tu navegador no permite conectar con la IA. Prueba con un navegador actualizado.');
        const response=await fetcher('/api/diagnostic/report',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({session_id:sessionId,adult_confirmed:true,reflection,photos}),signal:AbortSignal.timeout(55000)});
        let result;try{result=await response.json();}catch{throw new Error('No se pudo leer el diagnóstico. Tus respuestas se conservan; vuelve a intentarlo.');}
        if(!response.ok)throw new Error(result.error?.message||'No se pudo generar el diagnóstico personal.');
        if(result.status!=='completed'||!result.analysis)throw new Error('El diagnóstico no terminó correctamente. Vuelve a intentarlo.');
        return result;
      },
      async act(action, sessionId, payload) {
        const result = await client.rpc("diagnostic_action", { p_action: action, p_session_id: sessionId || null, p_payload: payload || {} });
        if (result.error) throw result.error;
        return result.data;
      },
      async readReviews(sessionId) {
        const result=await client.rpc("diagnostic_ai_review",{p_action:"list",p_session_id:sessionId,p_question_id:""});
        if(result.error)throw result.error;return result.data;
      },
      async readReview(sessionId, questionId) {
        const result = await client.rpc("diagnostic_ai_review", {p_action:"read",p_session_id:sessionId,p_question_id:questionId});
        if(result.error) throw result.error;
        return result.data;
      },
      async analyze(sessionId, questionId, { adultConfirmed = false } = {}) {
        if (!adultConfirmed) throw new Error("Confirma que tienes 18 años o más para usar el análisis con Gemini.");
        const auth = await client.auth.getSession();
        const token = auth.data?.session?.access_token;
        if(!token) throw new Error("Inicia sesión para analizar tu procedimiento.");
        if(!fetcher) throw new Error("Tu navegador no permite conectar con la IA.");
        const response = await fetcher("/api/diagnostic/evaluate", {method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({session_id:sessionId,question_id:questionId,adult_confirmed:true}),signal:AbortSignal.timeout(50000)});
        let result;try{result=await response.json();}catch{throw new Error("La IA no respondió en un formato válido. Vuelve a intentarlo.");}
        if(!response.ok)throw new Error(result.error?.message||"No se pudo analizar el procedimiento.");
        if(result.status!=="completed"||!result.analysis)throw new Error("La IA no terminó el análisis. Vuelve a intentarlo.");
        return result;
      }
    };
  }
  function errorMessage(error) {
    const text = String(error && error.message || "");
    if (/schema cache|does not exist|could not find|PGRST202/i.test(text)) return "El diagnóstico todavía no está habilitado en el servidor. Tus materias y notas siguen disponibles.";
    if (/sesión|cuenta|Selecciona|explicación|Duración/.test(text)) return text;
    return "No se pudo conectar con el diagnóstico. Revisa tu conexión y vuelve a intentarlo; tus respuestas enviadas se conservan.";
  }
  function renderReport(session) {
    const rows = (session.report || []).map(row => {
      const summary = summarize(row);
      return '<article class="diagnostic-result"><h4>' + escapeHtml(TOPICS[row.topic] || row.topic) + '</h4><span class="pill">' + escapeHtml(summary.label) + '</span><p>' +
        Number(row.independent_correct) + ' aciertos sin ayuda · ' + Number(row.helped_correct) + ' con pistas · ' + Number(row.errors) + ' errores o sin responder.</p><p class="muted">' + escapeHtml(summary.recommendation) + '</p></article>';
    }).join("");
    return '<h3 tabindex="-1" data-diagnostic-focus>Tu diagnóstico de esta sesión</h3><p class="muted">' + escapeHtml(session.reason) +
      ' Evaluamos ' + Number(session.answered) + ' de hasta 10 preguntas.</p><p>Este resultado orienta tu práctica. No es una nota oficial ni una medida definitiva de dominio.</p><div class="diagnostic-results">' +
      rows + '</div><button class="button" type="button" data-diag="new">Preparar otra sesión</button>';
  }
  function mount(options) {
    const doc = options.document, client = options.client, userId = options.userId;
    const section = doc.getElementById("diagnosticSection");
    if (!section || !userId) return { destroy() {} };
    const view = doc.getElementById("diagnosticView"), status = doc.getElementById("diagnosticStatus");
    const retry = doc.getElementById("diagnosticRetry");
    const service = options.service || createService(client);
    const storage = options.storage || (typeof window !== "undefined" ? window.sessionStorage : null);
    let state = null, busy = false, destroyed = false, deadlineRequested = false;
    let history = [];
    let aiReviews = [], aiReview = null, aiError = "", aiBusy = false, aiGeneration = 0, adultConfirmed = false;
    const personalFactory=options.personalFactory||doc.defaultView?.StudyFlowPersonalDiagnostic;
    const personal=personalFactory?.mount({document:doc,service,userId,storage,preparePhoto:options.preparePhoto});
    section.hidden = false;
    function key() { return state && state.question ? "studyflow:diagnostic:draft:" + userId + ":" + state.id + ":" + state.question.id : null; }
    function readDraft() { try { return JSON.parse(storage && key() && storage.getItem(key()) || "{}"); } catch (_) { return {}; } }
    function saveDraft() {
      const form = view.querySelector("#diagnosticAnswerForm");
      if (!form || !key()) return;
      try { storage && storage.setItem(key(), JSON.stringify({ option: form.querySelector('input[name="answer"]:checked')?.value || "", explanation: form.querySelector("textarea")?.value || "" })); } catch (_) {}
    }
    function clearDraft() { try { if (key()) storage && storage.removeItem(key()); } catch (_) {} }
    function message(text, error) { if (retry) retry.hidden = !error; status.textContent = text; status.hidden = !text; status.className = "diagnostic-status" + (error ? " is-error" : ""); }
    function controls(disabled) { view.querySelectorAll("button,input,select,textarea").forEach(el => { el.disabled = disabled; }); view.setAttribute("aria-busy", String(disabled)); }
    function focus() { const heading = view.querySelector("[data-diagnostic-focus]"); if (heading && typeof heading.focus === "function") heading.focus({ preventScroll: true }); }
    function historyHtml() {
      if (!history.length) return "";
      return '<details class="diagnostic-history"><summary>Mis sesiones recientes</summary>' + history.map(item => '<button type="button" class="button button-secondary" data-diag="history" data-session="' +
        escapeHtml(item.id) + '">' + escapeHtml(new Date(item.created_at).toLocaleString("es-EC")) + ' · ' + (item.status === "active" ? "En curso" : "Finalizada") + '</button>').join("") + '</details>';
    }
    function aiHtml(feedback) {
      if(!feedback) return "";
      if(personal)return '<aside class="diagnostic-ai"><strong>Tu diagnóstico personal se prepara al finalizar.</strong><p>La IA analizará las respuestas, tus pasos y las fotos adjuntas para decirte qué mejorar y cómo practicarlo.</p></aside>';
      const labels={correct:"Razonamiento consistente",partial:"Razonamiento parcial",incorrect:"Hay un error en el procedimiento",unclear:"Necesitamos más detalle"};
      const review=aiReview?.status==="completed"?aiReview.analysis:null;
      const canAnalyze=String(feedback.explanation||"").trim().length>=10;
      return '<aside class="diagnostic-ai" aria-labelledby="diagnosticAiTitle"><p class="eyebrow">ANÁLISIS CON IA</p><h4 id="diagnosticAiTitle">Entiende tu procedimiento</h4>' +
        (review ? '<span class="pill">'+escapeHtml(labels[review.reasoning_status]||"Análisis del procedimiento")+'</span><p>'+escapeHtml(review.summary)+'</p>'+ (review.first_error?'<p><strong>Primer error identificado:</strong> '+escapeHtml(review.first_error)+'</p>':"") + '<p><strong>Siguiente paso:</strong> '+escapeHtml(review.next_step)+'</p><p><strong>Para practicar:</strong> '+escapeHtml(review.practice)+'</p><small class="muted">Modelo: '+escapeHtml(aiReview.model)+' · Análisis guardado. La IA puede equivocarse; revisa sus observaciones.</small>' :
        (canAnalyze?'<p>Recibe una explicación personalizada de los pasos que escribiste.</p><label class="diagnostic-check"><input id="diagnosticAiAdult" type="checkbox" ' + (adultConfirmed?'checked':'') + '><span>Confirmo que tengo 18 años o más.</span></label><button class="button" type="button" data-diag="analyze" '+(aiBusy?"disabled":"")+'>'+(aiBusy?"Analizando tu procedimiento…":"Analizar mi procedimiento con IA")+'</button><p class="diagnostic-note">Al analizar, envías el ejercicio y tu procedimiento a Google Gemini. En su cuota gratuita, Google puede revisar estos textos y usarlos para mejorar sus productos. No incluyas datos personales o sensibles. No enviamos tu nombre, correo ni notas de otras materias. Hasta 10 análisis por cuenta cada 24 horas, sujetos a la cuota gratuita disponible.</p>':'<p class="muted">Para recibir análisis con IA, escribe al menos 10 caracteres de tu procedimiento antes de enviar la respuesta. Podrás hacerlo en el siguiente ejercicio.</p>')) +
        (aiError?'<p class="diagnostic-status is-error" role="alert">'+escapeHtml(aiError)+'</p>':"")+'</aside>';
    }
    async function analyze() {
      if(aiBusy||!state?.feedback||!service.analyze)return;
      adultConfirmed=!!view.querySelector("#diagnosticAiAdult")?.checked;
      if(!adultConfirmed){aiError="Confirma que tienes 18 años o más para usar el análisis con Gemini.";render();return;}
      const sessionId=state.id,questionId=state.question.id,generation=aiGeneration;
      aiBusy=true;aiError="";render();
      try {
        const result=await service.analyze(sessionId,questionId,{adultConfirmed});
        if(destroyed||generation!==aiGeneration||state?.question?.id!==questionId)return;
        aiReview=result;
      }catch(error){if(!destroyed&&generation===aiGeneration)aiError=error.message||"No se pudo completar el análisis. Vuelve a intentarlo.";}
      finally{if(!destroyed&&generation===aiGeneration){aiBusy=false;render();}}
    }
    function render() {renderBody();personal?.update(state);}
    function renderBody() {
      if (destroyed) return;
      if (!state) {
        view.innerHTML = '<div class="diagnostic-intro"><div><h3 tabindex="-1" data-diagnostic-focus>Configura tu diagnóstico</h3><p>Responde hasta 10 preguntas de cálculo. La dificultad cambia con tus respuestas y puedes pedir pistas.</p><p class="muted">Tus respuestas se guardan después de cada envío. Si recargas, podrás retomar la sesión dentro del tiempo elegido.</p></div><div class="diagnostic-overview"><strong>27 preguntas verificadas</strong><span>3 temas · 3 niveles</span><span>Resultados por concepto</span></div></div>' +
          '<form id="diagnosticSetupForm" class="diagnostic-setup"><label for="diagnosticSubject">Materia</label><select id="diagnosticSubject" disabled><option>Cálculo · Derivadas</option></select><fieldset><legend>¿Qué quieres practicar?</legend>' +
          Object.entries(TOPICS).map(([id,label]) => '<label class="diagnostic-check"><input type="checkbox" name="topic" value="' + id + '" checked><span>' + label + '</span></label>').join("") +
          '</fieldset><label for="diagnosticDuration">Tiempo disponible</label><select id="diagnosticDuration" name="minutes"><option value="10">10 minutos</option><option value="15" selected>15 minutos</option><option value="20">20 minutos</option></select><div id="diagnosticAiSetup"></div><button class="button" type="submit">Comenzar mi diagnóstico con IA</button><button class="button button-secondary" type="button" data-diag="practice">Solo practicar, sin IA</button></form><p class="diagnostic-note">Al finalizar, la IA analizará tus pasos escritos o fotografiados y preparará tu plan de mejora.</p>' + historyHtml();
        return;
      }
      if (state.status === "completed") {
        const saved=aiReviews.length?'<section class="diagnostic-ai"><h3>Análisis de IA guardados</h3>'+aiReviews.map(item=>'<details><summary>'+escapeHtml(item.question)+'</summary><p>'+escapeHtml(item.analysis.summary)+'</p>'+(item.analysis.first_error?'<p><strong>Primer error:</strong> '+escapeHtml(item.analysis.first_error)+'</p>':"")+'<p><strong>Siguiente paso:</strong> '+escapeHtml(item.analysis.next_step)+'</p><p><strong>Práctica:</strong> '+escapeHtml(item.analysis.practice)+'</p></details>').join("")+'</section>':"";
        view.innerHTML = '<details class="diagnostic-history"><summary>Ver resultados de las respuestas y análisis por ejercicio</summary>'+renderReport(state)+saved+'</details>'+historyHtml(); return;
      }
      const q = state.question, feedback = state.feedback, draft = readDraft();
      if (!q) { view.innerHTML = '<p>No hay una pregunta disponible.</p><button class="button" type="button" data-diag="retry">Volver a cargar</button>'; return; }
      const selected = feedback ? feedback.selected_option : draft.option;
      view.innerHTML = '<div class="diagnostic-meta"><span class="pill">' + escapeHtml(TOPICS[q.topic]) + ' · ' + LEVELS[q.difficulty] +
        '</span><span>Pregunta ' + Math.min(10,Number(state.answered) + (feedback ? 0 : 1)) + ' de hasta 10</span><span id="diagnosticTime" role="timer"></span></div><progress max="10" value="' + Number(state.answered) + '" aria-label="Preguntas respondidas"></progress>' +
        '<p class="diagnostic-reason">' + escapeHtml(state.reason) + '</p><h3 class="diagnostic-math" tabindex="-1" data-diagnostic-focus>' + escapeHtml(q.prompt) + '</h3>' +
        '<form id="diagnosticAnswerForm"><fieldset ' + (feedback ? "disabled" : "") + '><legend>Selecciona la derivada</legend><div class="diagnostic-options">' + q.options.map(option =>
          '<label class="diagnostic-option' + (feedback && option.id === feedback.correct_option ? " is-correct" : "") + '"><input type="radio" name="answer" value="' + escapeHtml(option.id) + '" ' +
          (selected === option.id ? "checked" : "") + '><span><strong>' + option.id.toUpperCase() + '</strong> ' + escapeHtml(option.text) + '</span></label>').join("") +
        '</div><label for="diagnosticExplanation">¿Cómo llegaste a tu respuesta? <span class="muted">(texto o foto)</span></label><textarea id="diagnosticExplanation" maxlength="2000" rows="3" placeholder="Escribe tu procedimiento…">' +
        escapeHtml(feedback ? feedback.explanation : draft.explanation) + '</textarea><p class="diagnostic-note">Adjunta una foto de tus pasos o escribe al menos 10 caracteres para el diagnóstico con IA. Si no sabes empezar, pulsa «No sé todavía».</p></fieldset>' +
        '<div id="diagnosticPhotoAttachment"></div>'+(!feedback ? '<div class="diagnostic-actions"><button class="button" type="submit">Comprobar respuesta</button><button class="button button-secondary" type="button" data-diag="hint" ' +
          (q.hints.length >= 2 ? "disabled" : "") + '>Pedir pista (' + q.hints.length + '/2)</button><button class="button button-secondary" type="button" data-diag="skip">No sé todavía</button></div>' : "") + '</form>' +
        (q.hints.length ? '<aside class="diagnostic-hints"><strong>Pistas utilizadas</strong><ol>' + q.hints.map(hint => '<li>' + escapeHtml(hint) + '</li>').join("") + '</ol></aside>' : "") +
        (feedback ? '<div class="diagnostic-feedback ' + (feedback.correct ? "is-success" : "is-review") + '"><h4>' + escapeHtml(feedback.message) + '</h4><p>' + escapeHtml(feedback.solution) +
          '</p><p>' + (feedback.hints_used ? "Resolviste con apoyo de pistas." : "Sin pistas utilizadas.") + '</p><button class="button" type="button" data-diag="next">' +
          (Number(state.answered) >= 10 ? "Ver mi diagnóstico" : "Continuar") + '</button></div>' : "") +
        aiHtml(feedback) + '<div class="diagnostic-actions diagnostic-footer"><button class="button button-secondary" type="button" data-diag="finish">Finalizar y recibir mi diagnóstico</button><span class="muted">Se evaluará solo lo que hayas respondido.</span></div>';
      tick();
    }
    async function run(action, payload, sessionId) {
      if (busy || destroyed) return;
      busy = true; controls(true); message("Guardando y preparando tu diagnóstico…");
      try {
        const next = await service.act(action, sessionId === undefined ? state?.id : sessionId, payload);
        if (destroyed) return;
        if (action === "answer") clearDraft();
        state = next; deadlineRequested = false;
        aiGeneration++; aiReviews=[]; aiReview=null; aiError=""; aiBusy=false;
        if(state?.status==="completed" && service.readReviews) {
          try{aiReviews=await service.readReviews(state.id);}catch{/* The exam report remains available if saved AI reviews cannot load. */}
          if(destroyed)return;
        }
        if(state?.feedback && service.readReview) {
          try{aiReview=await service.readReview(state.id,state.question.id);}catch{/* A review can be retried separately without interrupting the exam. */}
          if(destroyed)return;
        }
        if (state?.status === "completed" || action === "load" && !state) {
          try { history = await service.act("history", null, {}); } catch (_) {}
          if (destroyed) return;
        }
        message(""); render(); focus();
      } catch (error) {
        if (destroyed) return;
        message(errorMessage(error), true);
        // Keep the form and draft for a retry. A lost response is safely idempotent server-side.
      } finally {
        busy = false;
        if (!destroyed) {
          controls(false);
          const feedbackFields = view.querySelector("#diagnosticAnswerForm fieldset");
          if (state?.feedback && feedbackFields) feedbackFields.disabled = true;
          const hint = view.querySelector('[data-diag="hint"]');
          if (hint && state?.question?.hints.length >= 2) hint.disabled = true;
          const subject = view.querySelector("#diagnosticSubject"); if (subject) subject.disabled = true;
        }
      }
    }
    function tick() {
      if (destroyed || !state || state.status !== "active") return;
      const remaining = Math.max(0,Math.ceil((new Date(state.deadline).getTime()-Date.now())/1000));
      const timer = doc.getElementById("diagnosticTime");
      if (timer) timer.textContent = Math.floor(remaining/60) + ":" + String(remaining%60).padStart(2,"0") + " restantes";
      if (remaining === 0 && !busy && !deadlineRequested) { deadlineRequested = true; void run("load"); }
    }
    async function submit(event) {
      if (!event.target || !["diagnosticSetupForm","diagnosticAnswerForm"].includes(event.target.id)) return;
      event.preventDefault();
      if (event.target.id === "diagnosticSetupForm") {
        const topics = Array.from(view.querySelectorAll('input[name="topic"]:checked')).map(input => input.value);
        if (!topics.length) return message("Selecciona al menos un tema.",true);
        if(personal&&!personal.acceptSetup(view))return message('Confirma tu edad y el envío a Gemini para recibir el diagnóstico con IA, o elige «Solo practicar, sin IA».',true);
        return run("start", { topics, minutes: Number(doc.getElementById("diagnosticDuration").value) }, null);
      }
      const option = view.querySelector('input[name="answer"]:checked')?.value;
      if (!option) return message("Selecciona una respuesta o pulsa «No sé todavía».",true);
      if(personal&&!personal.canSubmit(state.question.id,doc.getElementById('diagnosticExplanation').value))return message('Sube una foto de tus pasos o escribe al menos 10 caracteres de tu procedimiento para que la IA pueda analizar cómo resolviste.',true);
      saveDraft();
      return run("answer", { question_id: state.question.id, option, explanation: doc.getElementById("diagnosticExplanation").value });
    }
    function click(event) {
      const button = event.target.closest && event.target.closest("[data-diag]");
      if (!button || !view.contains(button) || busy) return;
      const action = button.dataset.diag;
      if(action==='practice'){
        const topics=Array.from(view.querySelectorAll('input[name="topic"]:checked')).map(input=>input.value);
        if(!topics.length)return message('Selecciona al menos un tema.',true);
        personal?.practice();return void run('start',{topics,minutes:Number(doc.getElementById('diagnosticDuration').value)},null);
      }
      if(action === "analyze") return void analyze();
      if (action === "new") { state=null; render(); focus(); return; }
      if (action === "history") return void run("load",{},button.dataset.session);
      if (action === "retry") return void run("load");
      saveDraft();
      if (action === "skip") return void run("answer",{ question_id:state.question.id,option:"skip",explanation:doc.getElementById("diagnosticExplanation").value });
      if (action === "finish") return void run("finish");
      if (action === "hint" || action === "next") return void run(action,{question_id:state.question.id});
    }
    function retryLoad() { void run("load"); }
    if (retry) retry.addEventListener("click",retryLoad);
    const interval = setInterval(tick,1000);
    view.addEventListener("submit",submit); view.addEventListener("click",click);
    view.addEventListener("input",saveDraft); view.addEventListener("change",saveDraft);
    render();
    const ready = run("load",{},null);
    return { ready, destroy() {
      destroyed=true; aiGeneration++; clearInterval(interval); clearDraft();
      personal?.destroy();
      if (retry) retry.removeEventListener("click",retryLoad);
      view.removeEventListener("submit",submit); view.removeEventListener("click",click);
      view.removeEventListener("input",saveDraft); view.removeEventListener("change",saveDraft);
      view.innerHTML=""; section.hidden=true; message("");
    } };
  }
  return { TOPICS, LEVELS, escapeHtml, summarize, renderReport, createService, errorMessage, mount };
});
