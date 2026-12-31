-- Report functions that write an audit row were declared STABLE. PostgREST runs a STABLE function in a read-only
-- transaction, so the audit insert failed with SQLSTATE 25006 and every report call returned 500.
-- Making them VOLATILE (the default) lets the audit row be written. Nothing else changes.
alter function public.caf_report_v1(uuid, uuid, text, uuid, date, date, text) volatile;
alter function public.alu_report_v1(uuid, uuid, text, jsonb) volatile;
