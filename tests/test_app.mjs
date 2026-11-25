import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const StudyFlow = require("../app.js");
const root = path.resolve(new URL("..", import.meta.url).pathname);

function load(file) { return fs.readFileSync(path.join(root, file), "utf8"); }

test("calcula el promedio correctamente", () => {
  assert.equal(StudyFlow.calculateAverage([]), null);
  assert.equal(StudyFlow.calculateAverage([80, 90, 100]), 90);
  assert.equal(StudyFlow.calculateAverage([85, 86]), 85.5);
});

test("calcula promedio por materia y general", () => {
  const grades = [
    { subjectId: 1, value: 90 },
    { subjectId: 1, value: 80 },
    { subjectId: 2, value: 70 }
  ];
  assert.equal(StudyFlow.calculateSubjectAverage(1, grades), 85);
  assert.equal(StudyFlow.calculateSubjectAverage(2, grades), 70);
  assert.equal(StudyFlow.calculateOverallAverage(grades), 80);
});

test("detecta correctamente el estado frente a la meta", () => {
  assert.equal(StudyFlow.evaluateGoal(null, 70), "empty");
  assert.equal(StudyFlow.evaluateGoal(69.9, 70), "below");
  assert.equal(StudyFlow.evaluateGoal(70, 70), "met");
  assert.equal(StudyFlow.evaluateGoal(85, 70), "met");
});

test("valida meta y notas dentro de 0 a 100", () => {
  assert.equal(StudyFlow.isValidGoal(0), true);
  assert.equal(StudyFlow.isValidGoal(100), true);
  assert.equal(StudyFlow.isValidGoal(-1), false);
  assert.equal(StudyFlow.isValidGoal(101), false);
  assert.equal(StudyFlow.isValidGrade(0), true);
  assert.equal(StudyFlow.isValidGrade(100), true);
  assert.equal(StudyFlow.isValidGrade("abc"), false);
  assert.equal(StudyFlow.isValidDate("2026-10-06"), true);
  assert.equal(StudyFlow.isValidDate("2026-02-30"), false);
});

test("normaliza nombres correctamente", () => {
  assert.equal(StudyFlow.normalizeName("   cálculo   diferencial  "), "cálculo diferencial");
});

test("la interfaz solo depende de HTML, CSS y JavaScript", () => {
  const html = load("index.html");
  const css = load("styles.css");
  const js = load("app.js");
  assert.match(html, /<link rel="stylesheet" href="styles\.css">/);
  assert.match(html, /<script src="app\.js\?v=IA2\.4" defer><\/script>/);
  for (const id of ["goalForm", "subjectForm", "gradeForm", "overallAverage", "goalStatus", "averagesTable"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.ok(css.includes("@media"));
  assert.ok(js.includes("calculateOverallAverage"));
  assert.ok(!js.includes("sqlite"));
  assert.ok(!js.includes("fetch("));
  assert.ok(!js.includes("localStorage"));
});

class Element {
  constructor(id, tag = "div") {
    this.id = id;
    this.tagName = tag.toUpperCase();
    this.listeners = {};
    this.textContent = "";
    this.innerHTML = "";
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this.className = "";
    this.dataset = {};
    this.attrs = {};
  }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  dispatchEvent(event) {
    for (const fn of this.listeners[event.type] ?? []) fn({ preventDefault() {}, target: this });
    return true;
  }
  setAttribute(key, value) { this.attrs[key] = String(value); }
  focus() {}
  closest(selector) {
    if (selector === "[data-delete-subject]" && this.dataset.deleteSubject) return this;
    if (selector === "[data-delete-grade]" && this.dataset.deleteGrade) return this;
    return null;
  }
}

class Document {
  constructor(ids) {
    this.documentElement = new Element("documentElement", "html");
    this.elements = new Map(ids.map(([id, tag]) => [id, new Element(id, tag)]));
  }
  getElementById(id) { return this.elements.get(id) ?? null; }
}

test("simula el flujo de la interfaz", async () => {
  const ids = [
    ["goalForm", "form"], ["goal", "input"], ["goalError", "p"],
    ["subjectForm", "form"], ["subjectName", "input"], ["subjectError", "p"],
    ["gradeForm", "form"], ["gradeSubject", "select"], ["gradeValue", "input"],
    ["gradeLabel", "input"], ["gradeDate", "input"], ["academicYear", "input"], ["gradeError", "p"], ["addGrade", "button"],
    ["clearSession", "button"], ["themeToggle", "button"], ["overallAverage", "p"], ["gradeCount", "p"],
    ["goalDisplay", "p"], ["goalStatus", "div"], ["statusTitle", "p"],
    ["statusText", "p"], ["subjectCount", "span"], ["noteCount", "span"],
    ["subjectsList", "div"], ["gradesList", "div"], ["averagesTable", "div"], ["annualAveragesTable", "div"], ["cloudSyncStatus", "p"], ["calendarMonth", "input"], ["calendar", "div"], ["calendarDetails", "div"], ["calendarPrevious", "button"], ["calendarNext", "button"], ["calendarTitle", "h3"]
  ];
  const document = new Document(ids);
  const code = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
  const context = vm.createContext({ console, globalThis: {} });
  vm.runInContext(code, context);
  const app = context.globalThis.StudyFlow.init(document);
  const submit = (id) => document.getElementById(id).dispatchEvent({ type: "submit" });

  document.getElementById("subjectName").value = "Matemáticas";
  submit("subjectForm");
  assert.equal(app.state.subjects.length, 1);
  assert.equal(document.getElementById("gradeSubject").disabled, false);
  document.getElementById("gradeSubject").value = "1";

  document.getElementById("gradeValue").value = "60";
  submit("gradeForm");
  assert.equal(app.state.grades.length, 1);
  assert.equal(document.getElementById("overallAverage").textContent, "60/100");
  assert.match(document.getElementById("goalStatus").className, /status-warning/);
  assert.match(document.getElementById("statusTitle").textContent, /por debajo/);

  document.getElementById("gradeValue").value = "90";
  submit("gradeForm");
  assert.equal(document.getElementById("overallAverage").textContent, "75/100");
  assert.match(document.getElementById("goalStatus").className, /status-success/);

  const before = app.state.grades.length;
  document.getElementById("gradeValue").value = "101";
  submit("gradeForm");
  assert.equal(app.state.grades.length, before);
  assert.equal(document.getElementById("gradeError").hidden, false);

  const subjectCount = app.state.subjects.length;
  document.getElementById("subjectName").value = "matemáticas";
  submit("subjectForm");
  assert.equal(app.state.subjects.length, subjectCount);
  assert.equal(document.getElementById("subjectError").hidden, false);

  document.getElementById("goal").value = "80";
  submit("goalForm");
  assert.match(document.getElementById("goalStatus").className, /status-warning/);

  document.getElementById("clearSession").dispatchEvent({ type: "click" });
  assert.equal(app.state.subjects.length, 0);
  assert.equal(app.state.grades.length, 0);
  assert.equal(document.getElementById("overallAverage").textContent, "—");
  assert.equal(document.getElementById("gradeSubject").disabled, true);

  const cloud = {
    loadAcademicData: async userId => ({
      data: {
        subjects: [{ id: "subject-uuid", name: "Cálculo" }],
        grades: [{ id: "grade-uuid", subject_id: "subject-uuid", value: "88.5", label: "Parcial", grade_date: "2026-10-06", academic_year: "2026-2027" }]
      },
      error: null
    })
  };
  const connected = await app.connectCloud(cloud, "user-uuid");
  assert.equal(connected.error, null);
  assert.deepEqual(app.state.subjects.map(s => s.id), ["subject-uuid"]);
  assert.deepEqual(app.state.grades.map(g => [g.subjectId, g.value, g.academicYear]), [["subject-uuid", 88.5, "2026-2027"]]);
  assert.match(document.getElementById("cloudSyncStatus").textContent, /Sincronizado/);
  assert.match(document.getElementById("annualAveragesTable").innerHTML, /88.5\/100/);
  app.disconnectCloud();
  assert.equal(app.state.subjects.length, 0);
  assert.equal(app.state.grades.length, 0);
});

test("formatea correctamente una fecha de nota", () => {
  assert.equal(StudyFlow.formatDate("2026-10-06"), "06/10/2026");
  assert.equal(StudyFlow.formatDate("no-date"), "Sin fecha");
});

test("la interfaz incluye modo oscuro y calendario de notas", () => {
  const html = load("index.html");
  const css = load("styles.css");
  assert.match(html, /id="themeToggle"/);
  assert.match(html, /id="gradeDate"[^>]*type="date"/);
  assert.match(css, /:root\[data-theme="dark"\]/);
});

test("el calendario renderiza notas por fecha", () => {
  const grades = [{ subjectId: 1, value: 80, date: "2026-10-06", label: "Parcial" }, { subjectId: 1, value: 90, date: "2026-10-06", label: "Tarea" }];
  const html = StudyFlow.buildCalendar("2026-10-01", grades, [{ id: 1, name: "Cálculo" }], "2026-10-06");
  assert.match(html, /data-calendar-date="2026-10-06"/);
  assert.match(html, /2 notas/);
  assert.match(StudyFlow.buildDayDetails("2026-10-06", grades, [{ id: 1, name: "Cálculo" }]), /Promedio del día: 85\/100/);
  assert.equal(StudyFlow.shiftMonth("2026-12-01", 1), "2027-01-01");
});

test("la interfaz incluye modo oscuro y calendario visual", () => {
  const html = load("index.html");
  const css = load("styles.css");
  for (const id of ["themeToggle", "gradeDate", "calendarMonth", "calendar", "calendarPrevious", "calendarNext", "calendarDetails"]) assert.match(html, new RegExp("id=\"" + id + "\""));
  assert.match(html, /type="date"/);
  assert.match(html, /type="month"/);
  assert.match(css, /:root\[data-theme="dark"\]/);
  assert.match(css, /\.calendar-table/);
});
test("calcula promedios por año académico y valida el formato", () => {
  const grades = [
    { value: 80, academicYear: "2025-2026" },
    { value: 90, academicYear: "2025-2026" },
    { value: 70, academicYear: "2026-2027" }
  ];
  assert.equal(StudyFlow.calculateAnnualAverage("2025-2026", grades), 85);
  assert.deepEqual(StudyFlow.calculateAnnualAverages(grades), [
    { academicYear: "2026-2027", average: 70 },
    { academicYear: "2025-2026", average: 85 }
  ]);
  assert.equal(StudyFlow.isValidAcademicYear("2026-2027"), true);
  assert.equal(StudyFlow.isValidAcademicYear("2026"), false);
  assert.equal(StudyFlow.getDefaultAcademicYear("2026-10-26"), "2026-2027");
  assert.equal(StudyFlow.getDefaultAcademicYear("2026-04-10"), "2025-2026");
});
