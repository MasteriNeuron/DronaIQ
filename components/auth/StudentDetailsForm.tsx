"use client";
import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { ArrowRight, CircleCheck } from "lucide-react";
import { submitStudentDetailsAction, type IntakeState } from "@/app/sites/[tenantSlug]/student-form/[token]/actions";
import raw from "./school-auth.module.css";

/** The student details form a class teacher shares with families. Phone first: one column, big targets, no jargon. */
const s = raw as Record<string, string>;

function Submit() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={s.btn}>{pending ? "Sending…" : "Send details to the school"}<span className={s.arrow} aria-hidden><ArrowRight /></span></button>;
}

const F = ({ id, label, opt, children }: { id: string; label: string; opt?: boolean; children: React.ReactNode }) => (
  <div><label htmlFor={id}>{label} {opt ? <span className={s.opt}>(optional)</span> : null}</label>{children}</div>
);

function Parent({ who, label }: { who: "father" | "mother" | "guardian"; label: string }) {
  return (
    <div className={s.grid2}>
      <F id={`${who}-name`} label={`${label}'s name`} opt><input id={`${who}-name`} name={`${who}.name`} maxLength={120} autoComplete="off" /></F>
      <F id={`${who}-phone`} label="Mobile number" opt><input id={`${who}-phone`} name={`${who}.phone`} inputMode="tel" maxLength={16} placeholder="98765 43210" autoComplete="off" /></F>
      <F id={`${who}-email`} label="Email" opt><input id={`${who}-email`} name={`${who}.email`} type="email" maxLength={254} autoComplete="off" /></F>
      {who === "guardian"
        ? <F id="guardian-rel" label="Relation to the child" opt><input id="guardian-rel" name="guardian.relationship" maxLength={40} placeholder="Grandmother, uncle…" /></F>
        : <F id={`${who}-occ`} label="Occupation" opt><input id={`${who}-occ`} name={`${who}.occupation`} maxLength={80} /></F>}
    </div>
  );
}

export function StudentDetailsForm({ school, token, sectionLabel, schoolName }: { school: string; token: string; sectionLabel: string; schoolName: string }) {
  const [st, run] = useActionState<IntakeState, FormData>(submitStudentDetailsAction, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!st.field || !ref.current) return;
    const el = ref.current.querySelector<HTMLElement>(`[name="${CSS.escape(st.field)}"]`);
    el?.setAttribute("aria-invalid", "true"); el?.focus();
  }, [st]);

  if (st.ok) return (
    <div className={s.done} role="status">
      <CircleCheck aria-hidden />
      <h2 className={s.h2}>Thank you. The details have reached {schoolName}.</h2>
      <p className={s.sub}>The class teacher will check them. If anything is unclear, the school will call you.</p>
    </div>
  );

  return (
    <form ref={ref} action={run} className={`${s.form} ${s.plain}`} noValidate>
      <input type="hidden" name="school" value={school} />
      <input type="hidden" name="t" value={token} />
      <div className={s.hp} aria-hidden><label htmlFor="hp">Leave empty</label><input id="hp" name="hp" tabIndex={-1} autoComplete="off" /></div>

      <section className={s.section}>
        <h2 className={s.h2}>The student</h2>
        <p className={s.sub}>{sectionLabel}. Write the name as on the birth certificate.</p>
        <div className={s.grid2}>
          <F id="st-name" label="Full name"><input id="st-name" name="student.full_name" required maxLength={120} autoComplete="off" /></F>
          <F id="st-dob" label="Date of birth"><input id="st-dob" name="student.dob" type="date" required /></F>
          <F id="st-gender" label="Gender"><select id="st-gender" name="student.gender" required defaultValue=""><option value="" disabled>Choose</option><option value="female">Girl</option><option value="male">Boy</option><option value="other">Other</option></select></F>
          <F id="st-blood" label="Blood group" opt><select id="st-blood" name="student.blood_group" defaultValue=""><option value="">Not sure</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((b) => <option key={b}>{b}</option>)}</select></F>
          <F id="st-cat" label="Category" opt><select id="st-cat" name="student.category" defaultValue=""><option value="">Prefer not to say</option><option value="general">General</option><option value="obc">OBC</option><option value="sc">SC</option><option value="st">ST</option><option value="ews">EWS</option><option value="other">Other</option></select></F>
          <F id="st-prev" label="Previous school" opt><input id="st-prev" name="student.previous_school" maxLength={160} /></F>
        </div>
        <div className={s.field}><F id="st-med" label="Allergies or health needs the school should know" opt><textarea id="st-med" name="student.medical_notes" maxLength={1000} /></F></div>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>Parents</h2>
        <p className={s.sub}>Fill in at least one parent or guardian.</p>
        <Parent who="father" label="Father" />
        <div className={s.field}><Parent who="mother" label="Mother" /></div>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>Guardian <span className={s.opt}>(only if the child lives with someone else)</span></h2>
        <Parent who="guardian" label="Guardian" />
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>Who should the school call first?</h2>
        <div className={s.radios} role="radiogroup" aria-label="Main contact">
          {(["father", "mother", "guardian"] as const).map((k, i) => <label key={k}><input type="radio" name="primary" value={k} defaultChecked={i === 0} />{k === "father" ? "Father" : k === "mother" ? "Mother" : "Guardian"}</label>)}
        </div>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>Home address</h2>
        <div className={s.grid2}>
          <F id="ad-1" label="House and street"><input id="ad-1" name="address.line1" required maxLength={200} /></F>
          <F id="ad-2" label="Area or locality" opt><input id="ad-2" name="address.area" maxLength={120} /></F>
          <F id="ad-c" label="City or town"><input id="ad-c" name="address.city" required maxLength={80} /></F>
          <F id="ad-s" label="State" opt><input id="ad-s" name="address.state" maxLength={60} /></F>
          <F id="ad-p" label="PIN code"><input id="ad-p" name="address.pin" required inputMode="numeric" maxLength={6} pattern="[1-9][0-9]{5}" /></F>
        </div>
      </section>

      <section className={s.section}>
        <label className={s.check}><input type="checkbox" name="consent" value="yes" required />
          <span>I agree that {schoolName} may keep these details to admit and look after my child, and share them only as the law requires. I can ask the school to correct them at any time.</span></label>
      </section>

      {st.message ? <p role="alert" className={s.err}>{st.message}</p> : null}
      <Submit />
    </form>
  );
}
