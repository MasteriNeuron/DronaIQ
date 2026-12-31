"use client";

import { formatReportCell, type ReportResult } from "../_lib/api";

export function ReportResultTable({
  result,
  onExportCsv,
  onExportXlsx,
  exporting,
}: {
  result: ReportResult;
  onExportCsv?: () => void;
  onExportXlsx?: () => void;
  exporting?: boolean;
}) {
  const meta = result.meta ?? {};
  const suppressedRows = Number(meta.suppressed_rows ?? 0);
  const campusFiltered = Boolean(meta.campus_filter_applied);
  const minGroupSize = meta.min_group_size != null ? String(meta.min_group_size) : null;
  const generatedAt = typeof meta.generated_at === "string" ? meta.generated_at : null;

  return (
    <section className="an-card" aria-labelledby="an-result-heading">
      <div className="an-card-head">
        <div>
          <h3 id="an-result-heading" className="an-card-title">
            {result.label || result.report}
          </h3>
          <p className="an-card-sub">
            Key <span className="an-mono">{result.report}</span>
            {generatedAt ? ` · Generated ${generatedAt}` : ""}
            {minGroupSize ? ` · Min group size ${minGroupSize}` : ""}
          </p>
        </div>
        {(onExportCsv || onExportXlsx) && (
          <div className="an-actions">
            {onExportCsv && (
              <button
                type="button"
                className="an-btn an-btn-secondary"
                disabled={exporting}
                onClick={onExportCsv}
              >
                Export CSV
              </button>
            )}
            {onExportXlsx && (
              <button
                type="button"
                className="an-btn an-btn-secondary"
                disabled={exporting}
                onClick={onExportXlsx}
              >
                Export XLSX
              </button>
            )}
          </div>
        )}
      </div>

      {campusFiltered && (
        <div className="an-banner an-banner-info">
          Campus scope active: results cover only the campuses assigned to your account.
        </div>
      )}
      {suppressedRows > 0 && (
        <div className="an-banner an-banner-warn">
          {suppressedRows} row(s) withheld to protect small cohorts below the minimum group size.
          Withheld cells are never substituted with zero.
        </div>
      )}

      {result.rows.length === 0 ? (
        <div className="an-empty">No rows returned for this filter selection.</div>
      ) : (
        <div className="an-table-wrap">
          <table className="an-table">
            <thead>
              <tr>
                {result.columns.map((c) => (
                  <th key={c.key}>{c.type === "money" ? `${c.label} (INR)` : c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, idx) => (
                <tr key={idx}>
                  {result.columns.map((col) => {
                    const formatted = formatReportCell(col, row);
                    return (
                      <td key={col.key}>
                        {formatted.withheld ? (
                          <span className="an-badge an-badge-withheld">withheld</span>
                        ) : (
                          formatted.text
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
