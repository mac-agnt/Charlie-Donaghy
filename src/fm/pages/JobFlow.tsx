/* Dashboard job flow: what came into the job box, who can take it, and
   what has been finished. Everything reads from the shared job records. */
import { useState } from "react";
import { useFM, sel, inDivision, engineerDay, skillFor, allocateJob, openDrawer, openModal, go, jobTotals, draftInvoiceForJob } from "../store";
import { TODAY, addDays, diffDays, fmtDate, isWorkingDay, rel } from "../dates";
import { canSeeMoney } from "../config";
import { Btn, Ico, Avatar, Avatars, Pill, DivTag, PriorityPill, Money } from "../ui";
import type { Engineer, FMState, Job } from "../types";

const TYPE_ICON: Record<Job["type"], string> = {
  "Reactive callout": "bolt",
  Repair: "service",
  Installation: "box",
  "PPM service": "calendar",
  Maintenance: "service",
  Inspection: "search",
};
const SOURCE: Record<Job["source"], string> = {
  Phone: "by phone", Email: "by email", WhatsApp: "by WhatsApp", Website: "from the website", Engineer: "from an engineer",
  "Service plan": "from the service plan", Quote: "from a won quote", "Charlie AI": "through Charlie AI",
};
const PRIORITY_RANK: Record<Job["priority"], number> = { Emergency: 0, High: 1, Normal: 2, Low: 3 };

/** "Today 08:40", "Yesterday 08:40", "Wed 25 Nov 08:40". */
function receivedAt(j: Job) {
  const at = j.history[0]?.at || j.createdAt;
  const d = at.slice(0, 10);
  const t = at.slice(11, 16);
  const n = diffDays(TODAY, d);
  return (n === 0 ? "today" : n === 1 ? "yesterday" : fmtDate(d)) + (t ? " " + t : "");
}

/** First working day in the next fortnight with room for the job. */
function nextSlot(s: FMState, e: Engineer, hours: number) {
  let d = TODAY;
  for (let i = 0; i < 14; i++) {
    if (isWorkingDay(d)) {
      const day = engineerDay(s, e.id, d);
      if (!day.onLeave && day.free >= Math.min(hours, 8)) return { date: d, free: day.free };
    }
    d = addDays(d, 1);
  }
  return null;
}

function candidates(s: FMState, j: Job) {
  const skill = skillFor(j.division, j.description);
  return s.engineers
    .filter((e) => e.divisions.includes(j.division))
    .map((e) => {
      const today = engineerDay(s, e.id, TODAY);
      return { e, match: e.skills.includes(skill), today, slot: nextSlot(s, e, j.estHours) };
    })
    .sort((a, b) =>
      Number(b.match) - Number(a.match) ||
      (a.slot?.date || "9").localeCompare(b.slot?.date || "9") ||
      b.today.free - a.today.free)
    .slice(0, 4);
}

export default function JobFlow() {
  const s = useFM();
  const money = canSeeMoney(s.role);
  const canAssign = s.role === "owner" || s.role === "ops";
  const jobs = s.jobs.filter((j) => inDivision(s, j.division));

  const box = jobs
    .filter((j) => j.status === "new")
    .sort((a, b) =>
      Number(!!a.engineerIds.length) - Number(!!b.engineerIds.length) ||
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      ((b.history[0]?.at || b.createdAt) < (a.history[0]?.at || a.createdAt) ? -1 : 1));
  const waiting = box.filter((j) => !j.engineerIds.length);
  const inProgress = jobs.filter((j) => j.status === "progress");
  const done = jobs
    .filter((j) => (j.status === "completed" || j.status === "invoiced") && j.completedAt)
    .sort((a, b) => (b.completedAt! < a.completedAt! ? -1 : 1));
  const doneWeek = done.filter((j) => diffDays(TODAY, j.completedAt!) <= 7);
  const unbilled = done.filter((j) => j.status === "completed");

  const [picked, setPicked] = useState<string | null>(null);
  const current = box.find((j) => j.id === picked) || waiting[0] || box[0] || null;

  const assign = (j: Job, e: Engineer, date: string) => {
    allocateJob(j.id, [e.id], date);
    const next = waiting.find((x) => x.id !== j.id);
    setPicked(next ? next.id : j.id);
  };

  return (
    <section className="fm-flow" aria-label="Job flow">
      <div className="fm-flow-h">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="fm-card-t">Job flow</div>
          <div className="fm-card-s">What has come in, who can take it, and what is finished. Pick a job to see who is free.</div>
        </div>
        {canAssign && <Btn size="sm" icon="plus" onClick={() => openModal({ kind: "new-job" })}>Log a job</Btn>}
        <Btn size="sm" kind="ghost" onClick={() => go("Jobs", "board")}>Job board</Btn>
      </div>

      <div className="fm-flow-lanes">
        {/* 1. Job box */}
        <div className="fm-lane">
          <div className="fm-lane-h">
            <span className="ic"><Ico d="box" size={14} /></span>
            <span className="t">Job box</span>
            <span className="fm-spacer" />
            <span className={"n" + (waiting.length ? " warn" : "")}>{waiting.length}</span>
          </div>
          <div className="fm-lane-s">{waiting.length ? waiting.length + " waiting for an engineer, " : "Nothing waiting, "}{box.length - waiting.length} allocated not started</div>
          <div className="fm-lane-b">
            {!box.length && <div className="fm-lane-empty">The job box is empty. New calls, emails and web requests land here.</div>}
            {box.slice(0, 4).map((j) => {
              const site = sel.site(s, j.siteId);
              const on = current?.id === j.id;
              return (
                <button key={j.id} className={"fm-fj" + (on ? " on" : "") + (!j.engineerIds.length ? " open" : "")} onClick={() => setPicked(j.id)} aria-pressed={on}>
                  <span className="r1">
                    <span className="type"><Ico d={TYPE_ICON[j.type]} size={12} />{j.type}</span>
                    <span className="fm-spacer" />
                    <PriorityPill p={j.priority} />
                  </span>
                  <span className="site">{site?.name}</span>
                  <span className="desc">{j.description}</span>
                  <span className="r2">
                    <span className="mono">{j.number}</span>
                    <DivTag id={j.division} />
                    <span className="fm-spacer" />
                    {j.engineerIds.length ? <Avatars ids={j.engineerIds} size={18} /> : null}
                  </span>
                  <span className="when"><Ico d="clock" size={11} />Came in {receivedAt(j)}, {SOURCE[j.source]}</span>
                </button>
              );
            })}
            {box.length > 4 && <button className="fm-lane-more" onClick={() => go("Jobs", "board")}>{box.length - 4} more in the job box</button>}
          </div>
        </div>

        <span className="fm-flow-arrow" aria-hidden><Ico d="arrow" size={14} /></span>

        {/* 2. Who can take it */}
        <div className="fm-lane">
          <div className="fm-lane-h">
            <span className="ic"><Ico d="engineer" size={14} /></span>
            <span className="t">Who can take it</span>
            <span className="fm-spacer" />
            <span className="n">{inProgress.length}<small> on the go</small></span>
          </div>
          {!current && <div className="fm-lane-empty">Nothing to allocate. {inProgress.length} jobs are in progress across {new Set(inProgress.flatMap((j) => j.engineerIds)).size} engineers.</div>}
          {current && <Pickup j={current} canAssign={canAssign} onAssign={assign} />}
          {inProgress.length > 0 && (
            <div className="fm-lane-b" style={{ marginTop: 6 }}>
              <div className="fm-lane-sub">On the go now</div>
              {inProgress.slice(0, 4).map((j) => {
                const t = jobTotals(s, j);
                return (
                  <button key={j.id} className="fm-go" onClick={() => openDrawer({ kind: "job", id: j.id })}>
                    <Avatars ids={j.engineerIds} size={20} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span className="st">{sel.site(s, j.siteId)?.name}</span>
                      <span className="mt">{j.number}, {t.billableHours} h logged{j.returnRequired ? ", return visit needed" : ""}</span>
                    </span>
                    <Ico d="arrow" size={12} style={{ color: "var(--faint)" }} />
                  </button>
                );
              })}
              {inProgress.length > 4 && <button className="fm-lane-more" onClick={() => go("Jobs", "board")}>{inProgress.length - 4} more in progress</button>}
            </div>
          )}
        </div>

        <span className="fm-flow-arrow" aria-hidden><Ico d="arrow" size={14} /></span>

        {/* 3. Completed */}
        <div className="fm-lane">
          <div className="fm-lane-h">
            <span className="ic ok"><Ico d="check" size={14} /></span>
            <span className="t">Completed</span>
            <span className="fm-spacer" />
            <span className="n ok">{doneWeek.length}<small> this week</small></span>
          </div>
          <div className="fm-lane-s">{unbilled.length ? unbilled.length + " finished and not invoiced yet" : "Every finished job is invoiced"}</div>
          <div className="fm-lane-b">
            {!done.length && <div className="fm-lane-empty">No completed jobs yet.</div>}
            {done.slice(0, 3).map((j) => <DoneCard key={j.id} j={j} money={money} />)}
            {done.length > 3 && <button className="fm-lane-more" onClick={() => go("Jobs", "completed")}>All completed jobs</button>}
          </div>
        </div>
      </div>
    </section>
  );
}

function Pickup({ j, canAssign, onAssign }: { j: Job; canAssign: boolean; onAssign: (j: Job, e: Engineer, date: string) => void }) {
  const s = useFM();
  const site = sel.site(s, j.siteId);
  const skill = skillFor(j.division, j.description);
  const list = candidates(s, j);
  const assigned = j.engineerIds.map((id) => sel.engineer(s, id)).filter(Boolean) as Engineer[];
  return (
    <div className="fm-lane-b">
      <div className="fm-pick-job">
        <div className="fm-row" style={{ gap: 8 }}>
          <span className="fm-mono fm-ink">{j.number}</span>
          <span className="fm-faint" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{site?.name}</span>
          <span className="fm-spacer" />
          <button className="fm-pick-open" onClick={() => openDrawer({ kind: "job", id: j.id })} title="Open the job record"><Ico d="arrow" size={12} /></button>
        </div>
        <div className="fm-pick-need">Needs {skill}, about {j.estHours} h</div>
        {assigned.length > 0 ? (
          <div className="fm-pick-status ok"><Ico d="check" size={12} />Accepted by {assigned.map((e) => e.name.split(" ")[0]).join(", ")} for {rel(j.scheduled)}. Not started yet.</div>
        ) : (
          <div className="fm-pick-status"><Ico d="phone" size={12} />Matching engineers were notified when it came in. First to accept on their phone gets it{canAssign ? ", or assign it here" : ""}.</div>
        )}
      </div>
      {list.map(({ e, match, today, slot }, i) => {
        const isOn = j.engineerIds.includes(e.id);
        const slotLabel = today.onLeave ? "On leave today" : slot ? (slot.date === TODAY ? slot.free + " h free today" : "Next free " + fmtDate(slot.date)) : "No room this fortnight";
        return (
          <div key={e.id} className={"fm-pick" + (isOn ? " on" : "")}>
            <Avatar e={e} size={28} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="nm">{e.name}{i === 0 && match && slot && !isOn && !j.engineerIds.length && <span className="best">Best fit</span>}</span>
              <span className="meta">
                <span className={match ? "ok" : ""}>{match ? skill : "No " + skill + " skill"}</span>
                <span className={today.onLeave || !slot ? "bad" : slot.date === TODAY ? "ok" : "warn"}>{slotLabel}</span>
              </span>
            </span>
            {isOn ? (
              <Pill tone="ok">Has it</Pill>
            ) : canAssign && slot ? (
              <Btn size="sm" kind={i === 0 && !j.engineerIds.length ? "primary" : undefined} onClick={() => onAssign(j, e, slot.date)}>{j.engineerIds.length ? "Reassign" : "Assign"}</Btn>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function DoneCard({ j, money }: { j: Job; money: boolean }) {
  const s = useFM();
  const site = sel.site(s, j.siteId);
  const t = jobTotals(s, j);
  const by = s.engineers.find((e) => e.name === j.completionConfirmedBy) || sel.engineer(s, j.engineerIds[0]);
  const note = j.completionNotes || t.visits[t.visits.length - 1]?.summary || j.description;
  const inv = sel.invoice(s, j.invoiceId);
  const billing = j.billedVia === "contract" ? "Covered by contract" : j.status === "invoiced" ? "Invoiced " + (inv?.number || "") : j.invoiceId ? "Draft invoice ready" : "Not invoiced";
  const age = diffDays(TODAY, j.completedAt!);
  return (
    <div className="fm-fd" role="button" tabIndex={0} onClick={() => openDrawer({ kind: "job", id: j.id })} onKeyDown={(e) => e.key === "Enter" && openDrawer({ kind: "job", id: j.id })}>
      <span className="r1">
        <span className="type"><Ico d={TYPE_ICON[j.type]} size={12} />{j.type}</span>
        <span className="fm-spacer" />
        <span className="fm-mono fm-faint" style={{ fontSize: 11 }}>{j.number}</span>
      </span>
      <span className="site">{site?.name}</span>
      <span className="by">
        <Avatar e={by} size={18} />
        <span>{j.completionConfirmedBy || by?.name || "Engineer"}, signed off {age === 0 ? "today" : age === 1 ? "yesterday" : fmtDate(j.completedAt)}</span>
      </span>
      <span className="note">{note}</span>
      <span className="facts">
        <span><b>{t.billableHours || t.totalHours || 0} h</b> labour</span>
        <span><b>{t.visits.length}</b> visit{t.visits.length === 1 ? "" : "s"}</span>
        <span><b>{t.materials.length}</b> material{t.materials.length === 1 ? "" : "s"}</span>
        <span><b>{j.photos.length}</b> photo{j.photos.length === 1 ? "" : "s"}</span>
      </span>
      <span className="r2" onClick={(e) => e.stopPropagation()}>
        <Pill tone={j.status === "invoiced" ? "ok" : j.invoiceId ? "accent" : age >= 7 ? "bad" : "warn"}>{billing}</Pill>
        <span className="fm-spacer" />
        {(money || s.role === "ops") && j.billedVia === "job" && <b className="fm-ink" style={{ fontSize: 12.5 }}><Money v={t.value} /></b>}
        {money && j.status === "completed" && j.billedVia === "job" && (
          <Btn size="sm" onClick={() => { const i = draftInvoiceForJob(j.id); openDrawer({ kind: "invoice", id: i.id }); }}>{j.invoiceId ? "Review" : "Invoice"}</Btn>
        )}
      </span>
    </div>
  );
}
