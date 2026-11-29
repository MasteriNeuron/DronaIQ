import {
  formatIstDate,
  formatIstDateTime,
  getIstTodayYmd,
} from "@/lib/portal/format";
import type {
  CommsChannel,
  CommsTemplateItem,
  CommsTemplateVariableDef,
} from "./types";

export { formatIstDate, formatIstDateTime, getIstTodayYmd };

/**
 * Extracts placeholders strictly matching the channel's template syntax:
 * - TRAI DLT SMS: `{#var#}` tokens indexed sequentially (`var_1`, `var_2`, ...)
 * - WhatsApp: `{{1}}`, `{{2}}`, ... or named `{{variable}}`
 * Uses explicit `template.variables` definitions when supplied.
 */
export function extractTemplateVariables(
  template: CommsTemplateItem
): CommsTemplateVariableDef[] {
  if (template.variables && template.variables.length > 0) {
    return [...template.variables];
  }

  const out: CommsTemplateVariableDef[] = [];
  if (template.channel === "sms") {
    const matches = template.body.match(/\{#var#\}/gi) ?? [];
    matches.forEach((token, idx) => {
      out.push({
        key: `var_${idx + 1}`,
        token,
        label: `Variable #${idx + 1} ({#var#})`,
        required: true,
      });
    });
    return out;
  }

  const regex = /\{\{([a-zA-Z0-9_]+)\}\}/g;
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = regex.exec(template.body)) !== null) {
    const inner = match[1] ?? "";
    if (!inner || seen.has(inner)) continue;
    seen.add(inner);
    out.push({
      key: inner,
      token: match[0],
      label: `Parameter ${match[0]}`,
      required: true,
    });
  }
  return out;
}

/**
 * Renders preview text without inventing values for missing variables.
 */
export function renderTemplateBody(
  template: CommsTemplateItem,
  values: Record<string, string>
): { rendered: string; missingKeys: string[] } {
  const vars = extractTemplateVariables(template);
  const missingKeys: string[] = [];

  if (template.channel === "sms") {
    let idx = 0;
    const rendered = template.body.replace(/\{#var#\}/gi, (token) => {
      const def = vars[idx];
      const key = def?.key ?? `var_${idx + 1}`;
      idx += 1;
      const val = values[key]?.trim();
      if (!val) {
        if (!missingKeys.includes(key)) missingKeys.push(key);
        return `[Missing ${def?.label ?? token}]`;
      }
      return val;
    });
    return { rendered, missingKeys };
  }

  const rendered = template.body.replace(
    /\{\{([a-zA-Z0-9_]+)\}\}/g,
    (token, inner: string) => {
      const val = values[inner]?.trim();
      if (!val) {
        if (!missingKeys.includes(inner)) missingKeys.push(inner);
        return `[Missing ${token}]`;
      }
      return val;
    }
  );
  return { rendered, missingKeys };
}

/**
 * Local character & encoding estimate for SMS ONLY.
 * Never claims exact billing count without aggregator verification.
 */
export function estimateSmsSegments(
  text: string,
  channel: CommsChannel
): {
  applicable: boolean;
  chars: number;
  encoding: "GSM-7" | "Unicode (UCS-2)";
  estimatedSegments: number;
} {
  if (channel !== "sms") {
    return {
      applicable: false,
      chars: text.length,
      encoding: "GSM-7",
      estimatedSegments: 0,
    };
  }

  const gsmBasicAndExt =
    /^[\n\r\t @£$¥èéùìòÇ\fØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\\[~\]|€]*$/;
  const isGsm = gsmBasicAndExt.test(text);
  const chars = text.length;
  if (chars === 0) {
    return {
      applicable: true,
      chars: 0,
      encoding: isGsm ? "GSM-7" : "Unicode (UCS-2)",
      estimatedSegments: 0,
    };
  }

  const singleLimit = isGsm ? 160 : 70;
  const multiLimit = isGsm ? 153 : 67;
  const estimatedSegments =
    chars <= singleLimit ? 1 : Math.ceil(chars / multiLimit);

  return {
    applicable: true,
    chars,
    encoding: isGsm ? "GSM-7" : "Unicode (UCS-2)",
    estimatedSegments,
  };
}
