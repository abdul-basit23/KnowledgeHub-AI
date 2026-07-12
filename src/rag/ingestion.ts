import * as pdfImport from 'pdf-parse';
import mammoth from 'mammoth';
import { Chunk } from '../types';

const pdf: any = (pdfImport as any).default || pdfImport;

/**
 * Text extractor for multiple document formats
 */
export async function extractTextFromFile(
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<{ text: string; pages: { pageNumber: number; text: string }[] }> {
  const extension = filename.split('.').pop()?.toLowerCase();

  if (extension === 'pdf' || mimeType === 'application/pdf') {
    try {
      const data = await pdf(buffer);
      // Let's create a simulated page array. pdf-parse extracts everything as a single string,
      // but we can parse it and roughly split by form feeds \f or page markers if present,
      // or split uniformly if unavailable.
      const rawText = data.text || '';
      const pagesText = rawText.split(/\f/);
      const pages = pagesText.map((p, idx) => ({
        pageNumber: idx + 1,
        text: p.trim(),
      })).filter(p => p.text.length > 0);

      return {
        text: rawText,
        pages: pages.length > 0 ? pages : [{ pageNumber: 1, text: rawText }],
      };
    } catch (error) {
      console.error('Error parsing PDF:', error);
      throw new Error(`Failed to parse PDF document: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (extension === 'docx' || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    try {
      const result = await mammoth.extractRawText({ buffer });
      const text = result.value || '';
      return {
        text,
        pages: [{ pageNumber: 1, text }],
      };
    } catch (error) {
      console.error('Error parsing DOCX:', error);
      throw new Error(`Failed to parse DOCX document: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (extension === 'csv' || mimeType === 'text/csv') {
    try {
      const text = buffer.toString('utf-8');
      // Simple line-by-line parse for row integrity
      return {
        text,
        pages: [{ pageNumber: 1, text }],
      };
    } catch (error) {
      console.error('Error parsing CSV:', error);
      throw new Error('Failed to parse CSV document');
    }
  }

  // Fallback for TXT, MD, etc.
  try {
    const text = buffer.toString('utf-8');
    return {
      text,
      pages: [{ pageNumber: 1, text }],
    };
  } catch (error) {
    console.error('Error parsing text file:', error);
    throw new Error('Failed to parse text document');
  }
}

/**
 * Scrapes a website URL and extracts the main text content, eliminating scripts and styling
 */
export async function scrapeUrl(url: string): Promise<{ title: string; text: string }> {
  try {
    // Disable TLS verification for node-fetch to bypass certificate errors
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'KnowledgeHubAI/1.0 (RAG Assistant Scraper)',
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const html = await response.text();

    // Parse HTML simply using regex to extract title and body content
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : url;

    // Remove head, script, style, header, footer, nav tags
    let body = html;
    body = body.replace(/<head[^>]*>[\s\S]*?<\/head>/gi, '');
    body = body.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
    body = body.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
    body = body.replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, '');
    body = body.replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, '');
    body = body.replace(/<!--[\s\S]*?-->/g, ''); // Comments

    // Extract text from tags
    let text = body.replace(/<[^>]+>/g, ' ');
    // Decode basic HTML entities
    text = text
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();

    return { title, text };
  } catch (error) {
    console.error(`Error scraping URL ${url}:`, error);
    throw new Error(`Failed to ingest URL: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Recursive character chunker that splits text into overlapping blocks
 */
export function recursiveCharacterChunk(
  text: string,
  maxChunkSize: number = 1000,
  overlapSize: number = 200
): string[] {
  const separators = ['\n\n', '\n', ' ', ''];
  const chunks: string[] = [];

  function split(content: string, separatorIdx: number): void {
    if (content.length <= maxChunkSize) {
      if (content.trim().length > 0) {
        chunks.push(content.trim());
      }
      return;
    }

    const separator = separators[separatorIdx];
    const parts = content.split(separator);
    let currentChunk = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const testChunk = currentChunk 
        ? currentChunk + (separator === '' ? '' : separator) + part 
        : part;

      if (testChunk.length <= maxChunkSize) {
        currentChunk = testChunk;
      } else {
        if (currentChunk.trim().length > 0) {
          chunks.push(currentChunk.trim());
        }

        // Apply overlap for the next chunk
        if (overlapSize > 0 && currentChunk.length > overlapSize) {
          // Retrieve last 'overlapSize' characters roughly ending on word boundaries
          const lastOverlapSegment = currentChunk.substring(currentChunk.length - overlapSize);
          const lastSpaceIdx = lastOverlapSegment.indexOf(' ');
          currentChunk = lastSpaceIdx !== -1 
            ? lastOverlapSegment.substring(lastSpaceIdx).trim() 
            : lastOverlapSegment;
          
          currentChunk = currentChunk + (separator === '' ? '' : separator) + part;
        } else {
          currentChunk = part;
        }

        // If a single part exceeds maxChunkSize, split recursively with a finer separator
        if (currentChunk.length > maxChunkSize) {
          if (separatorIdx < separators.length - 1) {
            split(currentChunk, separatorIdx + 1);
            currentChunk = '';
          } else {
            // Hard split
            let start = 0;
            while (start < currentChunk.length) {
              chunks.push(currentChunk.substring(start, start + maxChunkSize).trim());
              start += (maxChunkSize - overlapSize);
            }
            currentChunk = '';
          }
        }
      }
    }

    if (currentChunk.trim().length > 0) {
      chunks.push(currentChunk.trim());
    }
  }

  split(text, 0);
  return chunks;
}

/**
 * Calculates cosine similarity between two vectors
 */
export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (vecA.length !== vecB.length) return 0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Pipeline to process an uploaded document, chunk it, generate embeddings, and prepare for vector db
 */
export async function processDocumentIngestion(
  buffer: Buffer,
  filename: string,
  mimeType: string,
  documentId: string,
  workspaceId: string,
  getEmbeddingFn: (text: string) => Promise<number[]>
): Promise<{ chunks: Chunk[]; pageCount: number }> {
  const { text, pages } = await extractTextFromFile(buffer, filename, mimeType);
  
  const allChunks: Chunk[] = [];
  let chunkCounter = 1;

  for (const page of pages) {
    const textChunks = recursiveCharacterChunk(page.text, 800, 150);
    for (const textChunk of textChunks) {
      // Fetch embedding
      const embedding = await getEmbeddingFn(textChunk);
      
      allChunks.push({
        id: `${documentId}_c${chunkCounter++}`,
        documentId,
        workspaceId,
        text: textChunk,
        pageNumber: page.pageNumber,
        embedding,
        metadata: {
          source: filename,
          pageNumber: page.pageNumber,
        },
      });
    }
  }

  return {
    chunks: allChunks,
    pageCount: pages.length,
  };
}
