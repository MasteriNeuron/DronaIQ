"use client";

import { useEffect, useRef, useState } from "react";
import { Printer, Receipt, X } from "lucide-react";
import { FeeReceiptTemplate } from "@/components/print";
import type { ReceiptTriggerPayload } from "./types";

export interface ParentReceiptActionProps {
  payload: ReceiptTriggerPayload | null;
  onViewReceipt?: (payload: ReceiptTriggerPayload) => void;
  compact?: boolean;
}

export function ParentReceiptAction({
  payload,
  onViewReceipt,
  compact = false,
}: ParentReceiptActionProps) {
  const [previewOpen, setPreviewOpen] = useState(false);

  if (!payload) {
    return null;
  }

  const hasReceiptRef = Boolean(payload.receiptNo?.trim());
  const canDelegate = Boolean(onViewReceipt);
  const canInlinePreview = Boolean(payload.receiptData);

  if (!hasReceiptRef || (!canDelegate && !canInlinePreview)) {
    return null;
  }

  function handleClick() {
    if (!payload) return;
    if (onViewReceipt) {
      onViewReceipt(payload);
      return;
    }
    if (payload.receiptData) {
      setPreviewOpen(true);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center gap-1.5 rounded-full border border-[#E4E8F1] bg-white font-semibold text-[#1648C7] transition hover:border-[#3978EE] hover:bg-[#EAF4FC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3978EE] ${
          compact ? "px-3 py-1 text-[11px]" : "px-4 py-2 text-xs"
        }`}
      >
        <Receipt className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>View / Print Receipt</span>
      </button>

      {previewOpen && payload.receiptData ? (
        <ReceiptPreviewDialog
          receiptNo={payload.receiptNo}
          onClose={() => setPreviewOpen(false)}
          receiptData={payload.receiptData}
        />
      ) : null}
    </>
  );
}

function ReceiptPreviewDialog({
  receiptNo,
  receiptData,
  onClose,
}: {
  receiptNo: string;
  receiptData: NonNullable<ReceiptTriggerPayload["receiptData"]>;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Fee receipt ${receiptNo}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#17243D]/55 p-3 backdrop-blur-xs sm:p-6"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[#E4E8F1] bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-[#E4E8F1] bg-[#F5F7FC] px-5 py-3.5">
          <div className="flex items-center gap-2 text-xs font-bold text-[#17243D]">
            <Printer className="h-4 w-4 text-[#1648C7]" aria-hidden="true" />
            <span>Official Fee Receipt · {receiptNo}</span>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close receipt preview"
            className="rounded-full border border-[#E4E8F1] bg-white p-1.5 text-[#17243D] transition hover:bg-[#EAF4FC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto bg-[#F5F7FC] p-4 sm:p-6">
          <FeeReceiptTemplate data={receiptData} standalone={true} />
        </div>
      </div>
    </div>
  );
}
