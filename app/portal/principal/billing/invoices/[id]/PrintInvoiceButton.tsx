"use client";

import styles from "./SubscriptionInvoice.module.css";

export function PrintInvoiceButton() {
  return <button type="button" onClick={() => window.print()} className={`${styles.printButton} rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white`}>Print invoice</button>;
}
