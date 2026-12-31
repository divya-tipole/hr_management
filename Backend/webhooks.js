// Sends HR events to an n8n Webhook node. Failures are logged and never block the HR action.
export function createNotifier({
  url = process.env.N8N_WEBHOOK_URL,
  secret = process.env.N8N_WEBHOOK_SECRET,
} = {}) {
  return (event, data) => {
    if (!url) return;
    const headers = { 'Content-Type': 'application/json' };
    if (secret) headers['X-Webhook-Secret'] = secret;
    fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ event, occurred_at: new Date().toISOString(), data }),
      signal: AbortSignal.timeout(5000),
    })
      .then((response) => {
        if (!response.ok) console.error(`n8n webhook for ${event} returned ${response.status}.`);
      })
      .catch((error) => console.error(`n8n webhook for ${event} failed:`, error.message));
  };
}
