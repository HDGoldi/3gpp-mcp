-- OBS-01: Add max_score column to query_logs for threshold recalibration
ALTER TABLE query_logs ADD COLUMN IF NOT EXISTS max_score float;
