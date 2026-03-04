#!/usr/bin/env bash
# ============================================================================
# LOCAL WEBHOOK TESTING — ngrok + Tap Payments
#
# This script exposes your local Node.js server so that Tap Payments
# can send webhook events to your development machine.
# ============================================================================

set -euo pipefail

PORT="${PORT:-3000}"

echo "════════════════════════════════════════════════════════════"
echo "  Local Webhook Testing Setup"
echo "════════════════════════════════════════════════════════════"
echo ""

# ── Step 1: Check dependencies ──────────────────────────────────────────────
if ! command -v ngrok &> /dev/null; then
    echo "❌ ngrok is not installed."
    echo ""
    echo "Install it with one of these methods:"
    echo ""
    echo "  # Snap (Debian/Ubuntu):"
    echo "  sudo snap install ngrok"
    echo ""
    echo "  # Direct download:"
    echo "  curl -sSL https://ngrok-agent.s3.amazonaws.com/ngrok-v3-stable-linux-amd64.tgz | sudo tar xzf - -C /usr/local/bin"
    echo ""
    echo "  # Then authenticate:"
    echo "  ngrok config add-authtoken YOUR_NGROK_AUTH_TOKEN"
    echo ""
    exit 1
fi

echo "✓ ngrok found"
echo ""

# ── Step 2: Start ngrok ─────────────────────────────────────────────────────
echo "Starting ngrok tunnel to localhost:${PORT}..."
echo ""

ngrok http "${PORT}" --log=stdout &
NGROK_PID=$!

# Wait for ngrok to start
sleep 3

# ── Step 3: Get the public URL ──────────────────────────────────────────────
NGROK_URL=$(curl -s http://127.0.0.1:4040/api/tunnels | grep -o '"public_url":"https://[^"]*' | head -1 | cut -d'"' -f4)

if [ -z "$NGROK_URL" ]; then
    echo "❌ Failed to get ngrok URL. Is ngrok running?"
    kill $NGROK_PID 2>/dev/null || true
    exit 1
fi

WEBHOOK_URL="${NGROK_URL}/api/billing/webhook"

echo "════════════════════════════════════════════════════════════"
echo "  ✓ ngrok tunnel is active!"
echo ""
echo "  Public URL  : ${NGROK_URL}"
echo "  Webhook URL : ${WEBHOOK_URL}"
echo "  Inspector   : http://127.0.0.1:4040"
echo ""
echo "  Next steps:"
echo "  1. Update your .env file:"
echo "     WEBHOOK_URL=${WEBHOOK_URL}"
echo ""
echo "  2. Start your server in another terminal:"
echo "     npm run dev"
echo ""
echo "  3. Test the billing flow — Tap Payments will POST to:"
echo "     ${WEBHOOK_URL}"
echo ""
echo "  4. Monitor webhooks in the ngrok inspector:"
echo "     http://127.0.0.1:4040"
echo ""
echo "  Press Ctrl+C to stop the tunnel."
echo "════════════════════════════════════════════════════════════"

# Wait for user to stop
trap "kill $NGROK_PID 2>/dev/null; echo ''; echo 'Tunnel closed.'; exit 0" SIGINT SIGTERM
wait $NGROK_PID
