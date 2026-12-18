// api/chat.ts
import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { systemPrompt, history = [], userMessage } = req.body || {};
  if (!userMessage) {
    return res.status(400).json({ error: 'userMessage wajib diisi' });
  }

  // Ambil 6 pesan terakhir agar hemat token & respon cepat
  const recentHistory = Array.isArray(history) ? history.slice(-6) : [];
  const defaultSystemPrompt =
    systemPrompt ||
    'You are a friendly English speaking partner. Reply naturally in 1-2 short sentences.';

  // 1. UTAMA: Groq (dukung rotasi beberapa key dipisah koma)
  const groqKeys = (process.env.GROQ_API_KEY || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  if (groqKeys.length > 0) {
    const key = groqKeys[Math.floor(Math.random() * groqKeys.length)];
    const groqModel = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

    try {
      const messages = [
        { role: 'system', content: defaultSystemPrompt },
        ...recentHistory.map((m: { role: string; text: string }) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: m.text,
        })),
        { role: 'user', content: userMessage },
      ];

      const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: groqModel,
          messages,
          max_tokens: 120,
          temperature: 0.7,
        }),
      });

      if (groqRes.ok) {
        const data = await groqRes.json();
        const reply =
          data?.choices?.[0]?.message?.content?.trim() ||
          'Got it! Tell me more about that.';
        return res.status(200).json({ reply, provider: 'groq' });
      }
    } catch (err) {
      console.error('Groq error, fallback ke Gemini:', err);
    }
  }

  // 2. CADANGAN (Fallback): Gemini (dukung rotasi beberapa key dipisah koma)
  const geminiKeys = (process.env.GEMINI_API_KEY || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  if (geminiKeys.length > 0) {
    const key = geminiKeys[Math.floor(Math.random() * geminiKeys.length)];
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

    try {
      const contents = [
        ...recentHistory.map((m: { role: string; text: string }) => ({
          role: m.role === 'user' ? 'user' : 'model',
          parts: [{ text: m.text }],
        })),
        { role: 'user', parts: [{ text: userMessage }] },
      ];

      const geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: defaultSystemPrompt }] },
            contents,
            generationConfig: {
              temperature: 0.7,
              maxOutputTokens: 120,
            },
          }),
        }
      );

      if (geminiRes.ok) {
        const data = await geminiRes.json();
        const reply =
          data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
          "That's interesting! Could you tell me a bit more?";
        return res.status(200).json({ reply, provider: 'gemini' });
      }
    } catch (err) {
      console.error('Gemini error:', err);
    }
  }

  return res.status(503).json({
    error: 'API AI sedang sibuk. Coba beberapa saat lagi.',
  });
}
