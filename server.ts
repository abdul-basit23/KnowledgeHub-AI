import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';

import { db } from './src/db/database';
import { extractTextFromFile, scrapeUrl, recursiveCharacterChunk, processDocumentIngestion } from './src/rag/ingestion';
import { runAgentWorkflow } from './src/rag/agents';
import { getEmbedding } from './src/rag/gemini';
import { crawlAndIndexWebsite } from './src/rag/crawler';
import { User, Workspace, Document, Chunk, Conversation, Message } from './src/types';

// Constants
const PORT = 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'knowledgehub_super_secret_jwt_key_123';

const app = express();

// Request Logger Middleware
app.use((req, res, next) => {
  console.log(`[Request] ${req.method} ${req.url}`);
  next();
});

// Parse json and urlencoded requests
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Multer memory storage configuration for document uploading
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    const allowedExts = ['.pdf', '.docx', '.txt', '.md', '.csv'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF, DOCX, TXT, MD, and CSV are allowed.'));
    }
  },
});

// Auth Middleware
interface AuthRequest extends Request {
  user?: { id: string; email: string };
}

function authenticateToken(req: AuthRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    res.status(401).json({ error: 'Authentication token is required.' });
    return;
  }

  jwt.verify(token, JWT_SECRET, (err, decoded: any) => {
    if (err) {
      res.status(403).json({ error: 'Invalid or expired token.' });
      return;
    }
    req.user = { id: decoded.userId, email: decoded.email };
    next();
  });
}

// ====================================================
// AUTHENTICATION ENDPOINTS
// ====================================================

app.post('/api/auth/register', async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body;

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    return;
  }

  try {
    const existingUser = await db.getUserByEmail(email);
    if (existingUser) {
      res.status(400).json({ error: 'Email is already registered.' });
      return;
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const newUser: User = {
      id: `u_${Date.now()}`,
      email,
      passwordHash,
      createdAt: new Date().toISOString(),
    };

    await db.createUser(newUser);

    // Auto-create a default workspace for them
    const defaultWorkspace: Workspace = {
      id: `ws_${Date.now()}`,
      name: 'My Knowledge Base',
      description: 'Your default workspace for ingesting sources and chatting.',
      userId: newUser.id,
      createdAt: new Date().toISOString(),
    };
    await db.createWorkspace(defaultWorkspace);

    const token = jwt.sign({ userId: newUser.id, email: newUser.email }, JWT_SECRET, { expiresIn: '24h' });

    res.status(210).json({
      message: 'Registration successful',
      token,
      user: { id: newUser.id, email: newUser.email },
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Internal server error during registration.' });
  }
});

app.post('/api/auth/login', async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body;

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  try {
    const user = await db.getUserByEmail(email);
    if (!user) {
      res.status(400).json({ error: 'Invalid email or password.' });
      return;
    }

    const isValidPassword = await bcrypt.compare(password, user.passwordHash);
    if (!isValidPassword) {
      res.status(400).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = jwt.sign({ userId: user.id, email: user.email }, JWT_SECRET, { expiresIn: '24h' });

    res.json({
      token,
      user: { id: user.id, email: user.email },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error during login.' });
  }
});

app.get('/api/auth/me', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  res.json({ user: req.user });
});

// ====================================================
// WORKSPACE ENDPOINTS
// ====================================================

app.get('/api/workspaces', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const workspaces = await db.getWorkspaces(req.user!.id);
    res.json({ workspaces });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve workspaces' });
  }
});

app.post('/api/workspaces', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  const { name, description } = req.body;
  if (!name) {
    res.status(400).json({ error: 'Workspace name is required.' });
    return;
  }

  try {
    const newWorkspace: Workspace = {
      id: `ws_${Date.now()}`,
      name,
      description: description || '',
      userId: req.user!.id,
      createdAt: new Date().toISOString(),
    };
    await db.createWorkspace(newWorkspace);
    res.status(210).json({ workspace: newWorkspace });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create workspace' });
  }
});

app.delete('/api/workspaces/:id', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const deleted = await db.deleteWorkspace(req.params.id, req.user!.id);
    if (deleted) {
      res.json({ message: 'Workspace and all associated documents deleted successfully.' });
    } else {
      res.status(404).json({ error: 'Workspace not found.' });
    }
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete workspace' });
  }
});

// ====================================================
// DOCUMENT INGESTION ENDPOINTS
// ====================================================

app.get('/api/workspaces/:workspaceId/documents', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const documents = await db.getDocuments(req.params.workspaceId, req.user!.id);
    res.json({ documents });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve documents' });
  }
});

app.post('/api/workspaces/:workspaceId/documents', authenticateToken as any, upload.single('file'), async (req: AuthRequest, res: Response): Promise<void> => {
  if (!req.file) {
    res.status(400).json({ error: 'No file uploaded.' });
    return;
  }

  const { workspaceId } = req.params;

  try {
    // Confirm workspace belongs to user
    const ws = await db.getWorkspaceById(workspaceId, req.user!.id);
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found.' });
      return;
    }

    const documentId = `doc_${Date.now()}`;
    const filename = req.file.originalname;

    // Create a processing record
    const newDoc: Document = {
      id: documentId,
      name: filename,
      size: req.file.size,
      type: filename.split('.').pop()?.toLowerCase() || 'txt',
      status: 'processing',
      workspaceId,
      userId: req.user!.id,
      metadata: {
        filename,
        extractedAt: new Date().toISOString(),
      },
      createdAt: new Date().toISOString(),
    };

    await db.createDocument(newDoc);

    // Process ingestion asynchronously so upload response is fast, or synchronously here for simplicity in UI
    // Given node environments, a synchronous block with feedback works best. Let's process and respond when done.
    try {
      const { chunks, pageCount } = await processDocumentIngestion(
        req.file.buffer,
        filename,
        req.file.mimetype,
        documentId,
        workspaceId,
        getEmbedding
      );

      await db.saveChunks(chunks);
      await db.updateDocumentStatus(documentId, 'completed', pageCount);

      res.status(200).json({
        message: 'File ingested and vectorized successfully',
        document: { ...newDoc, status: 'completed', metadata: { ...newDoc.metadata, pageCount } },
        chunksCount: chunks.length,
      });
    } catch (ingestError) {
      console.error('Ingestion processing failed:', ingestError);
      const errMsg = ingestError instanceof Error ? ingestError.message : String(ingestError);
      await db.updateDocumentStatus(documentId, 'failed', undefined, errMsg);
      res.status(500).json({ error: `Parsing or vectorization failed: ${errMsg}` });
    }
  } catch (error) {
    console.error('File upload API error:', error);
    res.status(500).json({ error: 'Failed to handle file upload.' });
  }
});

app.post('/api/workspaces/:workspaceId/urls', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  const { url } = req.body;
  const { workspaceId } = req.params;

  if (!url) {
    res.status(400).json({ error: 'URL is required.' });
    return;
  }

  try {
    const ws = await db.getWorkspaceById(workspaceId, req.user!.id);
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found.' });
      return;
    }

    const documentId = `doc_${Date.now()}`;
    
    // Create initial document record
    const newDoc: Document = {
      id: documentId,
      name: url,
      size: 0,
      type: 'url',
      status: 'processing',
      workspaceId,
      userId: req.user!.id,
      metadata: {
        url,
        extractedAt: new Date().toISOString(),
      },
      createdAt: new Date().toISOString(),
    };

    await db.createDocument(newDoc);

    try {
      const { title, text } = await scrapeUrl(url);
      
      // Update name to scraped page title
      newDoc.name = title || url;
      newDoc.metadata.title = title;

      // Slice text recursively
      const textChunks = recursiveCharacterChunk(text, 800, 150);
      const allChunks: Chunk[] = [];
      let chunkCounter = 1;

      for (const textChunk of textChunks) {
        const embedding = await getEmbedding(textChunk);
        allChunks.push({
          id: `${documentId}_c${chunkCounter++}`,
          documentId,
          workspaceId,
          text: textChunk,
          metadata: {
            source: url,
            title: title || url,
          },
          embedding,
        });
      }

      await db.saveChunks(allChunks);
      await db.updateDocumentStatus(documentId, 'completed', 1);

      res.status(200).json({
        message: 'Website scraped and vectorized successfully',
        document: { ...newDoc, name: title || url, status: 'completed' },
        chunksCount: allChunks.length,
      });
    } catch (ingestError) {
      console.error('URL Ingestion failed:', ingestError);
      const errMsg = ingestError instanceof Error ? ingestError.message : String(ingestError);
      await db.updateDocumentStatus(documentId, 'failed', undefined, errMsg);
      res.status(500).json({ error: `URL ingestion or vectorization failed: ${errMsg}` });
    }
  } catch (error) {
    console.error('URL ingestion API error:', error);
    res.status(500).json({ error: 'Failed to ingest URL.' });
  }
});

app.post('/api/workspaces/:workspaceId/websites', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  const { url, maxPages, maxDepth, timeout, maxTotalSize } = req.body;
  const { workspaceId } = req.params;

  if (!url) {
    res.status(400).json({ error: 'Website URL is required.' });
    return;
  }

  try {
    const ws = await db.getWorkspaceById(workspaceId, req.user!.id);
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found.' });
      return;
    }

    const documentId = `doc_${Date.now()}`;
    
    // Parse limits with safe defaults
    const limits = {
      maxPages: parseInt(maxPages) || 20,
      maxDepth: parseInt(maxDepth) || 3,
      timeout: parseInt(timeout) || 10000,
      maxTotalSize: parseInt(maxTotalSize) || (5 * 1024 * 1024), // 5MB default
    };

    const newDoc: Document = {
      id: documentId,
      name: url,
      size: 0,
      type: 'website',
      status: 'processing',
      workspaceId,
      userId: req.user!.id,
      metadata: {
        url,
        extractedAt: new Date().toISOString(),
        crawlLimits: limits,
        crawledPages: [],
        crawlProgress: {
          status: 'processing',
          pagesCrawled: 0,
          totalPagesFound: 1,
          totalSizeCrawled: 0,
          errorCount: 0,
          currentUrl: url,
        },
      } as any,
      createdAt: new Date().toISOString(),
    };

    await db.createDocument(newDoc);

    // Run the crawl in the background to prevent client timeout!
    crawlAndIndexWebsite(documentId, workspaceId, url, limits, req.user!.id).catch(err => {
      console.error(`Background crawl error for ${url}:`, err);
    });

    res.status(201).json({
      message: 'Website crawling and indexing started in background.',
      document: newDoc,
    });
  } catch (error) {
    console.error('Failed to initiate website ingestion:', error);
    res.status(500).json({ error: 'Failed to initiate website crawling.' });
  }
});

app.post('/api/workspaces/:workspaceId/websites/:id/recrawl', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  const { workspaceId, id } = req.params;

  try {
    const ws = await db.getWorkspaceById(workspaceId, req.user!.id);
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found.' });
      return;
    }

    const doc = await db.getDocumentById(id, req.user!.id);
    if (!doc || doc.type !== 'website') {
      res.status(404).json({ error: 'Website Knowledge Base not found.' });
      return;
    }

    // Delete existing chunks for this document
    await db.deleteChunksForDocument(id);

    // Reset status and progress metadata
    const limits = doc.metadata.crawlLimits || {
      maxPages: 20,
      maxDepth: 3,
      timeout: 10000,
      maxTotalSize: 5 * 1024 * 1024,
    };

    const updatedMetadata = {
      ...doc.metadata,
      extractedAt: new Date().toISOString(),
      crawledPages: [],
      crawlProgress: {
        status: 'processing',
        pagesCrawled: 0,
        totalPagesFound: 1,
        totalSizeCrawled: 0,
        errorCount: 0,
        currentUrl: doc.metadata.url || doc.name,
      },
    };

    await db.updateWebsiteProgress(id, 'processing', updatedMetadata, 0);

    // Trigger crawl in background
    crawlAndIndexWebsite(id, workspaceId, doc.metadata.url || doc.name, limits as any, req.user!.id).catch(err => {
      console.error(`Background re-crawl error for ${doc.name}:`, err);
    });

    res.status(200).json({
      message: 'Website re-crawling started in background.',
      document: doc,
    });
  } catch (error) {
    console.error('Failed to initiate website re-crawling:', error);
    res.status(500).json({ error: 'Failed to initiate website re-crawling.' });
  }
});

app.delete('/api/workspaces/:workspaceId/documents/:id', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const deleted = await db.deleteDocument(req.params.id, req.user!.id);
    if (deleted) {
      res.json({ message: 'Document and vectorized indexes deleted successfully.' });
    } else {
      res.status(404).json({ error: 'Document not found.' });
    }
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete document.' });
  }
});

// ====================================================
// CHAT ENDPOINTS
// ====================================================

app.get('/api/workspaces/:workspaceId/conversations', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const conversations = await db.getConversations(req.params.workspaceId, req.user!.id);
    res.json({ conversations });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve conversations.' });
  }
});

app.post('/api/workspaces/:workspaceId/conversations', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  const { title } = req.body;
  const { workspaceId } = req.params;

  try {
    const newConvo: Conversation = {
      id: `c_${Date.now()}`,
      title: title || 'New Conversation',
      workspaceId,
      userId: req.user!.id,
      createdAt: new Date().toISOString(),
    };
    await db.createConversation(newConvo);
    res.status(201).json({ conversation: newConvo });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create conversation.' });
  }
});

app.delete('/api/workspaces/:workspaceId/conversations/:id', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const deleted = await db.deleteConversation(req.params.id, req.user!.id);
    if (deleted) {
      res.json({ message: 'Conversation deleted.' });
    } else {
      res.status(404).json({ error: 'Conversation not found.' });
    }
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete conversation.' });
  }
});

app.get('/api/conversations/:id/messages', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const messages = await db.getMessages(req.params.id);
    res.json({ messages });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve messages.' });
  }
});

app.post('/api/workspaces/:workspaceId/conversations/:id/chat', authenticateToken as any, async (req: AuthRequest, res: Response): Promise<void> => {
  const { message } = req.body;
  const { workspaceId, id: conversationId } = req.params;

  if (!message) {
    res.status(400).json({ error: 'Message content is required.' });
    return;
  }

  try {
    // 1. Save user's message record first
    const userMsgRecord: Message = {
      id: `m_${Date.now()}_u`,
      conversationId,
      role: 'user',
      content: message,
      timestamp: new Date().toISOString(),
    };
    await db.saveMessage(userMsgRecord);

    // 2. Run the advanced RAG Agent Orchestration pipeline
    const assistantMsgRecord = await runAgentWorkflow(
      req.user!.id,
      workspaceId,
      conversationId,
      message
    );

    res.status(200).json({
      userMessage: userMsgRecord,
      assistantMessage: assistantMsgRecord,
    });
  } catch (error) {
    console.error('Chat routing error:', error);
    res.status(500).json({ error: 'Internal server error in chat pipeline.' });
  }
});

// ====================================================
// DEVELOPMENT SERVER OR PRODUCTION APP SERVING
// ====================================================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    // Start Vite in middleware mode
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Serve static files in production
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KnowledgeHub AI Server running on http://localhost:${PORT}`);
  });
}

startServer();
