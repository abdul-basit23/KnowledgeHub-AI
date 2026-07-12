import * as cheerio from 'cheerio';
import crypto from 'crypto';
import { db } from '../db/database';
import { getEmbedding, generateContentWithRetry, DEFAULT_MODEL } from './gemini';
import { Chunk, Document } from '../types';
import { recursiveCharacterChunk } from './ingestion';
import { ai } from './gemini';

// Disable TLS verification to prevent certificate errors on some domains
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

export interface CrawlLimits {
  maxPages: number;
  maxDepth: number;
  timeout: number; // in ms
  maxTotalSize: number; // in bytes
}

export interface CrawledPage {
  url: string;
  title: string;
  headings: string[];
  wordCount: number;
  crawledAt: string;
  status: 'success' | 'failed';
  error?: string;
}

export interface CrawlProgress {
  status: 'processing' | 'completed' | 'failed';
  pagesCrawled: number;
  totalPagesFound: number;
  totalSizeCrawled: number;
  errorCount: number;
  currentUrl?: string;
  error?: string;
}

/**
 * Normalizes a URL by resolving relatives and removing hash/trailing slashes
 */
export function normalizeUrl(rawUrl: string, baseUrl: string): string | null {
  try {
    const urlObj = new URL(rawUrl, baseUrl);
    urlObj.hash = ''; // Remove fragment identifiers
    
    // Convert protocol and host to lower case
    urlObj.protocol = urlObj.protocol.toLowerCase();
    urlObj.hostname = urlObj.hostname.toLowerCase();

    let href = urlObj.href;
    // Strip trailing slash if it is not the root path
    if (href.endsWith('/') && urlObj.pathname !== '/') {
      href = href.slice(0, -1);
    }
    return href;
  } catch {
    return null;
  }
}

/**
 * Checks if a target URL is in the same domain or subdomain as the root URL
 */
export function isSameDomain(targetUrl: string, rootUrl: string): boolean {
  try {
    const targetObj = new URL(targetUrl);
    const rootObj = new URL(rootUrl);
    
    const targetHost = targetObj.hostname.toLowerCase();
    const rootHost = rootObj.hostname.toLowerCase();
    
    // Strict match on hostname
    if (targetHost === rootHost) return true;
    
    // Allow www. prefix variation (e.g. www.example.com and example.com)
    const cleanTarget = targetHost.replace(/^www\./, '');
    const cleanRoot = rootHost.replace(/^www\./, '');
    if (cleanTarget === cleanRoot) return true;
    
    return false;
  } catch {
    return false;
  }
}

/**
 * Computes a SHA-256 content hash of normalized text to check for page duplicates
 */
export function getContentHash(text: string): string {
  const normalizedText = text.replace(/\s+/g, '').toLowerCase();
  return crypto.createHash('sha256').update(normalizedText).digest('hex');
}

/**
 * Traditional cheerio HTML parser to extract content and strip boilerplates
 */
export function parseHtmlContent(html: string, url: string): { title: string; text: string; headings: string[]; links: string[] } {
  const $ = cheerio.load(html);

  // Extract page title
  const title = $('title').text().trim() || $('h1').first().text().trim() || 'Untitled Page';

  // Gather internal/same-domain links before we clean the HTML structure
  const rawLinks: string[] = [];
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (href) {
      const normalized = normalizeUrl(href, url);
      if (normalized) {
        rawLinks.push(normalized);
      }
    }
  });

  // Strip scripts, styles, iframes, navs, footers, headers, asides, ads, menus
  $('script, style, iframe, noscript, svg, header, footer, nav, aside, .header, .footer, .nav, .menu, .sidebar, .sidebar-container, .navbar, .ad, .ads, .advertisement, #menu, #header, #footer').remove();

  // Extract headings
  const headings: string[] = [];
  $('h1, h2, h3, h4').each((_, el) => {
    const textVal = $(el).text().trim();
    if (textVal && textVal.length < 120 && !headings.includes(textVal)) {
      headings.push(textVal);
    }
  });

  // Try to find the most meaningful container
  const mainSelectors = ['article', 'main', '[role="main"]', '.content', '#content', '.post', '.main', 'body'];
  let mainElement: any = null;
  for (const sel of mainSelectors) {
    const el = $(sel);
    if (el.length > 0) {
      mainElement = el;
      break;
    }
  }
  if (!mainElement) mainElement = $('body');

  // Extract text content
  const text = mainElement.text().replace(/\s+/g, ' ').trim();

  return {
    title,
    text,
    headings,
    links: Array.from(new Set(rawLinks)),
  };
}

/**
 * Uses Gemini to parse HTML for JS-rendered/SPA pages with low text density
 */
export async function parseHtmlWithGemini(html: string, url: string): Promise<{ title: string; text: string; headings: string[]; links: string[] }> {
  try {
    // Truncate to safe token boundaries
    const htmlToAnalyze = html.substring(0, 100000);
    const prompt = `
You are a web scraper. Analyze the raw HTML of "${url}".
Identify and extract:
1. The main article/page title.
2. Clean, cohesive main content (ignore menus, navigation, cookie banners, headers, footers, ads).
3. The main headings (H1, H2, H3).
4. All relative or absolute links found in <a> tags.

HTML Content:
\`\`\`html
${htmlToAnalyze}
\`\`\`
`;

    const response = await generateContentWithRetry({
      model: DEFAULT_MODEL,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            text: { type: 'STRING' },
            headings: { type: 'ARRAY', items: { type: 'STRING' } },
            links: { type: 'ARRAY', items: { type: 'STRING' } },
          },
          required: ['title', 'text', 'headings', 'links'],
        },
      },
    });

    if (response.text) {
      const parsed = JSON.parse(response.text.trim());
      return {
        title: parsed.title || 'Untitled SPA Page',
        text: parsed.text || '',
        headings: parsed.headings || [],
        links: parsed.links || [],
      };
    }
    throw new Error('Gemini parser returned an empty response');
  } catch (error) {
    console.warn(`Gemini parsing failed for ${url}, falling back to static cheerio:`, error);
    return parseHtmlContent(html, url);
  }
}

/**
 * Orchestrates BFS crawling, cleaning, embedding generation, and progress reporting
 */
export async function crawlAndIndexWebsite(
  documentId: string,
  workspaceId: string,
  rootUrl: string,
  limits: CrawlLimits,
  userId: string
): Promise<void> {
  console.log(`Starting crawl for ${rootUrl} with limits:`, limits);

  const normalizedRoot = normalizeUrl(rootUrl, rootUrl);
  if (!normalizedRoot) {
    throw new Error('Invalid root URL format');
  }

  // State management for crawling
  const visitedUrls = new Set<string>();
  const crawledContentHashes = new Set<string>();
  const crawledPages: CrawledPage[] = [];
  
  // BFS queue stores elements of shape: { url: string, depth: number }
  const queue: Array<{ url: string; depth: number }> = [{ url: normalizedRoot, depth: 1 }];
  visitedUrls.add(normalizedRoot);

  let totalSizeCrawled = 0;
  let errorCount = 0;

  // Helper to save current status to database
  const updateProgress = async (status: 'processing' | 'completed' | 'failed', currentUrl?: string, error?: string) => {
    const progress: CrawlProgress = {
      status,
      pagesCrawled: crawledPages.filter(p => p.status === 'success').length,
      totalPagesFound: visitedUrls.size,
      totalSizeCrawled,
      errorCount,
      currentUrl,
      error,
    };

    await db.updateWebsiteProgress(
      documentId,
      status,
      {
        crawledPages,
        crawlProgress: progress,
        pageCount: progress.pagesCrawled,
        error: error || progress.error,
      },
      totalSizeCrawled
    );
  };

  // Main BFS Loop
  try {
    while (queue.length > 0 && crawledPages.filter(p => p.status === 'success').length < limits.maxPages) {
      // Check overall payload size limit
      if (totalSizeCrawled >= limits.maxTotalSize) {
        console.log(`Crawl stopped: Hit max content size limit (${limits.maxTotalSize} bytes)`);
        break;
      }

      const currentItem = queue.shift();
      if (!currentItem) break;

      const { url: currentUrl, depth } = currentItem;
      if (depth > limits.maxDepth) continue;

      console.log(`Crawling URL: ${currentUrl} at depth ${depth}`);
      await updateProgress('processing', currentUrl);

      try {
        // Fetch raw html content
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), limits.timeout);

        const response = await fetch(currentUrl, {
          headers: {
            'User-Agent': 'KnowledgeHubAI-Crawler/1.0 (RAG Website Indexer)',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9',
          },
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} ${response.statusText}`);
        }

        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('text/html') && !contentType.includes('xhtml')) {
          console.log(`Skipping non-HTML page: ${currentUrl} (${contentType})`);
          continue;
        }

        const html = await response.text();
        const pageSize = Buffer.byteLength(html, 'utf8');

        // Extract metadata, title, headings, and internal links
        let pageData = parseHtmlContent(html, currentUrl);

        // JavaScript / SPA Fallback check
        // If the parsed text is extremely small, but raw HTML exists, parse with Gemini
        if (pageData.text.length < 350 && html.length > 3000) {
          console.log(`Low text density on ${currentUrl} (${pageData.text.length} chars). Triggering Gemini SPA rendering fallback...`);
          pageData = await parseHtmlWithGemini(html, currentUrl);
        }

        // Avoid duplicate content based on text hash
        const contentHash = getContentHash(pageData.text);
        if (crawledContentHashes.has(contentHash)) {
          console.log(`Duplicate content detected at ${currentUrl}. Skipping index.`);
          continue;
        }
        crawledContentHashes.add(contentHash);

        totalSizeCrawled += pageSize;

        // Save successfully crawled page record
        const words = pageData.text.split(/\s+/).filter(Boolean).length;
        crawledPages.push({
          url: currentUrl,
          title: pageData.title,
          headings: pageData.headings,
          wordCount: words,
          crawledAt: new Date().toISOString(),
          status: 'success',
        });

        // Add discovered links to the queue (staying within domain and within depth limit)
        if (depth < limits.maxDepth) {
          for (const rawLink of pageData.links) {
            const normalizedLink = normalizeUrl(rawLink, currentUrl);
            if (normalizedLink && isSameDomain(normalizedLink, rootUrl)) {
              if (!visitedUrls.has(normalizedLink)) {
                visitedUrls.add(normalizedLink);
                queue.push({ url: normalizedLink, depth: depth + 1 });
              }
            }
          }
        }

        // Segment text content into semantic chunks and vectorise
        const textChunks = recursiveCharacterChunk(pageData.text, 800, 150);
        const chunkRecords: Chunk[] = [];
        let chunkCounter = 1;

        for (const textChunk of textChunks) {
          const embedding = await getEmbedding(textChunk);
          chunkRecords.push({
            id: `${documentId}_p${crawledPages.length}_c${chunkCounter++}`,
            documentId,
            workspaceId,
            text: textChunk,
            metadata: {
              source: currentUrl,
              title: pageData.title,
            },
            embedding,
          });
        }

        // Persist chunks directly
        await db.saveChunks(chunkRecords);

      } catch (err: any) {
        console.error(`Failed to crawl ${currentUrl}:`, err);
        errorCount++;
        crawledPages.push({
          url: currentUrl,
          title: 'Failed to crawl page',
          headings: [],
          wordCount: 0,
          crawledAt: new Date().toISOString(),
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        });
      }

      // Small throttle/delay to be respectful to host servers (e.g. 250ms)
      await new Promise(resolve => setTimeout(resolve, 250));
    }

    // Finished Crawling - check if any pages succeeded
    const successPages = crawledPages.filter(p => p.status === 'success');
    if (successPages.length === 0) {
      const firstError = crawledPages.find(p => p.status === 'failed')?.error || 'Failed to fetch the root URL';
      console.log(`Crawl failed: No pages were successfully crawled. Error: ${firstError}`);
      await updateProgress('failed', undefined, firstError);
    } else {
      console.log(`Crawl completed successfully for ${rootUrl}. Crawled ${successPages.length} pages.`);
      await updateProgress('completed');
    }

  } catch (error: any) {
    console.error('Crawl aborted due to critical error:', error);
    await updateProgress('failed', undefined, error instanceof Error ? error.message : String(error));
  }
}
