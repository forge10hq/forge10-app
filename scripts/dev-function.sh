#!/bin/zsh
# Local dev: serve ONE Edge Function with Deno against the local Supabase stack, for when Docker Desktop
# cannot mount this folder (macOS blocks ~/Desktop) and `supabase start` runs without the edge runtime.
#   scripts/dev-function.sh interview 8789     then set NEXT_PUBLIC_FUNCTIONS_URL=http://127.0.0.1:8789
# Secrets come from supabase/functions/.env (gitignored); local keys from `supabase status`. Nothing is printed.
set -e
cd "$(dirname "$0")/.."
NAME=${1:?usage: scripts/dev-function.sh <function> [port]}
PORT=${2:-8787}
eval "$(npx supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY|PUBLISHABLE_KEY|SECRET_KEY)=' | sed 's/^/export /')"
set -a
source supabase/functions/.env
set +a
export SUPABASE_URL=$API_URL SUPABASE_ANON_KEY=$ANON_KEY SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY \
  SUPABASE_PUBLISHABLE_KEY=$PUBLISHABLE_KEY SUPABASE_SECRET_KEY=$SECRET_KEY
cd supabase/functions/$NAME
exec deno serve --port $PORT --allow-net --allow-env --allow-read --config deno.json index.ts
