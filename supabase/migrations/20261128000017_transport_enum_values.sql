-- DronaIQ Phase 5 / 017 — New transport document types. Kept in its own migration: a new enum value cannot be used in the transaction that adds it.
alter type public.transport_doc_type add value if not exists 'ais140_gps';
alter type public.transport_doc_type add value if not exists 'speed_governor';
alter type public.transport_doc_type add value if not exists 'police_verification';
alter type public.transport_doc_type add value if not exists 'medical_fitness';
