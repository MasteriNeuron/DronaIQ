import raw from "./cards.module.css";
import { DEFAULT_CARD_THEME, DEFAULT_INSTRUCTIONS, type AdmitCardData } from "./types";
const styles = raw as Record<string, string>;

/** A5 admit card. Room and seat columns appear only when at least one paper has them, so it works with or without seat data. */
export function AdmitCard({ data }: { data: AdmitCardData }) {
  const hasRoom = data.rows.some((r) => r.room);
  const hasSeat = data.rows.some((r) => r.seat);
  const sigs = data.signatories ?? ["Class teacher", "Parent / guardian", "Principal · प्राचार्य"];
  const lines = data.instructions ?? DEFAULT_INSTRUCTIONS;
  const b = data.brand;
  return (
    <section className={styles.admit} data-card-theme={b.theme ?? DEFAULT_CARD_THEME} aria-label={`Admit card, ${data.studentName}`}>
      <div className={styles.mark} aria-hidden="true">{b.schoolName.toUpperCase()}</div>
      <div className={styles.aHead}>
        <div className={styles.aBrand}>
          <div className={styles.aLogo} role="img" aria-label="School logo">
            {b.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- printed art
              <img src={b.logoUrl} alt="" />
            ) : <svg viewBox="0 0 44 44" width="100%" height="100%" aria-hidden="true"><path d="M22 10l10 6v6c0 7-4 11-10 14-6-3-10-7-10-14v-6z" className={styles.shield} /></svg>}
          </div>
          <div>
            <div className={styles.aSchool}>{b.schoolName}</div>
            {b.address ? <div className={styles.aAddr}>{b.address}</div> : null}
          </div>
        </div>
        <div className={styles.aTitle}>ADMIT CARD<div className={styles.aTitleHi}>प्रवेश पत्र</div></div>
      </div>
      <div className={styles.aBand}><span>{data.examName}</span><span>{data.classLabel}</span></div>

      <div className={styles.aBody}>
        <dl className={styles.aInfo}>
          <dt>Student</dt><dd>{data.studentName}</dd>
          {data.fatherName ? <><dt>Father&rsquo;s name</dt><dd>{data.fatherName}</dd></> : null}
          <dt>Class · Section</dt><dd>{data.classSection}</dd>
          <dt>Roll no.</dt><dd>{data.rollNo}</dd>
          <dt>Adm. no.</dt><dd>{data.admissionNo}</dd>
          {data.dob ? <><dt>Date of birth</dt><dd>{data.dob}</dd></> : null}
        </dl>
        <div className={styles.aPhoto}>
          {data.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- printed art
            <img src={data.photoUrl} alt={`Photo of ${data.studentName}`} />
          ) : "Photo"}
        </div>
      </div>

      <div className={styles.tableWrap}>
        <table className={styles.tbl}>
          <thead><tr><th scope="col">DATE</th><th scope="col">SUBJECT</th><th scope="col">TIME</th>{hasRoom ? <th scope="col">ROOM</th> : null}{hasSeat ? <th scope="col">SEAT</th> : null}</tr></thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={`${r.date}-${r.subject}-${i}`}>
                <td>{r.date}</td><td>{r.subject}</td><td>{r.time}</td>
                {hasRoom ? <td>{r.room ?? ""}</td> : null}
                {hasSeat ? <td className={styles.seat}>{r.seat ?? ""}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={styles.instr}>
        <h4>Instructions · निर्देश</h4>
        <ol>{lines.map((l) => <li key={l}>{l}</li>)}</ol>
      </div>

      <div className={styles.aFoot}>
        <div className={styles.sigs}>{sigs.map((s) => <div key={s} className={styles.sig}>{s}</div>)}</div>
        <div className={styles.aQr} role="img" aria-label="QR code to verify this admit card" dangerouslySetInnerHTML={{ __html: data.qrSvg }} />
      </div>
    </section>
  );
}
