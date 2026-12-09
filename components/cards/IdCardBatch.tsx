import raw from "./cards.module.css";
import { IdCardBack, IdCardFront } from "./IdCard";
import type { IdCardData } from "./types";
const styles = raw as Record<string, string>;

const PER_PAGE = 9;
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Crop marks sit in the 3 mm margin around each 54 x 85.6 mm trim box, so cutting lines are exact. */
function Cell({ children }: { children: React.ReactNode }) {
  const m = (cls: string | undefined) => <i aria-hidden="true" className={`${styles.crop} ${cls}`} />;
  return (
    <div className={styles.cell}>
      {children}
      {m(styles.hTL)}{m(styles.hTR)}{m(styles.hBL)}{m(styles.hBR)}
      {m(styles.vTL)}{m(styles.vTR)}{m(styles.vBL)}{m(styles.vBR)}
    </div>
  );
}

/**
 * Fronts then backs, 9 per A4 page, with crop marks. For double-sided printing (flip on long edge) each back row is mirrored
 * so a back lands behind its own front.
 */
export function IdCardBatch({ cards }: { cards: IdCardData[] }) {
  const pages = chunk(cards, PER_PAGE);
  const mirror = (page: IdCardData[]) => chunk(page, 3).flatMap((row) => [...row].reverse());
  return (
    <div className={styles.sheets}>
      {pages.flatMap((page, i) => [
        <div className={styles.sheetPage} key={`f${i}`}>{page.map((c) => <Cell key={c.cardNo}><IdCardFront data={c} /></Cell>)}</div>,
        <div className={styles.sheetPage} key={`b${i}`}>{mirror(page).map((c) => <Cell key={c.cardNo}><IdCardBack data={c} /></Cell>)}</div>,
      ])}
    </div>
  );
}
