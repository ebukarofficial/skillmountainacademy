// Stage 1 (dashboard experience and student revision assistant): the student's real sign-in and every endpoint the
// student dashboard loads; why an administrator (the Owner) never sees the student dashboard; the Revision Assistant's
// modes, lesson focus and access limits (Workers AI mocked); the live WAT clock and brand accents. Local only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startWorker } from "./worker-harness.ts";
import { setup, signIn, type Session, eligible } from "./lms-helpers.ts";
import { read } from "./helpers.ts";

let w: Awaited<ReturnType<typeof startWorker>>;
let admin: Session, ins: Session, stu: Session, fresh: Session;
const ids: Record<string, string> = {};
const prompts: { messages: { role: string; content: string }[] }[] = [];
const sys = () => prompts.at(-1)!.messages[0].content;
// The assistant allows 5 questions a minute per student; tests clear that window between calls.
const resetAi = async () => { await (await w.db()).prepare("DELETE FROM rate_limits WHERE key LIKE 'ai:%'").run(); };

before(async () => {
  w = await startWorker({ ai: true, mock: (req, body) => {
    if (new URL(req.url).host !== "ai.test") return undefined;
    const j = JSON.parse(body);
    prompts.push(j);
    return Response.json({ response: `Practice help: ${String(j.messages.at(-1).content).slice(0, 30)}` });
  } });
  const s = await setup(w);
  admin = s.admin;
  ids.ins = await s.make("instructor", "i1s@example.com", "Ada Instructor");
  ids.stu = await s.make("student", "s1s@example.com", "Tolu Student");
  ids.fresh = await s.make("student", "s1new@example.com", "New Student");
  ids.other = await s.make("student", "s1other@example.com", "Other Student");
  await eligible(admin, ids.ins, "cloud");
  await admin.json("POST", "/api/app/admin/enrolments", { studentId: ids.stu, programme: "cloud", instructorId: ids.ins });
  await admin.json("POST", "/api/app/admin/enrolments", { studentId: ids.other, programme: "webdev" });
  const c = await admin.json<{ course: { id: string } }>("POST", "/api/app/admin/courses", { programme: "cloud", title: "Cloud foundations", position: 1 });
  ids.lesson = (await admin.json<{ lesson: { id: string } }>("POST", `/api/app/admin/courses/${c.course.id}/lessons`, { title: "What is the cloud?", position: 1 })).lesson.id;
  const c2 = await admin.json<{ course: { id: string } }>("POST", "/api/app/admin/courses", { programme: "webdev", title: "HTML", position: 1 });
  ids.foreignLesson = (await admin.json<{ lesson: { id: string } }>("POST", `/api/app/admin/courses/${c2.course.id}/lessons`, { title: "Tags", position: 1 })).lesson.id;
  [ins, stu, fresh] = await Promise.all(["i1s", "s1s", "s1new"].map((n) => signIn(w, `${n}@example.com`)));
});
after(async () => { await w.dispose(); });

// Every request the student dashboard makes (app/app/student.tsx, weekly.tsx, shared.tsx, assistant.tsx, shell.tsx).
const STUDENT_LOADS = (id: string) => ["/api/me", "/api/app/student/overview", "/api/app/student/sessions", "/api/app/student/assignments", "/api/app/student/quizzes", "/api/app/resources",
  `/api/app/students/${id}/progress`, "/api/app/student/payments", "/api/app/messages", "/api/app/notifications", "/api/app/student/weekly", "/api/app/student/assistant"];

test("S1.1 student sign-in through the student entrance, and every dashboard request succeeds (enrolled)", async () => {
  const me = await stu.json<{ user: { role: string; studentNo: string | null } }>("GET", "/api/me");
  assert.equal(me.user.role, "student");
  assert.ok(me.user.studentNo, "registration number shown on the dashboard");
  for (const p of [...STUDENT_LOADS(ids.stu), "/api/app/programmes/cloud/courses"]) assert.equal((await stu.get(p)).status, 200, p);
});

test("S1.2 a student with no enrolment yet still gets a working dashboard (empty states, no errors)", async () => {
  for (const p of STUDENT_LOADS(ids.fresh)) assert.equal((await fresh.get(p)).status, 200, p);
  const ov = await fresh.json<{ enrolments: unknown[] }>("GET", "/api/app/student/overview");
  assert.equal(ov.enrolments.length, 0);
  assert.equal((await fresh.send("POST", "/api/app/student/assistant", { message: "hello" })).status, 400, "assistant: enrolled students only");
});

test("S1.3 diagnosis: the student dashboard is only for student accounts; staff (the Owner included) get theirs; entrances are separate", async () => {
  // An administrator's session is an admin session: the student endpoints refuse it, so /app shows the admin dashboard.
  for (const p of ["/api/app/student/overview", "/api/app/student/assignments", "/api/app/student/assistant"]) {
    assert.equal((await admin.get(p)).status, 403, `admin ${p}`);
    assert.equal((await ins.get(p)).status, 403, `instructor ${p}`);
  }
  // Another student's progress is refused.
  assert.equal((await stu.get(`/api/app/students/${ids.other}/progress`)).status, 403);
  // A staff address on the student entrance receives no sign-in link (a "use your own entrance" email instead), and a
  // student address on the administrators' entrance likewise. The response is identical either way (no account probing).
  for (const [email, portal] of [["owner@example.com", "student"], ["s1s@example.com", "admin"]] as const) {
    const before = w.calls.length;
    const r = await w.post("/api/auth/request", { email, turnstileToken: "good-token", portal }, { "cf-connecting-ip": `10.77.0.${portal === "admin" ? 2 : 1}` });
    assert.equal(r.status, 200);
    assert.ok(await w.waitFor((c) => c.slice(before).some((x) => x.url.includes("api.resend.com") && x.body.includes(email))));
    const mail = w.calls.slice(before).filter((x) => x.url.includes("api.resend.com") && x.body.includes(email)).at(-1)!;
    assert.doesNotMatch(JSON.parse(mail.body).html, /confirm\/\?t=/, `${email} on the ${portal} entrance gets no link`);
    assert.match(JSON.parse(mail.body).subject, /Please use your Skill Mountain Academy entrance/);
  }
  // An address with no account gets the same answer and no email: student accounts come from a confirmed payment or
  // an administrator; the sign-in page never creates one.
  const before = w.calls.length;
  const r = await w.post("/api/auth/request", { email: "nobody.student@example.com", turnstileToken: "good-token", portal: "student" }, { "cf-connecting-ip": "10.77.0.3" });
  assert.equal(r.status, 200);
  await new Promise((res) => setTimeout(res, 300));
  assert.ok(!w.calls.slice(before).some((x) => x.body.includes("nobody.student@example.com")));
  assert.equal((await (await w.db()).prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'nobody.student@example.com'").first<{ n: number }>())!.n, 0);
});

test("S1.4 Revision Assistant: modes and lesson focus reach the server's instructions; it is labelled AI guidance and cannot change records", async () => {
  for (const mode of ["simplify", "quiz", "feedback", "practice", "review"]) {
    await resetAi();
    const r = await stu.json<{ mode: string; reply: string }>("POST", "/api/app/student/assistant", { message: `Help me revise (${mode})`, mode });
    assert.equal(r.mode, mode);
  }
  const p = sys();
  for (const s of ["Only help with", "not an official instructor assessment", "never say you changed or can change grades, attendance, payments or records", "the student's instructor decides", "revise what they found difficult"]) assert.ok(p.includes(s), s);
  await resetAi();
  await stu.json("POST", "/api/app/student/assistant", { message: "Quiz me on this lesson", mode: "quiz", lessonId: ids.lesson });
  assert.match(sys(), /Focus on the lesson "What is the cloud\?" \(module "Cloud foundations"\)/);
  assert.match(sys(), /Do not give the answers until the student replies/);
  const h = await stu.json<{ history: { role: string }[]; remainingToday: number }>("GET", "/api/app/student/assistant");
  assert.equal(h.history.filter((x) => x.role === "user").length, 6);
  assert.equal(h.remainingToday, 14);
});

test("S1.5 Revision Assistant access limits: own programme's lessons only, valid modes only, students only, own history only", async () => {
  await resetAi();
  const n = prompts.length;
  const foreign = await stu.send("POST", "/api/app/student/assistant", { message: "x", lessonId: ids.foreignLesson });
  assert.deepEqual([foreign.status, (await foreign.json() as { error: string }).error], [400, "not_in_programme"]);
  assert.equal((await stu.send("POST", "/api/app/student/assistant", { message: "x", mode: "grade_me" })).status, 400);
  assert.equal((await stu.send("POST", "/api/app/student/assistant", { message: "x", lessonId: "nope" })).status, 400);
  assert.equal(prompts.length, n, "refused requests never reach the AI");
  for (const s of [admin, ins]) assert.equal((await s.send("POST", "/api/app/student/assistant", { message: "x", mode: "quiz" })).status, 403);
  // Another student's view never contains this student's conversation.
  const other = await signIn(w, "s1other@example.com");
  assert.deepEqual((await other.json<{ history: unknown[] }>("GET", "/api/app/student/assistant")).history, []);
  await other.json("POST", "/api/app/student/assistant", { message: "My HTML question" });
  const msgs = prompts.at(-1)!.messages;
  assert.ok(!msgs.some((m) => /Help me revise|Quiz me on this lesson/.test(m.content)), "no other student's messages in the prompt");
  assert.ok(!msgs[0].content.includes("Cloud foundations"), "no other programme's outline");
  // The assistant changed nothing official.
  const db = await w.db();
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE actor_id = ?1 AND action NOT LIKE 'auth.%'").bind(ids.stu).first<{ n: number }>())!.n, 0);
});

test("S1.6 interface: live WAT clock, Revision Assistant tab, orange accents, no hex colours, no AI key in the browser", () => {
  const dash = read("app/app/dash.tsx"), shell = read("app/app/shell.tsx"), stuUi = read("app/app/student.tsx"), ai = read("app/app/assistant.tsx");
  const clock = dash.slice(dash.indexOf("export function LiveClock"), dash.indexOf("// The welcome section"));
  for (const s of ['timeZone: TZ', 'second: "2-digit"', "hour12: true", "dayPeriod", "setTimeout(tick, 1000 - (Date.now() % 1000)", "clearTimeout", "WAT"]) assert.ok(clock.includes(s), s);
  assert.doesNotMatch(clock, /fetch\(|api\(|useLoad/, "the clock makes no network requests");
  assert.doesNotMatch(clock, /aria-live/, "the time is not announced every second");
  assert.match(dash, /const TZ = "Africa\/Lagos"/);
  assert.equal((shell.match(/<LiveClock \/>/g) ?? []).length, 2, "header (tablet and desktop) and the phone row");
  assert.match(shell, /bg-brand-orange/, "orange navigation indicator");
  assert.match(stuUi, /\{ id: "assistant", label: "Revision Assistant", icon: "spark" \}/);
  assert.match(stuUi, /tab === "assistant" && <RevisionAssistant/);
  assert.match(ai, /"\/api\/app\/student\/assistant"/);
  assert.match(ai, /AI study guidance only/);
  assert.doesNotMatch(ai, /api[_-]?key|Bearer|@cf\/|AI_MODEL/i, "no credentials or model calls in the browser");
  for (const f of ["app/app/assistant.tsx", "app/app/dash.tsx", "app/app/shell.tsx", "app/app/ui.tsx"]) assert.doesNotMatch(read(f), /#[0-9a-fA-F]{3,8}\b/, f);
});
