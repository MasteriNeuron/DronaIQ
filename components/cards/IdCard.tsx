import raw from "./cards.module.css";
import { DEFAULT_CARD_THEME, ROLE_LABEL, type CardBrand, type IdCardData } from "./types";
const styles = raw as Record<string, string>;


function Logo({ brand, cls }: { brand: CardBrand; cls?: string }) {
  return (
    <div className={cls} role="img" aria-label="School logo">
      {brand.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- card art is printed; a plain img prints most reliably
        <img src={brand.logoUrl} alt="" />
      ) : (
        <svg viewBox="0 0 44 44" width="100%" height="100%" aria-hidden="true"><path d="M22 10l10 6v6c0 7-4 11-10 14-6-3-10-7-10-14v-6z" className={styles.shield} /></svg>
      )}
    </div>
  );
}

/** Front of the 85.6 x 54 mm card. Server-safe: no hooks, no client code. */
export function IdCardFront({ data }: { data: IdCardData }) {
  const role = ROLE_LABEL[data.role];
  return (
    <section className={styles.card} data-card-theme={data.brand.theme ?? DEFAULT_CARD_THEME} aria-label={`ID card front, ${data.name}`}>
      <div className={styles.head}>
        <Logo brand={data.brand} cls={styles.logo} />
        <div>
          <div className={styles.school}>{data.brand.schoolName}</div>
          {data.brand.schoolNameLocal ? <div className={styles.schoolLocal}>{data.brand.schoolNameLocal}</div> : null}
        </div>
      </div>
      <div className={styles.strip}>{role.en} · {role.hi}</div>
      <div className={styles.photo}>
        {data.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- see above
          <img src={data.photoUrl} alt={`Photo of ${data.name}`} />
        ) : "Photo"}
      </div>
      <div className={styles.name}>{data.name}</div>
      {data.subtitle ? <div className={styles.sub}>{data.subtitle}</div> : null}
      <div className={styles.facts}>
        <div>{data.idLabel ?? (data.role === "student" ? "Adm. No." : "ID No.")}<b>{data.idNumber}</b></div>
        {data.bloodGroup ? <div>Blood group<b>{data.bloodGroup}</b></div> : null}
      </div>
      <div className={styles.foot}>
        <span>{data.session ? `Session ${data.session}` : ""}</span>
        <span>{data.validTill ? `Valid till ${data.validTill}` : ""}</span>
      </div>
    </section>
  );
}

/** Back: QR (24 mm, well above the 18 mm minimum) with its quiet zone, Code 128 for USB scanners, school contact, return line. */
export function IdCardBack({ data }: { data: IdCardData }) {
  return (
    <section className={styles.card} data-card-theme={data.brand.theme ?? DEFAULT_CARD_THEME} aria-label={`ID card back, ${data.name}`}>
      <div className={styles.backHead}>Scan to verify · सत्यापित करें</div>
      <div className={styles.qr} role="img" aria-label="QR code to verify this card" dangerouslySetInnerHTML={{ __html: data.qrSvg }} />
      <div className={styles.cardNo}>Card no. {data.cardNo}</div>
      {data.barcodeSvg ? <div className={styles.bars} role="img" aria-label={`Barcode ${data.cardNo}`} dangerouslySetInnerHTML={{ __html: data.barcodeSvg }} /> : null}
      <div className={styles.addr}>
        {data.brand.address ? <>{data.brand.address}<br /></> : null}
        {data.brand.phone ? <b>Ph: {data.brand.phone}</b> : null}
      </div>
      <div className={styles.found}>
        <b>If found, please return to the school office.</b><br />यदि मिले तो कृपया विद्यालय कार्यालय में जमा करें।
      </div>
    </section>
  );
}

export function IdCardPair({ data, zoom = true }: { data: IdCardData; zoom?: boolean }) {
  return (
    <div className={`${styles.pair} ${zoom ? styles.zoom : ""}`}>
      <IdCardFront data={data} />
      <IdCardBack data={data} />
    </div>
  );
}
