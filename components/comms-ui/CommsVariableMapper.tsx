import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { extractTemplateVariables } from "./format";
import type { CommsTemplateItem } from "./types";

export interface CommsVariableMapperProps {
  template: CommsTemplateItem;
  values: Record<string, string>;
  onChangeValue: (key: string, value: string) => void;
}

export function CommsVariableMapper({
  template,
  values,
  onChangeValue,
}: CommsVariableMapperProps) {
  const variables = extractTemplateVariables(template);

  if (variables.length === 0) {
    return (
      <div className="rounded-2xl border border-[#E1EAE6] bg-[#F5F8F7] p-4 text-xs text-[#64748B]">
        This approved template has no dynamic placeholders.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {variables.map((variable) => {
        const val = values[variable.key] ?? "";
        const isMissing = variable.required !== false && val.trim().length === 0;

        return (
          <div
            key={variable.key}
            className="rounded-2xl border border-[#E1EAE6] bg-white p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={`comms-var-${variable.key}`}
                className="text-xs font-bold text-[#202B45]"
              >
                {variable.label || variable.key}
              </label>

              <div className="flex items-center gap-2">
                <code className="rounded bg-[#E5F7F7] px-2 py-0.5 text-[11px] font-semibold text-[#0F746C]">
                  {variable.token}
                </code>
                {isMissing ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF2DA] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    <span>Required</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#DDF3E9] px-2 py-0.5 text-[10px] font-semibold text-[#087F63]">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    <span>Mapped</span>
                  </span>
                )}
              </div>
            </div>

            <input
              id={`comms-var-${variable.key}`}
              type="text"
              value={val}
              onChange={(e) => onChangeValue(variable.key, e.target.value)}
              placeholder={
                variable.exampleValue
                  ? `e.g. ${variable.exampleValue}`
                  : `Enter value for ${variable.token}`
              }
              className="mt-2 w-full rounded-xl border border-[#E1EAE6] bg-[#F5F8F7] px-3 py-2 text-xs text-[#202B45] focus:border-[#00A99D] focus:bg-white focus:outline-none"
            />
          </div>
        );
      })}
    </div>
  );
}
