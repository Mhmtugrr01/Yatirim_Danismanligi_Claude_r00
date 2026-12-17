import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';

const FALLBACK_MODELS = ['gemini-3.7-flash', 'gemini-3.1-flash-lite'];

  // In-memory cache for generated briefings to preserve API quota
  const promptCache = new Map<string, { data: any; expiresAt: number }>();
  
  // Simple fast string hash function
  const cyrb53 = (str: string, seed = 0) => {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for(let i = 0, ch; i < str.length; i++) {
        ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1  = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
    h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2  = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
    h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  };
  
  export function getGenAI(): GoogleGenAI | null {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return null;
    return new GoogleGenAI({ apiKey });
  }

  /**
   * Faz 0.7: LLM Çıktı Doğrulama ve Zarif Bozulma Modülü
   * Verilen Zod şemasını kullanarak LLM'den yanıt alır,
   * model aşırı yüklenmesi (503) veya hız sınırı (429) durumunda otomatik model fallback
   * ve üstel gecikme (exponential backoff) uygular.
   */
  export async function generateWithRetry<T>(
    ai: GoogleGenAI,
    prompt: string,
    schema: z.ZodSchema<T>,
    modelName: string = 'gemini-3.7-flash',
    maxRetries: number = 2
  ): Promise<T> {
    const promptHash = cyrb53(prompt).toString(16);
    const cacheKey = `${modelName}:${promptHash}`;
  const cached = promptCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data as T;
  }

  let attempt = 0;
  let lastError = '';
  let currentModel = modelName;

  while (attempt < maxRetries) {
    try {
      const fullPrompt = attempt === 0 
        ? `${prompt}\n\nLütfen yalnızca geçerli ve parse edilebilir bir JSON objesi döndür.` 
        : `${prompt}\n\nÖnceki denemede şu hata oluştu:\n${lastError}\nLütfen hatayı düzeltip yalnızca geçerli bir JSON objesi döndür.`;

      const response = await ai.models.generateContent({
        model: currentModel,
        contents: fullPrompt,
        config: {
          responseMimeType: 'application/json'
        }
      });

      let text = response.text || '';
      // Temizleme: Eğer markdown code block varsa ayıkla
      text = text.replace(/```json/g, '').replace(/```/g, '').trim();

      const parsedJson = JSON.parse(text);
      const validatedData = schema.parse(parsedJson); // Throw ZodError if invalid
      
      // Cache valid result for 15 minutes
      promptCache.set(cacheKey, { data: validatedData, expiresAt: Date.now() + 15 * 60 * 1000 });
      return validatedData;
    } catch (err: any) {
      attempt++;
      lastError = err.message || JSON.stringify(err);
      
      // If error is 503 (Overloaded), 429 (Rate limit/Quota), 404 (Model not found)
      const isRecoverable = lastError.includes('503') || lastError.includes('429') || lastError.includes('404') || lastError.includes('UNAVAILABLE') || lastError.includes('RESOURCE_EXHAUSTED');
      if (isRecoverable) {
        const nextModelIdx = (FALLBACK_MODELS.indexOf(currentModel) + 1) % FALLBACK_MODELS.length;
        currentModel = FALLBACK_MODELS[nextModelIdx];
      }

      if (attempt < maxRetries) {
        const delayMs = 400 * attempt;
        await new Promise(r => setTimeout(r, delayMs));
      } else {
        throw new Error(`[Zod Validator] LLM çıktısı doğrulanamadı (${currentModel}): ${lastError}`);
      }
    }
  }

  throw new Error('Beklenmeyen doğrulama hatası');
}


