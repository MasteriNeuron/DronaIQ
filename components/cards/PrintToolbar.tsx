"use client";

import raw from "./cards.module.css";
const styles = raw as Record<string, string>;

/** Screen-only bar above a card print page. Hidden when printing. */
export function PrintToolbar({ title, hint, backHref }: { title: string; hint: string; backHref?: string }) {
  return (
    <div className={styles.toolbar} role="region" aria-label="Print controls">
      <p><strong>{title}</strong> — {hint}</p>
      <div className={styles.tbActions}>
        {backHref ? <a href={backHref} className={styles.tbLink}>Back</a> : null}
        <button type="button" className={styles.printBtn} onClick={() => window.print()}>Print / Save as PDF</button>
      </div>
    </div>
  );
}
