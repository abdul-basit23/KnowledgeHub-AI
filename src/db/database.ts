import fs from 'fs';
import path from 'path';
import { User, Workspace, Document, Chunk, Conversation, Message } from '../types';

const DB_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DB_DIR, 'db.json');

interface DatabaseSchema {
  users: User[];
  workspaces: Workspace[];
  documents: Document[];
  chunks: Chunk[];
  conversations: Conversation[];
  messages: Message[];
}

class JsonDatabase {
  private schema: DatabaseSchema = {
    users: [],
    workspaces: [],
    documents: [],
    chunks: [],
    conversations: [],
    messages: []
  };

  private writeQueue: Promise<void> = Promise.resolve();

  constructor() {
    this.init();
  }

  private init() {
    try {
      if (!fs.existsSync(DB_DIR)) {
        fs.mkdirSync(DB_DIR, { recursive: true });
      }

      if (fs.existsSync(DB_FILE)) {
        const fileContent = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(fileContent);
        this.schema = {
          users: parsed.users || [],
          workspaces: parsed.workspaces || [],
          documents: parsed.documents || [],
          chunks: parsed.chunks || [],
          conversations: parsed.conversations || [],
          messages: parsed.messages || []
        };
      } else {
        this.saveSync();
      }
    } catch (error) {
      console.error('Failed to initialize JSON database:', error);
    }
  }

  private saveSync() {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(this.schema, null, 2), 'utf-8');
    } catch (error) {
      console.error('Failed to write database file synchronously:', error);
    }
  }

  private async save(): Promise<void> {
    this.writeQueue = this.writeQueue.then(async () => {
      try {
        await fs.promises.writeFile(DB_FILE, JSON.stringify(this.schema, null, 2), 'utf-8');
      } catch (error) {
        console.error('Failed to write database file asynchronously:', error);
      }
    });
    return this.writeQueue;
  }

  // --- Users ---
  public async getUsers(): Promise<User[]> {
    return this.schema.users;
  }

  public async getUserByEmail(email: string): Promise<User | undefined> {
    return this.schema.users.find(u => u.email.toLowerCase() === email.toLowerCase());
  }

  public async getUserById(id: string): Promise<User | undefined> {
    return this.schema.users.find(u => u.id === id);
  }

  public async createUser(user: User): Promise<User> {
    this.schema.users.push(user);
    await this.save();
    return user;
  }

  // --- Workspaces ---
  public async getWorkspaces(userId: string): Promise<Workspace[]> {
    return this.schema.workspaces.filter(w => w.userId === userId);
  }

  public async getWorkspaceById(id: string, userId: string): Promise<Workspace | undefined> {
    return this.schema.workspaces.find(w => w.id === id && w.userId === userId);
  }

  public async createWorkspace(workspace: Workspace): Promise<Workspace> {
    this.schema.workspaces.push(workspace);
    await this.save();
    return workspace;
  }

  public async deleteWorkspace(id: string, userId: string): Promise<boolean> {
    const wsIndex = this.schema.workspaces.findIndex(w => w.id === id && w.userId === userId);
    if (wsIndex === -1) return false;

    this.schema.workspaces.splice(wsIndex, 1);

    // Cascade delete documents, chunks, conversations, messages
    const docsToDelete = this.schema.documents.filter(d => d.workspaceId === id && d.userId === userId);
    const docIds = docsToDelete.map(d => d.id);

    this.schema.documents = this.schema.documents.filter(d => !(d.workspaceId === id && d.userId === userId));
    this.schema.chunks = this.schema.chunks.filter(c => !docIds.includes(c.documentId));

    const convosToDelete = this.schema.conversations.filter(c => c.workspaceId === id && c.userId === userId);
    const convoIds = convosToDelete.map(c => c.id);

    this.schema.conversations = this.schema.conversations.filter(c => !(c.workspaceId === id && c.userId === userId));
    this.schema.messages = this.schema.messages.filter(m => !convoIds.includes(m.conversationId));

    await this.save();
    return true;
  }

  // --- Documents ---
  public async getDocuments(workspaceId: string, userId: string): Promise<Document[]> {
    return this.schema.documents.filter(d => d.workspaceId === workspaceId && d.userId === userId);
  }

  public async getDocumentById(id: string, userId: string): Promise<Document | undefined> {
    return this.schema.documents.find(d => d.id === id && d.userId === userId);
  }

  public async createDocument(document: Document): Promise<Document> {
    this.schema.documents.push(document);
    await this.save();
    return document;
  }

  public async updateDocumentStatus(
    id: string, 
    status: 'processing' | 'completed' | 'failed', 
    pageCount?: number,
    error?: string
  ): Promise<void> {
    const doc = this.schema.documents.find(d => d.id === id);
    if (doc) {
      doc.status = status;
      if (pageCount !== undefined) {
        doc.metadata.pageCount = pageCount;
      }
      if (error !== undefined) {
        doc.metadata.error = error;
      }
      await this.save();
    }
  }

  public async deleteChunksForDocument(documentId: string): Promise<void> {
    this.schema.chunks = this.schema.chunks.filter(c => c.documentId !== documentId);
    await this.save();
  }

  public async updateWebsiteProgress(
    id: string,
    status: 'processing' | 'completed' | 'failed',
    metadataUpdate: any,
    size?: number
  ): Promise<void> {
    const doc = this.schema.documents.find(d => d.id === id);
    if (doc) {
      doc.status = status;
      doc.metadata = {
        ...doc.metadata,
        ...metadataUpdate,
      };
      if (size !== undefined) {
        doc.size = size;
      }
      await this.save();
    }
  }

  public async deleteDocument(id: string, userId: string): Promise<boolean> {
    const docIndex = this.schema.documents.findIndex(d => d.id === id && d.userId === userId);
    if (docIndex === -1) return false;

    this.schema.documents.splice(docIndex, 1);
    this.schema.chunks = this.schema.chunks.filter(c => c.documentId !== id);

    await this.save();
    return true;
  }

  // --- Chunks ---
  public async getChunks(workspaceId: string): Promise<Chunk[]> {
    return this.schema.chunks.filter(c => c.workspaceId === workspaceId);
  }

  public async saveChunks(chunks: Chunk[]): Promise<void> {
    this.schema.chunks.push(...chunks);
    await this.save();
  }

  // --- Conversations ---
  public async getConversations(workspaceId: string, userId: string): Promise<Conversation[]> {
    return this.schema.conversations.filter(c => c.workspaceId === workspaceId && c.userId === userId);
  }

  public async getConversationById(id: string, userId: string): Promise<Conversation | undefined> {
    return this.schema.conversations.find(c => c.id === id && c.userId === userId);
  }

  public async createConversation(conversation: Conversation): Promise<Conversation> {
    this.schema.conversations.push(conversation);
    await this.save();
    return conversation;
  }

  public async updateConversationSummary(id: string, summary: string): Promise<void> {
    const convo = this.schema.conversations.find(c => c.id === id);
    if (convo) {
      convo.summary = summary;
      await this.save();
    }
  }

  public async deleteConversation(id: string, userId: string): Promise<boolean> {
    const index = this.schema.conversations.findIndex(c => c.id === id && c.userId === userId);
    if (index === -1) return false;

    this.schema.conversations.splice(index, 1);
    this.schema.messages = this.schema.messages.filter(m => m.conversationId !== id);

    await this.save();
    return true;
  }

  // --- Messages ---
  public async getMessages(conversationId: string): Promise<Message[]> {
    return this.schema.messages.filter(m => m.conversationId === conversationId);
  }

  public async saveMessage(message: Message): Promise<Message> {
    this.schema.messages.push(message);
    await this.save();
    return message;
  }
}

export const db = new JsonDatabase();
