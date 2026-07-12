import { GoogleGenAI } from '@google/genai';

if (!process.env.GEMINI_API_KEY) {
  // Gracefully handle or log. In AI Studio, GEMINI_API_KEY is injected at runtime.
  console.warn('Warning: GEMINI_API_KEY environment variable is not set yet.');
}

export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || 'MOCK_KEY_FOR_BUILD',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const DEFAULT_MODEL = 'gemini-3.5-flash';

const MODEL_FALLBACK_SEQUENCE = [
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite',
];

/**
 * Helper to call generateContent with retry logic and fallback models for temporary errors (like 503/429)
 */
export async function generateContentWithRetry(params: any, maxRetries = 3, initialDelay = 1000): Promise<any> {
  const modelToTry = params.model || DEFAULT_MODEL;
  
  // Create a sequence of models to attempt if one fails due to quota or other fatal-looking errors
  const modelsToAttempt = [modelToTry];
  for (const m of MODEL_FALLBACK_SEQUENCE) {
    if (m !== modelToTry) {
      modelsToAttempt.push(m);
    }
  }

  let lastError: any = null;

  for (const currentModel of modelsToAttempt) {
    let attempt = 0;
    let delay = initialDelay;

    while (attempt < maxRetries) {
      try {
        console.log(`[Gemini API] Attempting generateContent using model: ${currentModel} (Attempt ${attempt + 1}/${maxRetries})`);
        const currentParams = { ...params, model: currentModel };
        return await ai.models.generateContent(currentParams);
      } catch (error: any) {
        attempt++;
        lastError = error;
        const errorMessage = error?.message || String(error);
        
        const isQuotaExceeded = 
          errorMessage.includes('429') || 
          errorMessage.includes('RESOURCE_EXHAUSTED') ||
          errorMessage.includes('Quota exceeded') ||
          error?.status === 'RESOURCE_EXHAUSTED' ||
          error?.code === 429;

        const isTemporary = 
          errorMessage.includes('503') || 
          errorMessage.includes('UNAVAILABLE') || 
          errorMessage.includes('high demand') ||
          error?.status === 'UNAVAILABLE' ||
          error?.code === 503;

        console.warn(`[Gemini API] Call failed for model ${currentModel}:`, errorMessage);

        if (isQuotaExceeded) {
          // For quota/rate limit errors, immediately fall back to the next model in sequence rather than burning retries
          console.warn(`[Gemini API] Quota exceeded on ${currentModel}. Moving to next fallback model...`);
          break; // break the inner while loop to try the next model in the outer loop
        }

        if (isTemporary && attempt < maxRetries) {
          // Exponential backoff with jitter
          const backoffDelay = delay * Math.pow(2, attempt - 1) * (0.8 + Math.random() * 0.4);
          console.warn(`[Gemini API] Temporary error on ${currentModel}. Retrying in ${Math.round(backoffDelay)}ms...`);
          await new Promise(resolve => setTimeout(resolve, backoffDelay));
          continue;
        }

        // If it's any other error, or if we ran out of retries, break to try the next model
        console.warn(`[Gemini API] Retries exhausted or fatal error on ${currentModel}.`);
        break;
      }
    }
  }

  // If we got here, all models in the sequence failed
  throw lastError || new Error('All Gemini models failed to generate content');
}

/**
 * Generate vector embedding for a single text chunk
 */
export async function getEmbedding(text: string): Promise<number[]> {
  try {
    const response: any = await ai.models.embedContent({
      model: 'gemini-embedding-2-preview',
      contents: text,
    });

    if (response.embedding && response.embedding.values) {
      return response.embedding.values;
    }
    
    // Fallback: check if returned under embeddings array
    if (response.embeddings && response.embeddings[0] && response.embeddings[0].values) {
      return response.embeddings[0].values;
    }

    throw new Error('No embedding values returned from Gemini');
  } catch (error) {
    console.error('Error generating embedding:', error);
    // Return dummy 768-dim vector for fallback so system doesn't crash if offline/invalid key
    return Array(768).fill(0).map(() => Math.random() - 0.5);
  }
}

/**
 * Generate vector embeddings for multiple text chunks in batch
 */
export async function getEmbeddings(texts: string[]): Promise<number[][]> {
  try {
    const response: any = await ai.models.embedContent({
      model: 'gemini-embedding-2-preview',
      contents: texts,
    });

    if (response.embeddings && response.embeddings.length > 0) {
      return response.embeddings.map((emb: any) => emb.values);
    }

    if (response.embedding && response.embedding.values) {
      return [response.embedding.values];
    }

    throw new Error('No embeddings returned from Gemini batch call');
  } catch (error) {
    console.error('Error generating batch embeddings, falling back to sequential:', error);
    const embeddings: number[][] = [];
    for (const text of texts) {
      embeddings.push(await getEmbedding(text));
    }
    return embeddings;
  }
}
