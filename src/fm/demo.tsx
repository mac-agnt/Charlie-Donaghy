/* Run demo: one job from WhatsApp message to draft invoice, shown from Charlie's side and
   Declan's side. Press Next to move on. Each press shows a cursor gliding to the real button,
   a ripple, then the real store action runs, so nothing on screen is faked. */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { addMaterial, addNote, addPhoto, acceptJob, completeJob, createJob, fm, go, logVisit, sel, setFilter, setRole, startJob, toast } from "./store";
import { TODAY, weekStart } from "./dates";

type Pov = "Charlie" | "Declan";
type Step = {
  pov: Pov; title: string; caption: string; next: string;
  enter?: () => void | Promise<void>;
  target?: () => Element | null;
  press?: () => void | Promise<void>;
};
type D = { status: "idle" | "running" | "done"; step: number; busy: boolean; side: "c" | "l" | "r"; cursor: { x: number; y: number; on: boolean; n: number } };

let d: D = { status: "idle", step: -1, busy: false, side: "c", cursor: { x: 0, y: 0, on: false, n: 0 } };
const subs = new Set<() => void>();
const set = (p: Partial<D>) => { d = { ...d, ...p }; subs.forEach((f) => f()); };
const useDemo = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => d);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const byText = (sel: string, re: RegExp) => Array.from(document.querySelectorAll(sel)).filter(visible).find((e) => re.test((e.textContent || "").replace(/\s+/g, " ")));
const view = (v: string) => setFilter("appView", v + "|" + Date.now());
const findText = (re: RegExp, root = "main *, aside *"): Element | null => {
  const hits = Array.from(document.querySelectorAll(root)).filter((e) => !e.closest(".fmd-box") && !e.closest(".fmd-spot") && visible(e) && re.test(e.textContent || ""));
  return hits.find((e) => !Array.from(e.children).some((c) => hits.includes(c))) || null;
};
/** The smallest card-sized block around some text, so the spotlight frames the job rather than a whole lane. */
const cardOf = (re: RegExp, root = ".fm-flow-lanes *"): Element | null => {
  let el = findText(re, root);
  while (el && el.parentElement && !el.parentElement.matches(".fm-flow-lanes > *, .fm-flow-lanes, main, aside") && el.parentElement.getBoundingClientRect().height < 230) el = el.parentElement;
  return el;
};
const padded = new Map<HTMLElement, string>();
const scroller = (el: Element): HTMLElement | null => {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight + 4) return p;
  }
  return null;
};
/** Dock the card on whichever side leaves the target uncovered (bottom centre on narrow screens). */
function placeFor(el: Element | null): "c" | "l" | "r" {
  if (innerWidth < 900) return "c";
  if (!el) return "r";
  const r = el.getBoundingClientRect(), h = 250, w = 400, pad = 14;
  const hit = (x: number) => r.right + pad > x && r.left - pad < x + w && r.bottom + pad > innerHeight - 18 - h && r.top - pad < innerHeight - 18;
  const right = innerWidth - 90 - w, left = 250;
  return !hit(right) ? "r" : !hit(left) ? "l" : "r";
}
/** Scroll the target into the clear part of its scroll area, then move the card out of its way. */
async function reveal(el: Element | null) {
  if (!el) { set({ side: placeFor(null) }); return; }
  const sc = scroller(el);
  const box = document.querySelector(".fmd-box") as HTMLElement | null;
  if (sc) {
    const side = innerWidth < 900 ? "c" : "r";
    const sr = sc.getBoundingClientRect();
    const cardTop = box && side === "c" ? box.getBoundingClientRect().top : innerHeight;
    const top = Math.max(76, sr.top + 10), bottom = Math.min(cardTop - 28, sr.bottom - 24);
    if (!padded.has(sc)) padded.set(sc, sc.style.paddingBottom);
    sc.style.paddingBottom = (side === "c" && box ? box.offsetHeight + 80 : 80) + "px";
    const r = el.getBoundingClientRect(), avail = bottom - top;
    const delta = r.height > avail ? r.top - top : r.top + r.height / 2 - (top + avail / 2);
    if (Math.abs(delta) > 4) sc.scrollBy({ top: delta, behavior: "smooth" });
    await sleep(750);
  }
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowX;
    if ((o === "auto" || o === "scroll") && p.scrollWidth > p.clientWidth + 4) {
      const pr = p.getBoundingClientRect(), r = el.getBoundingClientRect();
      const dx = r.left + r.width / 2 - (pr.left + pr.width / 2);
      if (Math.abs(dx) > 4) { p.scrollBy({ left: dx, behavior: "smooth" }); await sleep(600); }
      break;
    }
  }
  set({ side: placeFor(el) });
  await sleep(250);
}
const unpad = () => { padded.forEach((v, el) => { el.style.paddingBottom = v; }); padded.clear(); };
/** Spotlight something that appears mid-step and scroll to it. */
async function show(re: RegExp, ms = 1100) {
  const el = findText(re);
  spotFn = () => findText(re);
  await reveal(el);
  await sleep(ms);
}

let STEPS: Step[] = [];
let spotFn: (() => Element | null) | null = null;
let runId = 0;

function build(): Step[] {
  const ENG = "e1"; // Declan Murphy, Leinster Fire and Lighting
  const site = sel.site(fm.get(), "s19")!;
  let jobId = "";
  let num = "J-????";
  return [
    { pov: "Charlie", title: "A WhatsApp message arrives", next: "Create the job",
      caption: "08:41. Harbourview Hotel messages on WhatsApp: the emergency light outside room 214 on the second floor has failed.",
      enter: () => { setRole("owner"); go("Jobs", "board"); } },
    { pov: "Charlie", title: "The job creates itself", next: "Tell Declan",
      caption: "The message becomes a job in the job box, with location, labour hours, materials and equipment already filled in. Nobody typed it.",
      enter: () => {
        const j = createJob({
          siteId: "s19", division: "LFL", type: "Repair", priority: "High", source: "WhatsApp", estHours: 1.5,
          description: "Emergency light fitting failed in the second floor corridor outside room 214. Location: " + site.name + ", " + site.town + ", second floor corridor. Labour: 1.5 h, one engineer. Materials: 1 x LED emergency luminaire (3 h maintained), 2 x wire connectors. Equipment: platform ladder, lux meter, test key.",
        });
        jobId = j.id; num = j.number;
        go("Dashboard");
      },
      target: () => cardOf(new RegExp(num)) },
    { pov: "Declan", title: "Declan gets a notification", next: "Tap the job box",
      caption: "New job in the job box. Declan sees it on his phone straight away.",
      enter: () => { toast("Declan Murphy: new job in the job box, " + num + " (" + site.name + ")", "info"); setRole("engineer"); go("Engineers", "app"); view("today"); },
      target: () => byText(".fm-app-act", /job box/i) || null,
      press: () => { (byText(".fm-app-act", /job box/i) as HTMLElement | undefined)?.click(); } },
    { pov: "Declan", title: "He accepts it himself", next: "Tap Accept",
      caption: "In the job box he reads the brief and accepts it. He could also have handed it to another engineer.",
      enter: () => view("box"),
      target: () => { const c = byText(".fm-app-card", new RegExp(num)); return (c && Array.from(c.querySelectorAll("button")).find((b) => /^Accept$/.test(b.textContent || ""))) || null; },
      press: () => acceptJob(jobId, ENG) },
    { pov: "Declan", title: "Start now, or book it for later", next: "Start the job",
      caption: "He is free, so he starts straight away. Booking it for a later time and date is the other option.",
      enter: () => view("job|" + jobId),
      target: () => byText("button", /Start (today|work)/i) || null,
      press: () => startJob(jobId, ENG) },
    { pov: "Charlie", title: "The calendar updates itself", next: "Back to Declan",
      caption: "Back with Charlie. The company calendar changed the moment Declan accepted. Nobody rang the office.",
      enter: () => { setRole("owner"); go("Schedule", "company", { schedWeek: weekStart(TODAY), schedView: "week" }); },
      target: () => findText(new RegExp(num)) },
    { pov: "Declan", title: "Job done, details entered", next: "Enter the details",
      caption: "Declan adds the materials, photos, notes and labour hours from site.",
      enter: () => { setRole("engineer"); go("Engineers", "app"); view("job|" + jobId); },
      press: async () => {
        addMaterial(jobId, { description: "LED emergency luminaire, 3 h maintained", qty: 1, unitPrice: 38.5, addedBy: "Declan Murphy" }); await sleep(500);
        addMaterial(jobId, { description: "Wire connectors", qty: 2, unitPrice: 0.9, addedBy: "Declan Murphy" }); await show(/LED emergency luminaire/);
        addPhoto(jobId, "New fitting installed, corridor 2F"); await show(/New fitting installed/);
        addNote(jobId, "Old driver board failed. Fitting replaced and tested for 3 h duration. Corridor lights tested at the same time."); await show(/Old driver board/);
        logVisit(jobId, { engineerId: ENG, date: TODAY, start: "10:15", end: "11:45", hours: 1.5, summary: "Replaced failed emergency luminaire outside room 214 and tested.", returnRequired: false, verified: true }); await show(/Replaced failed emergency/);
      } },
    { pov: "Declan", title: "He presses Complete job", next: "Complete the job",
      caption: "Everything is in. One press closes the job.",
      enter: () => view("job|" + jobId),
      target: () => byText("button", /Complete( the)? job/i) || null,
      press: async () => { completeJob(jobId, "Declan Murphy", "Emergency luminaire replaced and tested. Corridor compliant."); await show(/Thanks, the office has it/, 1400); } },
    { pov: "Charlie", title: "Completed, with a draft invoice", next: "Open the invoice draft",
      caption: "The job moves to Completed and the invoice draft is prepared from every visit, hour and material. Nothing is sent until Charlie approves it.",
      enter: () => { setRole("owner"); go("Dashboard"); },
      target: () => cardOf(new RegExp(num)),
      press: () => go("Finance", "ready") },
    { pov: "Charlie", title: "Ready to invoice", next: "Finish",
      caption: "The job sits in Ready to invoice, with its draft waiting for approval. From WhatsApp message to draft invoice with no re-typing.",
      enter: () => { setRole("owner"); go("Finance", "ready"); },
      target: () => findText(new RegExp(num)) },
  ];
}

async function enterStep(i: number, id: number) {
  set({ busy: true, cursor: { ...d.cursor, on: false } });
  spotFn = null;
  await STEPS[i].enter?.();
  await sleep(750);
  if (id !== runId) return;
  const t = STEPS[i].target;
  set({ step: i, busy: true });
  await sleep(80);
  spotFn = t || null;
  await reveal(t?.() || null);
  if (id === runId) set({ busy: false });
}

async function next() {
  if (d.busy || d.status !== "running") return;
  const id = runId, i = d.step, st = STEPS[i];
  set({ busy: true });
  const el = st.target?.() || null;
  if (el) {
    await reveal(el);
    const r = el.getBoundingClientRect();
    set({ cursor: { x: r.left + r.width * 0.55, y: r.top + r.height * 0.6, on: true, n: d.cursor.n } });
    await sleep(900);
    set({ cursor: { ...d.cursor, n: d.cursor.n + 1 } });
    el.classList.add("fmd-down");
    await sleep(240);
    el.classList.remove("fmd-down");
  }
  if (id !== runId) return;
  await st.press?.();
  await sleep(el ? 500 : 150);
  if (id !== runId) return;
  if (i + 1 >= STEPS.length) { spotFn = null; unpad(); set({ status: "done", busy: false, cursor: { ...d.cursor, on: false } }); return; }
  await enterStep(i + 1, id);
}

function start() {
  runId++; unpad();
  STEPS = build();
  set({ status: "running", step: 0, busy: true });
  enterStep(0, runId);
}
function stop() { runId++; spotFn = null; unpad(); set({ status: "idle", step: -1, busy: false, cursor: { ...d.cursor, on: false } }); }

function Spot() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const r = ref.current, el = spotFn?.();
      if (r) {
        if (el && el.isConnected && visible(el)) {
          const b = el.getBoundingClientRect(), p = 8;
          r.style.opacity = "1"; r.style.width = b.width + p * 2 + "px"; r.style.height = b.height + p * 2 + "px";
          r.style.transform = `translate(${b.left - p}px, ${b.top - p}px)`;
        } else r.style.opacity = "0";
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div ref={ref} className="fmd-spot" aria-hidden="true" />;
}

export function DemoLayer() {
  const s = useDemo();
  const st = STEPS[s.step];
  const done = s.status === "done";
  return createPortal(
    <>
      <style>{CSS}</style>
      {s.status === "idle" && (
        <button className="fmd-run" onClick={start}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l11.6-7.2a1 1 0 0 0 0-1.72L8.5 3.94A1 1 0 0 0 7 4.8Z" /></svg>
          Run demo
        </button>
      )}
      {s.status !== "idle" && (
        <>
          <Spot />
          <div className={"fmd-cursor" + (s.cursor.on ? " on" : "")} style={{ transform: `translate(${s.cursor.x}px, ${s.cursor.y}px)` }} aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24"><path d="M4.5 3.2 19 11.1l-6.2 1.6-3 5.8L4.5 3.2Z" fill="#fff" stroke="#0b0f0d" strokeWidth="1.4" strokeLinejoin="round" /></svg>
            {s.cursor.n > 0 && <i key={s.cursor.n} className="fmd-rip" />}
          </div>
          <section className={"fmd-box " + s.side} role="status" aria-live="polite">
            <div className="fmd-top">
              <span className={"fmd-pov" + (!done && st?.pov === "Declan" ? " eng" : "")}>{done ? "Done" : st?.pov === "Declan" ? "Declan, engineer" : "Charlie, owner"}</span>
              <span className="fmd-n">{done ? STEPS.length + " of " + STEPS.length : "Step " + (s.step + 1) + " of " + STEPS.length}</span>
            </div>
            <div className="fmd-track">{STEPS.map((_, i) => <i key={i} className={done || i < s.step ? "d" : i === s.step ? "o" : ""} />)}</div>
            <h3>{done ? "WhatsApp to draft invoice, no re-typing" : st?.title}</h3>
            <p>{done ? "Charlie's side and Declan's side ran on the same live records. Every step you saw is a real action in the system." : st?.caption}</p>
            <div className="fmd-foot">
              <button className="g" onClick={stop}>{done ? "Close" : "Stop"}</button>
              {done ? <button className="p" onClick={start}>Run again</button> : <button className="p" disabled={s.busy} onClick={next}>{s.busy ? "One moment" : st?.next} <span aria-hidden="true">&rarr;</span></button>}
            </div>
          </section>
        </>
      )}
    </>,
    document.body,
  );
}

const CSS = `
.fmd-down{transform:scale(.94)!important;filter:brightness(1.25)!important;transition:transform .12s,filter .12s!important}
.fmd-run{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:9999;height:48px;padding:0 26px 0 22px;display:inline-flex;align-items:center;gap:10px;border:0;border-radius:999px;background:var(--accent,#8be0b0);color:#06120b;font:700 15px var(--ui,inherit);cursor:pointer;box-shadow:0 0 0 4px rgba(139,224,176,.28),0 12px 32px rgba(0,0,0,.45);animation:fmdBeat 2.2s ease-in-out infinite}
.fmd-run:active{transform:translateX(-50%) scale(.96)}
@keyframes fmdBeat{0%,100%{box-shadow:0 0 0 4px rgba(139,224,176,.28),0 12px 32px rgba(0,0,0,.45)}50%{box-shadow:0 0 0 10px rgba(139,224,176,.12),0 12px 32px rgba(0,0,0,.45)}}
.fmd-box{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:9999;width:min(460px,calc(100vw - 24px));padding:18px 18px 16px;border-radius:22px;background:#0e1512;color:#cfd8d3;border:1px solid rgba(139,224,176,.45);box-shadow:0 24px 64px rgba(0,0,0,.6);font:14px/1.5 var(--ui,inherit)}
.fmd-box.r,.fmd-box.l{transform:none;width:380px;transition:left .35s,right .35s}
.fmd-box.r{left:auto;right:90px}
.fmd-box.l{left:250px;right:auto}
.fmd-box h3{margin:0 0 6px;font-size:19px;line-height:1.25;font-weight:650;letter-spacing:-.3px;color:#fff}
.fmd-box p{margin:0 0 16px;color:#b9c5be;font-size:14.5px;line-height:1.5}
.fmd-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}
.fmd-pov{padding:4px 12px;border-radius:999px;background:#8be0b0;color:#06120b;font-weight:700;font-size:12.5px}
.fmd-pov.eng{background:#fff;color:#0b0f0d}
.fmd-n{color:#8a9892;font-size:12.5px}
.fmd-track{display:grid;grid-template-columns:repeat(10,1fr);gap:4px;margin-bottom:14px}
.fmd-track i{height:5px;border-radius:3px;background:#26332d;transition:background .3s}
.fmd-track i.d{background:#8be0b0}.fmd-track i.o{background:#8be0b0;opacity:.55}
.fmd-foot{display:flex;gap:10px;justify-content:space-between;align-items:center}
.fmd-foot button{height:44px;padding:0 22px;border-radius:999px;border:1px solid #3a4a42;background:none;color:#e7eeea;font:600 14.5px var(--ui,inherit);cursor:pointer;transition:transform .12s,filter .12s}
.fmd-foot button:active:not(:disabled){transform:scale(.95)}
.fmd-foot button.p{flex:1;max-width:300px;background:#8be0b0;border-color:transparent;color:#06120b;font-weight:700}
.fmd-foot button.p:hover:not(:disabled){filter:brightness(1.08)}
.fmd-foot button:disabled{opacity:.6;cursor:progress}
.fmd-spot{position:fixed;left:0;top:0;z-index:9990;pointer-events:none;border-radius:16px;opacity:0;box-shadow:0 0 0 3px #8be0b0,0 0 0 8px rgba(139,224,176,.28),0 0 0 100vmax rgba(0,0,0,.6);transition:opacity .25s}
.fmd-cursor{position:fixed;left:0;top:0;z-index:10001;pointer-events:none;opacity:0;transition:transform .85s cubic-bezier(.22,1,.36,1),opacity .2s}
.fmd-cursor.on{opacity:1}
.fmd-cursor svg{display:block;filter:drop-shadow(0 3px 6px rgba(0,0,0,.5))}
.fmd-rip{position:absolute;left:-18px;top:-18px;width:44px;height:44px;border-radius:50%;border:3px solid #8be0b0;background:rgba(139,224,176,.25);animation:fmdRip .6s cubic-bezier(.22,1,.36,1) forwards}
@keyframes fmdRip{0%{opacity:1;transform:scale(.3)}100%{opacity:0;transform:scale(1.8)}}
@media (prefers-reduced-motion:reduce){.fmd-run,.fmd-rip,.fmd-spot,.fmd-cursor{animation:none;transition:none}}
`;
