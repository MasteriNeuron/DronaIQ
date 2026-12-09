import raw from "./alumni.module.css";

const s = raw as Record<string, string>;

export interface DirectoryRow {
  full_name: string; passing_year: number | null; city: string | null; country: string | null; occupation: string | null;
  organisation: string | null; designation: string | null; institution: string | null; field_or_course: string | null; achievements: string | null;
  linkedin_url: string | null; instagram_url: string | null; scholar_url: string | null; website_url: string | null;
}

/** Verified, consenting alumni only. Links open in a new tab and never pass the school's address on. */
export function AlumniDirectory({ rows }: { rows: DirectoryRow[] }) {
  if (rows.length === 0) return <p className={s.empty}>No alumni are listed yet. Be the first! / अभी कोई नाम नहीं है। सबसे पहले आप जुड़ें!</p>;
  return (
    <ul className={s.list}>
      {rows.map((r, i) => {
        const work = [r.designation, r.organisation].filter(Boolean).join(", ") || [r.field_or_course, r.institution].filter(Boolean).join(", ");
        const place = [r.city, r.country].filter(Boolean).join(", ");
        const links: [string, string | null][] = [["LinkedIn", r.linkedin_url], ["Instagram", r.instagram_url], ["Google Scholar", r.scholar_url], ["Website", r.website_url]];
        return (
          <li key={`${r.full_name}-${r.passing_year}-${i}`} className={s.card}>
            <h3 className={s.name}>{r.full_name}</h3>
            <p className={s.meta}>{[r.passing_year ? `Batch of ${r.passing_year}` : null, place || null].filter(Boolean).join(" · ")}</p>
            {work ? <p className={s.line}>{work}</p> : null}
            {r.achievements ? <p className={s.line}>{r.achievements}</p> : null}
            <ul className={s.links}>
              {links.filter(([, u]) => u).map(([label, u]) => (
                <li key={label}><a className={s.link} href={u as string} target="_blank" rel="noopener noreferrer nofollow">{label}</a></li>
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}
