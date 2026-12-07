/** Resume la conversación para que Aarom sepa qué ofrecer antes de escribir.
 * Si no hay clave o la IA tarda, devuelve '' y el aviso llega igual con la conversación. */
export async function summarizeLead(transcript: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key || !transcript.trim()) return '';
  const model = process.env.GEMINI_MODEL || 'gemini-flash-lite-latest';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text:
                'Resume para un vendedor la conversación entre un cliente potencial y el asistente de la web de Aarom (desarrollador web en Lima). ' +
                'Responde en español, en 4 líneas exactas con este formato y sin inventar nada que el cliente no haya dicho:\n' +
                'Rubro: ...\nNecesita: ...\nServicio sugerido: ...\nInterés: alto | medio | bajo, y por qué en pocas palabras.\n' +
                'Si un dato no aparece, escribe "no lo dijo".',
            },
          ],
        },
        contents: [{ role: 'user', parts: [{ text: transcript.slice(0, 6000) }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 200 },
      }),
    });
    if (!response.ok) return '';
    const data = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    return (data.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? '').join('').trim().slice(0, 800);
  } catch {
    return '';
  } finally {
    clearTimeout(timeout);
  }
}
