-- TRACE — Incremental Migration 003: Allow 'supabase' in item_images.storage_provider
-- Safe and idempotent to run in Supabase SQL Editor on an existing trace-ai database.
-- Does not drop tables or alter existing rows.

ALTER TABLE public.item_images
  DROP CONSTRAINT IF EXISTS item_images_storage_provider_check;

ALTER TABLE public.item_images
  ADD CONSTRAINT item_images_storage_provider_check
  CHECK (storage_provider IN ('supabase', 'gcs', 'local'));
