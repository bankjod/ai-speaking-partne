interface ChatMessage {
  role?: string;
  text?: string;
  content?: string;
}

interface ChatRequestBody {
  systemPrompt?: string;
  history?: ChatMessage[];
  userMessage?: string;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body: ChatRequestBody = req.body || {};
  const systemPrompt = String(body.systemPrompt || '');
  const history = Array.isArray(body.history) ? body.history : [];
  const userMessage = String(body.userMessage || '').trim();

  if (!userMessage) {
    return res.status(400).json({ error: 'userMessage is required' });
  }

  // Utama: Gemini (mendukung 1 key atau banyak key dipisah koma di GEMINI_API_KEY)
  const rawGeminiKeys =
    process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '';
  const geminiKeys = rawGeminiKeys
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  const geminiModel = (
    process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
  ).trim();

  // Cadangan: Groq
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  const groqModel = (
    process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'
  ).trim();

  // ==================== 1. UTAMA: GEMINI ====================
  if (geminiKeys.length > 0) {
    const startIdx = Math.floor(Math.random() * geminiKeys.length);

    const contents = history.map((m) => ({
      role: m.role === 'model' || m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(m.text ?? m.content ?? '') }],
    }));

    if (!contents.length || contents[contents.length - 1].role !== 'user') {
      contents.push({ role: 'user', parts: [{ text: userMessage }] });
    }

    for (let i = 0; i < geminiKeys.length; i++) {
      const apiKey = geminiKeys[(startIdx + i) % geminiKeys.length];
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const gRes = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: systemPrompt
              ? { parts: [{ text: systemPrompt }] }
              : undefined,
            contents,
            generationConfig: {
              temperature: 0.7,
              maxOutputTokens: 200,
            },
          }),
        });

        if (gRes.ok) {
          const data = await gRes.json();
          const reply =
            data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (reply) {
            return res.status(200).json({ reply, provider: 'gemini' });
          }
        }
      } catch (err: any) {
        console.warn(
          `Gemini key index ${(startIdx + i) % geminiKeys.length} gagal:`,
          err?.message || err
        );
      }
    }
  }

  // ==================== 2. CADANGAN: GROQ (FALLBACK) ====================
  if (groqKey) {
    try {
      const messages: Array<{ role: string; content: string }> = [];
      if (systemPrompt) {
        messages.push({ role: 'system', content: systemPrompt });
      }

      for (const m of history) {
        const role =
          m.role === 'model' || m.role === 'assistant' ? 'assistant' : 'user';
        messages.push({
          role,
          content: String(m.text ?? m.content ?? ''),
        });
      }

      if (
        !messages.length ||
        messages[messages.length - 1].role !== 'user'
      ) {
        messages.push({ role: 'user', content: userMessage });
      }

      const groqRes = await fetch(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${groqKey}`,
          },
          body: JSON.stringify({
            model: groqModel,
            messages,
            temperature: 0.7,
            max_tokens: 200,
          }),
        }
      );

      if (groqRes.ok) {
        const gData = await groqRes.json();
        const reply = gData?.choices?.[0]?.message?.content?.trim();
        if (reply) {
          return res.status(200).json({ reply, provider: 'groq' });
        }
      }
    } catch (err: any) {
      console.warn('Groq fallback gagal:', err?.message || err);
    }
  }

  return res.status(502).json({
    error: 'Semua API (Gemini & Groq) sedang tidak merespons. Coba lagi sebentar.',
  });
}
