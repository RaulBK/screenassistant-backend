import express from 'express';
import cors from 'cors';
import fetch from 'node-fetch';

const app = express();
const PORT = process.env.PORT || 3000;

// ─── CORS ─────────────────────────────────────────────────────────────────────
// Allow your Netlify domain + local dev
const allowedOrigins = [
  process.env.FRONTEND_URL,        // e.g. https://bankinter-agent.netlify.app
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  'http://localhost:3001',
].filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    // Allow requests with no origin (e.g. same-origin, Postman)
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error(`CORS: origin ${origin} not allowed`));
  }
}));

app.use(express.json({ limit: '10mb' })); // screenshots can be large

// ─── HEALTH CHECK ─────────────────────────────────────────────────────────────
app.get('/health', (_, res) => res.json({ ok: true }));

app.get('/debug', (_, res) => {
  res.json({
    frontend_url: process.env.FRONTEND_URL,
    agent_id_raw: process.env.ELEVENLABS_AGENT_ID,
    agent_id_length: process.env.ELEVENLABS_AGENT_ID?.length,
    eleven_key: process.env.ELEVENLABS_API_KEY ? 'set' : 'missing',
    anthropic_key: process.env.ANTHROPIC_API_KEY ? 'set' : 'missing',
  });
});


// ─── ELEVENLABS: get signed URL ───────────────────────────────────────────────
// Frontend calls this to open a WebSocket without exposing Agent ID or API key
app.get('/api/elevenlabs/signed-url', async (req, res) => {
  const agentId  = process.env.ELEVENLABS_AGENT_ID;
  const apiKey   = process.env.ELEVENLABS_API_KEY;

  if (!agentId || !apiKey) {
    return res.status(500).json({ error: 'ElevenLabs env vars not configured' });
  }

  try {
    const r = await fetch(
      `https://api.elevenlabs.io/v1/convai/conversation/get_signed_url?agent_id=${agentId}`,
      { headers: { 'xi-api-key': apiKey } }
    );

    if (!r.ok) {
      const text = await r.text();
      return res.status(r.status).json({ error: text });
    }

    const data = await r.json();
    res.json({ signed_url: data.signed_url });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── ANTHROPIC VISION: analyze screenshot ─────────────────────────────────────
// Body: { image: "<base64 jpeg>", question?: "..." }
app.post('/api/vision/analyze', async (req, res) => {
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    return res.status(500).json({ error: 'Anthropic API key not configured' });
  }

  const { image, question } = req.body;

  if (!image) {
    return res.status(400).json({ error: 'Missing image field (base64 jpeg)' });
  }

  const prompt = question ||
    'Describe brevemente qué pantalla está viendo el gestor: qué sección de Engloba es, qué botones o opciones son visibles, y si hay algún mensaje, error o aviso importante. Sé conciso y preciso, máximo 3 frases.';

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 300,
        messages: [{
          role: 'user',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/jpeg', data: image }
            },
            { type: 'text', text: prompt }
          ]
        }]
      })
    });

    if (!r.ok) {
      const text = await r.text();
      return res.status(r.status).json({ error: text });
    }

    const data = await r.json();
    const analysis = data.content?.[0]?.text || 'Sin análisis disponible.';
    res.json({ analysis });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── START ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`Bankinter Agent backend running on port ${PORT}`);
});
