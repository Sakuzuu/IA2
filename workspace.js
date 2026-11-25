(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.StudyFlowWorkspace = api; Object.assign(api, api.mount({ document: root.document, window: root })); }
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  const routes = {
    summary: ["home", "Tu estudio, en orden.", "Un vistazo a tu progreso y un siguiente paso claro."],
    averagesSection: ["home", "Tu estudio, en orden.", "Un vistazo a tu progreso y un siguiente paso claro."],
    diagnosticSection: ["diagnostic", "Entiende cómo aprendes.", "Practica, muestra tus pasos y descubre cómo mejorar."],
    workspace: ["academic", "Cada avance cuenta.", "Tus materias y notas, reunidas en un solo lugar."],
    calendarSection: ["calendar", "Dale espacio a tu progreso.", "Consulta tus notas por fecha y revisa cada día."],
    friendsSection: ["community", "También se aprende juntos.", "Conecta con tus amigos o toma una pausa con ajedrez."],
    chessSection: ["community", "También se aprende juntos.", "Conecta con tus amigos o toma una pausa con ajedrez."]
  };
  function mount({ document: doc, window: win }) {
    const shell = doc?.querySelector("main.shell");
    if (!shell || shell.dataset.workspaceMounted) return;
    shell.dataset.workspaceMounted = "true";
    let lastTrigger = null, pendingGrade = false, noticeTimer;
    const notice = doc.getElementById("workspaceNotice");
    const escape = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
    function announce(message) {
      if (!notice) return;
      win.clearTimeout(noticeTimer);
      notice.textContent = message; notice.hidden = false;
      noticeTimer = win.setTimeout(() => { notice.hidden = true; }, 4500);
    }
    function closeDialogs() {
      shell.querySelectorAll("dialog[open]").forEach(dialog => {
        if (typeof dialog.close === "function") dialog.close(); else dialog.removeAttribute("open");
      });
      shell.querySelectorAll(".account-menu[open]").forEach(menu => { menu.open = false; });
      pendingGrade = false;
    }
    function refresh({ focus = false } = {}) {
      const id = win.location.hash.slice(1), route = routes[id] || routes.summary;
      shell.querySelectorAll("[data-workspace-view]").forEach(view => { view.hidden = view.dataset.workspaceView !== route[0]; });
      shell.querySelectorAll("[data-community-view]").forEach(view => { view.hidden = view.dataset.communityView !== (id === "chessSection" ? "chess" : "friends"); });
      shell.querySelectorAll(".section-nav a").forEach(link => {
        const active = routes[link.hash?.slice(1)]?.[0] === route[0];
        if (active) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
      });
      shell.querySelectorAll(".community-tabs a").forEach(link => {
        const active = link.hash === (id === "chessSection" ? "#chessSection" : "#friendsSection");
        if (active) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
      });
      const heading = doc.getElementById("workspaceTitle");
      if (heading) heading.textContent = route[1];
      const subtitle = doc.getElementById("workspaceSubtitle");
      if (subtitle) subtitle.textContent = route[2];
      if (focus && !shell.hidden) { heading?.focus({ preventScroll: true }); win.scrollTo?.({ top: 0, behavior: "instant" }); }
      shell.querySelectorAll(".account-menu").forEach(menu => { menu.open = false; });
    }
    function navigate(id, { focus = true } = {}) {
      if (!routes[id]) return;
      if (win.location.hash !== "#" + id) win.history.pushState(null, "", "#" + id);
      refresh({ focus });
    }
    function openDialog(id, trigger) {
      if (shell.hidden) return;
      if (id === "gradeDialog" && !win.StudyFlowApp?.state.subjects.length) {
        pendingGrade = true; id = "subjectDialog";
        announce("Primero crea una materia. Después podrás registrar su nota.");
      }
      const dialog = doc.getElementById(id);
      if (!dialog) return;
      shell.querySelectorAll("dialog[open]").forEach(other => {
        if (other !== dialog) { if (typeof other.close === "function") other.close(); else other.removeAttribute("open"); }
      });
      lastTrigger = trigger || doc.activeElement;
      if (!dialog.open) { if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", ""); }
      dialog.querySelector("input:not([disabled]), select:not([disabled])")?.focus();
    }
    function renderDashboard() {
      const state = win.StudyFlowApp?.state, target = doc.getElementById("homeRecentGrades");
      if (!state || !target) return;
      const count = doc.getElementById("overviewSubjectCount");
      if (count) count.textContent = state.subjects.length + (state.subjects.length === 1 ? " materia" : " materias");
      const recent = state.grades.slice().sort((a,b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id))).slice(0,3);
      target.innerHTML = recent.length ? recent.map(grade => {
        const subject = state.subjects.find(item => String(item.id) === String(grade.subjectId));
        const date = new Intl.DateTimeFormat("es-EC", {day:"numeric",month:"short",timeZone:"UTC"}).format(new Date(grade.date + "T12:00:00Z"));
        return '<div class="recent-grade"><span class="recent-grade-mark" aria-hidden="true">' + escape((subject?.name || "M").slice(0,1)) + '</span><div><strong>' + escape(subject?.name || "Materia") + '</strong><span>' + escape(grade.label || "Evaluación") + ' · ' + escape(date) + '</span></div><b>' + escape(grade.value) + '<small>/100</small></b></div>';
      }).join("") : '<div class="quiet-empty"><span class="empty-orbit" aria-hidden="true">+</span><strong>Tu progreso empieza aquí</strong><p>Registra tu primera nota y empieza a ver cómo avanzas.</p><button class="text-action" type="button" data-open-dialog="gradeDialog">Registrar una nota</button></div>';
    }
    function click(event) {
      if (!event.target.closest?.(".account-menu")) shell.querySelectorAll(".account-menu").forEach(menu => { menu.open = false; });
      shell.querySelectorAll(".row-menu[open]").forEach(menu => { if (!menu.contains(event.target)) menu.open = false; });
      const opener = event.target.closest?.("[data-open-dialog]");
      if (opener) { openDialog(opener.dataset.openDialog, opener); return; }
      const closer = event.target.closest?.("[data-close-dialog]");
      if (closer) { const dialog = closer.closest("dialog"); if (dialog?.close) dialog.close(); else dialog?.removeAttribute("open"); pendingGrade = false; lastTrigger?.focus(); return; }
      const link = event.target.closest?.('a[href^="#"]');
      if (!link || !shell.contains(link) || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || (event.button && event.button !== 0)) return;
      if (link.classList.contains("skip-link")) { event.preventDefault(); doc.getElementById("workspaceTitle")?.focus(); return; }
      const id = link.hash.slice(1);
      if (routes[id]) { event.preventDefault(); navigate(id); }
    }
    function saved(event) {
      const kind = event.detail?.kind, dialog = doc.getElementById(kind + "Dialog");
      const nextGrade = kind === "subject" && pendingGrade;
      if (dialog?.open) { if (dialog.close) dialog.close(); else dialog.removeAttribute("open"); }
      pendingGrade = false;
      announce(kind === "subject" ? "Materia guardada." : kind === "grade" ? "Nota guardada. Tu resumen ya está actualizado." : "Meta actualizada.");
      if (nextGrade) openDialog("gradeDialog", lastTrigger); else lastTrigger?.focus();
    }
    doc.addEventListener("click", click);
    doc.addEventListener("keydown", event => {
      if (event.key === "Escape") { shell.querySelectorAll(".account-menu,.row-menu").forEach(menu => { menu.open = false; }); pendingGrade = false; }
    });
    shell.querySelectorAll("dialog").forEach(dialog => dialog.addEventListener("close", () => { if (!shell.hidden) lastTrigger?.focus(); }));
    doc.addEventListener("studyflow:updated", renderDashboard);
    doc.addEventListener("studyflow:saved", saved);
    win.addEventListener("hashchange", () => refresh({ focus: true }));
    win.addEventListener("popstate", () => refresh({ focus: true }));
    const date = doc.getElementById("workspaceDate");
    if (date) date.textContent = new Intl.DateTimeFormat("es-EC", { day:"numeric", month:"long" }).format(new Date());
    refresh(); renderDashboard();
    return { navigate, refresh, closeDialogs };
  }
  return { mount };
});
