"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";

type Channel = "sms_dlt" | "whatsapp";
interface Preference { channel: Channel; opted_in: boolean }

export function ParentCommsPreferences() {
  const [values, setValues] = useState<Record<Channel, boolean>>({ sms_dlt: false, whatsapp: false });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<Channel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/v1/comms/parent/preferences", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { preferences?: Preference[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Preferences could not be loaded.");
        if (active) setValues({
          sms_dlt: Boolean(body.preferences?.find((p) => p.channel === "sms_dlt")?.opted_in),
          whatsapp: Boolean(body.preferences?.find((p) => p.channel === "whatsapp")?.opted_in),
        });
      })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : "Preferences could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function update(channel: Channel, optedIn: boolean) {
    setSaving(channel);
    setError(null);
    setSaved(null);
    try {
      const response = await fetch("/api/v1/comms/parent/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel, opted_in: optedIn }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Preference could not be updated.");
      setValues((v) => ({ ...v, [channel]: optedIn }));
      setSaved("Your communication preference was saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Preference could not be updated.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Communication preferences</h2>
        <p className="mt-1 text-sm text-slate-600">Choose whether the school may send you non-emergency SMS and WhatsApp updates. Emergency notices may still be sent.</p>
      </div>
      {error ? <div role="alert" className="flex items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-800"><AlertCircle className="h-4 w-4" />{error}</div> : null}
      {saved ? <div role="status" className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" />{saved}</div> : null}
      {(["sms_dlt", "whatsapp"] as const).map((channel) => (
        <label key={channel} className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-4">
          <span>
            <span className="block font-medium text-slate-900">{channel === "sms_dlt" ? "TRAI DLT SMS" : "WhatsApp"}</span>
            <span className="text-sm text-slate-600">{values[channel] ? "Opted in to non-emergency school communications." : "Opted out of non-emergency school communications."}</span>
          </span>
          <input
            type="checkbox"
            checked={values[channel]}
            disabled={loading || saving !== null}
            onChange={(event) => void update(channel, event.target.checked)}
            aria-label={`Opt in to ${channel === "sms_dlt" ? "TRAI DLT SMS" : "WhatsApp"} communications`}
            className="h-5 w-5 accent-teal-700"
          />
        </label>
      ))}
    </section>
  );
}
