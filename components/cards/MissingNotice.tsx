import raw from "./cards.module.css";
const styles = raw as Record<string, string>;

/** Lists people who have no live card yet, so the office issues those first. Screen-only. */
export function MissingNotice({ missing, what }: { missing: Array<{ id: string; name: string }>; what: string }) {
  if (!missing.length) return null;
  const shown = missing.slice(0, 40);
  return (
    <div className={styles.notice} role="status">
      <strong>{missing.length} without a {what} yet</strong> — they are not on this sheet. Issue their cards from the credentials screen, then reload this page.
      <ul>{shown.map((m) => <li key={m.id}>{m.name}</li>)}</ul>
      {missing.length > shown.length ? <p>…and {missing.length - shown.length} more.</p> : null}
    </div>
  );
}
