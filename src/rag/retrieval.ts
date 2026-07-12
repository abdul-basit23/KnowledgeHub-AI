import { Chunk, Citation } from '../types';
import { getEmbedding, generateContentWithRetry, DEFAULT_MODEL } from './gemini';
import { cosineSimilarity } from './ingestion';
import { Type } from '@google/genai';

// Common English stop words to filter out before lexical indexing and scoring
const STOP_WORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any', 'are', "aren't", 'as', 'at',
  'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by', "can't", 'cannot', 'could',
  "couldn't", 'did', "didn't", 'do', 'does', "doesn't", 'doing', "don't", 'down', 'during', 'each', 'few', 'for',
  'from', 'further', 'had', "hadn't", 'has', "hasn't", 'have', "haven't", 'having', 'he', "he'd", "he'll", "he's",
  'her', 'here', "here's", 'hers', 'herself', 'him', 'himself', 'his', 'how', "how's", 'i', "i'd", "i'll", "i'm",
  "i've", 'if', 'in', 'into', 'is', "isn't", 'it', "it's", 'its', 'itself', "let's", 'me', 'more', 'most', "mustn't",
  'my', 'myself', 'no', 'nor', 'not', 'of', 'off', 'on', 'once', 'only', 'or', 'other', 'ought', 'our', 'ours',
  'ourselves', 'out', 'over', 'own', 'same', "shan't", 'she', "she'd", "she'll", "she's", 'should', "shouldn't",
  'so', 'some', 'such', 'than', 'that', "that's", 'the', 'their', 'theirs', 'them', 'themselves', 'then', 'there',
  "there's", 'these', 'they', "they'd", "they'll", "they're", "they've", 'this', 'those', 'through', 'to', 'too',
  'under', 'until', 'up', 'very', 'was', "wasn't", 'we', "we'd", "we'll", "we're", "we've", 'were', "weren't",
  'what', "what's", 'when', "when's", 'where', "where's", 'which', 'while', 'who', "who's", 'whom', 'why',
  "why's", 'with', "won't", 'would', "wouldn't", 'you', "you'd", "you'll", "you're", "you've", 'your', 'yours',
  'yourself', 'yourselves'
]);

/**
 * Tokenize string and remove English stop words & punctuation
 */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .filter(token => token.length > 1 && !STOP_WORDS.has(token));
}

/**
 * Computes BM25 Scores for a list of chunks given a set of search terms
 */
export function computeBM25Scores(
  chunks: Chunk[],
  queryTerms: string[],
  k1 = 1.2,
  b = 0.75
): Record<string, number> {
  const scores: Record<string, number> = {};
  const N = chunks.length;
  if (N === 0 || queryTerms.length === 0) {
    return scores;
  }

  // Pre-tokenize and calculate document lengths
  const tokenizedChunks = chunks.map(c => ({
    id: c.id,
    tokens: tokenize(c.text),
  }));

  const totalLength = tokenizedChunks.reduce((sum, c) => sum + c.tokens.length, 0);
  const avgdl = totalLength / N || 1;

  // Calculate doc frequency (DF) for each query term
  const df: Record<string, number> = {};
  for (const term of queryTerms) {
    df[term] = 0;
    for (const chunk of tokenizedChunks) {
      if (chunk.tokens.includes(term)) {
        df[term]++;
      }
    }
  }

  // Calculate IDF for each query term with BM25 smoothing
  const idf: Record<string, number> = {};
  for (const term of queryTerms) {
    const n = df[term] || 0;
    idf[term] = Math.max(0.0001, Math.log((N - n + 0.5) / (n + 0.5) + 1));
  }

  // Score each chunk
  for (const chunk of tokenizedChunks) {
    let score = 0;
    const docLen = chunk.tokens.length;

    // Term frequencies within this document
    const tf: Record<string, number> = {};
    for (const token of chunk.tokens) {
      tf[token] = (tf[token] || 0) + 1;
    }

    for (const term of queryTerms) {
      const f = tf[term] || 0;
      if (f > 0) {
        const numerator = f * (k1 + 1);
        const denominator = f + k1 * (1 - b + b * (docLen / avgdl));
        score += idf[term] * (numerator / denominator);
      }
    }

    scores[chunk.id] = score;
  }

  return scores;
}

interface HybridRetrievalParams {
  workspaceChunks: Chunk[];
  refinedQuery: string;
  expandedQuery?: string;
  keywords?: string[];
  alpha?: number; // Weight for vector search (0 to 1). Rest is lexical.
  similarityThreshold?: number;
  maxCandidates?: number;
}

/**
 * Executes a hybrid retrieval combining Semantic Vector Search and BM25 Lexical Search.
 * Merges results using dynamic min-max normalization and linear fusion.
 */
export async function performHybridSearch({
  workspaceChunks,
  refinedQuery,
  expandedQuery,
  keywords,
  alpha = 0.65, // Prefer semantic relevance but give keyword search strong signal
  similarityThreshold = 0.35, // Relax slightly for hybrid, reranker will prune
  maxCandidates = 12
}: HybridRetrievalParams): Promise<{ chunk: Chunk; hybridScore: number; vectorScore: number; lexicalScore: number }[]> {
  if (workspaceChunks.length === 0) {
    return [];
  }

  // 1. Semantic Search (Vector similarity)
  // Use the expanded query if available to enrich matching, otherwise refined query
  const queryToEmbed = expandedQuery || refinedQuery;
  const queryEmbedding = await getEmbedding(queryToEmbed);

  const vectorScores: Record<string, number> = {};
  for (const chunk of workspaceChunks) {
    if (chunk.embedding) {
      const sim = cosineSimilarity(queryEmbedding, chunk.embedding);
      // Cosine similarity lies in [-1, 1], map to [0, 1] for safety
      vectorScores[chunk.id] = Math.max(0, sim);
    } else {
      vectorScores[chunk.id] = 0;
    }
  }

  // 2. Lexical Search (BM25)
  // Tokenize the refined query, keywords and expanded query to gather all lexical search terms
  const searchTermsSet = new Set<string>();
  tokenize(refinedQuery).forEach(t => searchTermsSet.add(t));
  if (expandedQuery) {
    tokenize(expandedQuery).forEach(t => searchTermsSet.add(t));
  }
  if (keywords && keywords.length > 0) {
    keywords.forEach(kw => tokenize(kw).forEach(t => searchTermsSet.add(t)));
  }
  const searchTerms = Array.from(searchTermsSet);

  const lexicalScores = computeBM25Scores(workspaceChunks, searchTerms);

  // 3. Normalization & Fusion
  // To combine vector similarity and BM25 scores, we normalize BM25 scores to [0, 1]
  const maxLexicalScore = Math.max(...Object.values(lexicalScores), 0.0001);

  const scoredResults = workspaceChunks.map(chunk => {
    const rawVector = vectorScores[chunk.id] || 0;
    const rawLexical = lexicalScores[chunk.id] || 0;

    const normalizedLexical = rawLexical / maxLexicalScore;

    // Linear combination
    const hybridScore = (alpha * rawVector) + ((1 - alpha) * normalizedLexical);

    return {
      chunk,
      hybridScore,
      vectorScore: rawVector,
      lexicalScore: normalizedLexical
    };
  });

  // Filter by threshold and sort by hybrid score descending
  return scoredResults
    .filter(res => res.hybridScore >= similarityThreshold)
    .sort((a, b) => b.hybridScore - a.hybridScore)
    .slice(0, maxCandidates);
}

/**
 * Uses Gemini as an advanced high-precision Reranker.
 * Scores the candidate chunks directly on semantic alignment to the user query.
 */
export async function rerankChunks(
  query: string,
  candidates: { chunk: Chunk; hybridScore: number }[],
  targetTopK = 5,
  addLog: (agent: string, status: 'info' | 'success' | 'warning' | 'error', msg: string) => void
): Promise<Chunk[]> {
  if (candidates.length === 0) {
    return [];
  }

  addLog('Reranker Agent', 'info', `Sending ${candidates.length} hybrid search candidates to Gemini for cross-attention reranking...`);

  try {
    const rerankerPrompt = `
You are the Reranker Agent in a production RAG system.
Your goal is to evaluate the actual semantic relevance of the retrieved document chunks in relation to the User Search Query.
Return a relevance score from 0 to 10 for each chunk, based on how accurately it answers, matches, or provides helpful context for the query.
Be strict: if a chunk is off-topic, repeated, or contains random text that does not address the query, rate it very low (0-3).
If it provides direct, accurate, and contextually rich answers, rate it high (8-10).

User Search Query:
"${query}"

Retrieved Candidate Chunks:
${candidates.map((cand, idx) => `
[Chunk ID: ${cand.chunk.id}] (Source: ${cand.chunk.metadata.source})
Text:
${cand.chunk.text}
----------------------------------------`).join('\n')}

Return a valid JSON object matching this schema:
{
  "rerankedResults": [
    {
      "chunkId": "string",
      "relevanceScore": number (0 to 10 scale, decimals allowed),
      "reason": "string (one short sentence explaining the relevance)"
    }
  ]
}
`;

    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: rerankerPrompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            rerankedResults: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  chunkId: { type: Type.STRING },
                  relevanceScore: { type: Type.NUMBER },
                  reason: { type: Type.STRING }
                },
                required: ['chunkId', 'relevanceScore', 'reason']
              }
            }
          },
          required: ['rerankedResults']
        }
      }
    });

    if (response.text) {
      const parsed = JSON.parse(response.text.trim());
      const rerankedList = parsed.rerankedResults as Array<{ chunkId: string; relevanceScore: number; reason: string }>;
      
      // Create a map for fast lookup
      const scoresMap = new Map<string, number>();
      const reasonsMap = new Map<string, string>();
      for (const item of rerankedList) {
        scoresMap.set(item.chunkId, item.relevanceScore);
        reasonsMap.set(item.chunkId, item.reason);
      }

      // Re-score the candidates and sort
      const finalReranked = candidates
        .map(cand => {
          const lmlRelevance = scoresMap.get(cand.chunk.id) ?? 0;
          const reason = reasonsMap.get(cand.chunk.id) || 'No reason provided';
          
          // Use relevance score mapped to [0, 1] range
          const finalScore = lmlRelevance / 10;
          return {
            ...cand,
            finalScore,
            reason
          };
        })
        // Filter out those that are completely irrelevant according to Reranker (score < 4/10 or finalScore < 0.4)
        .filter(cand => cand.finalScore >= 0.4)
        .sort((a, b) => b.finalScore - a.finalScore);

      addLog(
        'Reranker Agent',
        finalReranked.length > 0 ? 'success' : 'warning',
        `Successfully reranked candidate chunks. Top relevance score: ${((finalReranked[0]?.finalScore || 0) * 10).toFixed(1)}/10. Filtered down to ${finalReranked.length} highly relevant chunks.`
      );

      // Return the top K sorted chunks
      return finalReranked.slice(0, targetTopK).map(res => res.chunk);
    }
  } catch (error) {
    addLog('Reranker Agent', 'error', `Cross-attention reranking failed: ${error instanceof Error ? error.message : String(error)}. Falling back to hybrid search ranking.`);
  }

  // Fallback to top hybrid candidates if reranking fails
  return candidates.slice(0, targetTopK).map(res => res.chunk);
}
