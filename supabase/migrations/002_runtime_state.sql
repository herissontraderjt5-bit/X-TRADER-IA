-- X-TRADER-IA: Persist MT5 runtime telemetry and symbol candles for serverless execution

CREATE TABLE IF NOT EXISTS public.mt5_runtime (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  account_json JSONB NOT NULL,
  entered_regions JSONB NOT NULL DEFAULT '[]'::jsonb,
  bridge_status TEXT NOT NULL DEFAULT 'NO_REQUEST_YET',
  bridge_note TEXT NOT NULL DEFAULT 'Nenhuma requisição do EA MT5 chegou a este servidor ainda.',
  last_bridge_attempt_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.symbol_candles (
  symbol TEXT PRIMARY KEY,
  candles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  confluence_json JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.mt5_runtime ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.symbol_candles ENABLE ROW LEVEL SECURITY;
