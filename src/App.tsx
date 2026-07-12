import { useState, useEffect } from 'react';
import { 
  ShieldCheck, Layers, BookOpen, Activity, Sparkles, LogOut, ArrowRight, User, Menu, X
} from 'lucide-react';

import Auth from './components/Auth';
import WorkspaceSidebar from './components/WorkspaceSidebar';
import ChatPanel from './components/ChatPanel';
import AgentWorkflowVisualizer from './components/AgentWorkflowVisualizer';

import { User as UserType, Workspace, Document, Conversation, Message, AgentLog } from './types';

export default function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem('kh_token'));
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);

  // Core Arrays
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');
  const [documents, setDocuments] = useState<Document[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string>('');
  const [messages, setMessages] = useState<Message[]>([]);
  
  // States
  const [isPending, setIsPending] = useState(false);
  const [selectedMessageLogs, setSelectedMessageLogs] = useState<AgentLog[]>([]);
  const [isAppLoading, setIsAppLoading] = useState(true);

  // Responsive Sidebar States
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(false);
  const [isRightSidebarOpen, setIsRightSidebarOpen] = useState(false);

  // Set initial sidebars open state based on screen size on mount and update on resize
  useEffect(() => {
    const checkScreenSize = () => {
      const isDesktop = window.innerWidth >= 1024;
      setIsLeftSidebarOpen(isDesktop);
      setIsRightSidebarOpen(isDesktop);
    };

    checkScreenSize();
    window.addEventListener('resize', checkScreenSize);
    return () => window.removeEventListener('resize', checkScreenSize);
  }, []);

  // Authenticate & Fetch initial structures
  useEffect(() => {
    const initApp = async () => {
      if (!token) {
        setIsAppLoading(false);
        return;
      }

      try {
        const response = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (!response.ok) {
          throw new Error('Session expired');
        }

        const data = await response.json();
        setUser(data.user);
        await fetchWorkspaces(token);
      } catch (err) {
        handleLogout();
      } finally {
        setIsAppLoading(false);
      }
    };

    initApp();
  }, [token]);

  // Synchronize Workspaces -> Documents & Conversations
  useEffect(() => {
    if (activeWorkspaceId && token) {
      fetchDocuments(activeWorkspaceId);
      fetchConversations(activeWorkspaceId);
    } else {
      setDocuments([]);
      setConversations([]);
      setActiveConversationId('');
      setMessages([]);
      setSelectedMessageLogs([]);
    }
  }, [activeWorkspaceId]);

  // Synchronize Conversations -> Messages
  useEffect(() => {
    if (activeConversationId && token) {
      fetchMessages(activeConversationId);
    } else {
      setMessages([]);
      setSelectedMessageLogs([]);
    }
  }, [activeConversationId]);

  // Set the visualizer to the last assistant message's logs
  useEffect(() => {
    if (messages.length > 0) {
      const assistantMsgs = messages.filter(m => m.role === 'assistant');
      if (assistantMsgs.length > 0) {
        const lastMsg = assistantMsgs[assistantMsgs.length - 1];
        if (lastMsg.agentLogs) {
          setSelectedMessageLogs(lastMsg.agentLogs);
        }
      }
    }
  }, [messages]);

  // ====================================================
  // API UTILS
  // ====================================================

  const handleAuthSuccess = (newToken: string, newUser: { id: string; email: string }) => {
    localStorage.setItem('kh_token', newToken);
    setToken(newToken);
    setUser(newUser);
  };

  const handleLogout = () => {
    localStorage.removeItem('kh_token');
    setToken(null);
    setUser(null);
    setWorkspaces([]);
    setActiveWorkspaceId('');
    setDocuments([]);
    setConversations([]);
    setActiveConversationId('');
    setMessages([]);
    setSelectedMessageLogs([]);
  };

  const fetchWorkspaces = async (currToken: string) => {
    try {
      const response = await fetch('/api/workspaces', {
        headers: { Authorization: `Bearer ${currToken}` },
      });
      const data = await response.json();
      setWorkspaces(data.workspaces || []);
      if (data.workspaces && data.workspaces.length > 0) {
        setActiveWorkspaceId(data.workspaces[0].id);
      }
    } catch (err) {
      console.error('Failed to fetch workspaces:', err);
    }
  };

  const fetchDocuments = async (wsId: string) => {
    try {
      const response = await fetch(`/api/workspaces/${wsId}/documents`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      setDocuments(data.documents || []);
    } catch (err) {
      console.error('Failed to fetch documents:', err);
    }
  };

  const fetchConversations = async (wsId: string) => {
    try {
      const response = await fetch(`/api/workspaces/${wsId}/conversations`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      setConversations(data.conversations || []);
      if (data.conversations && data.conversations.length > 0) {
        setActiveConversationId(data.conversations[0].id);
      } else {
        setActiveConversationId('');
      }
    } catch (err) {
      console.error('Failed to fetch conversations:', err);
    }
  };

  const fetchMessages = async (convoId: string) => {
    try {
      const response = await fetch(`/api/conversations/${convoId}/messages`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      setMessages(data.messages || []);
    } catch (err) {
      console.error('Failed to fetch messages:', err);
    }
  };

  // ====================================================
  // ACTIONS HANDLERS
  // ====================================================

  const handleCreateWorkspace = async (name: string, description?: string) => {
    try {
      const response = await fetch('/api/workspaces', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name, description }),
      });
      const data = await response.json();
      if (response.ok) {
        setWorkspaces(prev => [...prev, data.workspace]);
        setActiveWorkspaceId(data.workspace.id);
      }
    } catch (err) {
      console.error('Failed to create workspace:', err);
    }
  };

  const handleDeleteWorkspace = async (wsId: string) => {
    if (!window.confirm('Are you sure you want to delete this workspace? This will erase all documents, vectorized chunks, and conversation histories associated with it.')) return;
    try {
      const response = await fetch(`/api/workspaces/${wsId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        const nextWorkspaces = workspaces.filter(w => w.id !== wsId);
        setWorkspaces(nextWorkspaces);
        if (nextWorkspaces.length > 0) {
          setActiveWorkspaceId(nextWorkspaces[0].id);
        } else {
          setActiveWorkspaceId('');
        }
      }
    } catch (err) {
      console.error('Failed to delete workspace:', err);
    }
  };

  const handleUploadFile = async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch(`/api/workspaces/${activeWorkspaceId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });

    let data: any = {};
    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch (err) {
        console.error('Failed to parse JSON response:', err);
      }
    }

    if (!response.ok) {
      throw new Error(data?.error || `Failed to upload file (Server returned ${response.status})`);
    }

    // Refresh inventory
    await fetchDocuments(activeWorkspaceId);
  };

  const handleIngestUrl = async (url: string) => {
    const response = await fetch(`/api/workspaces/${activeWorkspaceId}/urls`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ url }),
    });

    let data: any = {};
    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch (err) {
        console.error('Failed to parse JSON response:', err);
      }
    }

    if (!response.ok) {
      throw new Error(data?.error || `Failed to ingest website (Server returned ${response.status})`);
    }

    // Refresh inventory
    await fetchDocuments(activeWorkspaceId);
  };

  const handleCrawlWebsite = async (
    url: string,
    limits: { maxPages: number; maxDepth: number; timeout: number; maxTotalSize: number }
  ) => {
    const response = await fetch(`/api/workspaces/${activeWorkspaceId}/websites`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ url, ...limits }),
    });

    let data: any = {};
    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch (err) {
        console.error('Failed to parse JSON response:', err);
      }
    }

    if (!response.ok) {
      throw new Error(data?.error || `Failed to start crawling (Server returned ${response.status})`);
    }

    // Refresh inventory
    await fetchDocuments(activeWorkspaceId);
  };

  const handleRecrawlWebsite = async (docId: string) => {
    const response = await fetch(`/api/workspaces/${activeWorkspaceId}/websites/${docId}/recrawl`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    let data: any = {};
    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch (err) {
        console.error('Failed to parse JSON response:', err);
      }
    }

    if (!response.ok) {
      throw new Error(data?.error || `Failed to restart crawling (Server returned ${response.status})`);
    }

    // Refresh inventory
    await fetchDocuments(activeWorkspaceId);
  };

  // Poll for document processing status updates
  useEffect(() => {
    if (!activeWorkspaceId || !token) return;

    const hasProcessing = documents.some(d => d.status === 'processing');
    if (!hasProcessing) return;

    const interval = setInterval(() => {
      fetchDocuments(activeWorkspaceId);
    }, 2000); // Poll every 2 seconds during active processing

    return () => clearInterval(interval);
  }, [documents, activeWorkspaceId, token]);

  const handleDeleteDocument = async (docId: string) => {
    try {
      const response = await fetch(`/api/workspaces/${activeWorkspaceId}/documents/${docId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        setDocuments(prev => prev.filter(d => d.id !== docId));
      }
    } catch (err) {
      console.error('Failed to delete document:', err);
    }
  };

  const handleCreateConversation = async (title?: string) => {
    try {
      const response = await fetch(`/api/workspaces/${activeWorkspaceId}/conversations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ title }),
      });
      const data = await response.json();
      if (response.ok) {
        setConversations(prev => [data.conversation, ...prev]);
        setActiveConversationId(data.conversation.id);
      }
    } catch (err) {
      console.error('Failed to create conversation:', err);
    }
  };

  const handleDeleteConversation = async (convoId: string) => {
    try {
      const response = await fetch(`/api/workspaces/${activeWorkspaceId}/conversations/${convoId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        const nextConvos = conversations.filter(c => c.id !== convoId);
        setConversations(nextConvos);
        if (activeConversationId === convoId) {
          if (nextConvos.length > 0) {
            setActiveConversationId(nextConvos[0].id);
          } else {
            setActiveConversationId('');
          }
        }
      }
    } catch (err) {
      console.error('Failed to delete conversation:', err);
    }
  };

  const handleSendMessage = async (text: string) => {
    if (!activeConversationId) {
      // Auto-create conversation first
      await handleCreateConversation(text.length > 25 ? text.substring(0, 25) + '...' : text);
    }

    // Capture target convo ID
    const currentConvoId = activeConversationId || `c_${Date.now()}`;
    if (!activeConversationId) {
      // Setup temporary conversation ID if state hasn't updated yet
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    const userMessage: Message = {
      id: `m_temp_${Date.now()}_u`,
      conversationId: activeConversationId || currentConvoId,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    };

    setMessages(prev => [...prev, userMessage]);
    setIsPending(true);
    setSelectedMessageLogs([]); // clear for fresh monitor logs

    try {
      const response = await fetch(`/api/workspaces/${activeWorkspaceId}/conversations/${activeConversationId || currentConvoId}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: text }),
      });

      let data: any = {};
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        try {
          data = await response.json();
        } catch (err) {
          console.error('Failed to parse JSON response:', err);
        }
      }

      if (response.ok) {
        setMessages(prev => [
          ...prev.filter(m => m.id !== userMessage.id),
          data.userMessage,
          data.assistantMessage,
        ]);
        if (data.assistantMessage.agentLogs) {
          setSelectedMessageLogs(data.assistantMessage.agentLogs);
        }
      } else {
        throw new Error(data?.error || `Chat pipeline failed (Server returned ${response.status})`);
      }
    } catch (err: any) {
      console.error('Chat error:', err);
      const errorMessage: Message = {
        id: `m_err_${Date.now()}`,
        conversationId: activeConversationId || currentConvoId,
        role: 'assistant',
        content: `Error running RAG Agent Pipeline: ${err.message || 'Check model keys'}`,
        timestamp: new Date().toISOString(),
      };
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      setIsPending(false);
    }
  };

  if (isAppLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center font-sans">
        <Sparkles className="h-10 w-10 text-sky-400 animate-spin mb-4" />
        <span className="text-sm font-semibold text-slate-300">Loading KnowledgeHub AI...</span>
      </div>
    );
  }

  if (!token || !user) {
    return <Auth onAuthSuccess={handleAuthSuccess} />;
  }

  return (
    <div className="flex h-screen overflow-hidden bg-slate-950 font-sans relative">
      
      {/* 1. Left Sidebar (Workspaces and Chats) Container */}
      <>
        {/* Mobile/Tablet Backdrop for Left Sidebar */}
        {isLeftSidebarOpen && (
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-xs z-40 lg:hidden transition-opacity duration-300"
            onClick={() => setIsLeftSidebarOpen(false)}
          />
        )}
        <div
          className={`
            fixed top-0 bottom-0 left-0 z-50 bg-slate-900 flex flex-col h-screen
            transform transition-all duration-300 ease-in-out select-none
            lg:static lg:z-auto lg:h-screen lg:flex lg:flex-col shrink-0
            ${isLeftSidebarOpen 
              ? 'translate-x-0 w-80 opacity-100 border-r border-slate-800' 
              : '-translate-x-full lg:translate-x-0 lg:w-0 lg:opacity-0 lg:border-r-0 overflow-hidden'
            }
          `}
        >
          {/* Internal wrapper to prevent content squishing/text compression */}
          <div className="w-80 h-full flex flex-col relative shrink-0">
            {/* Close button for mobile & tablet inside sidebar */}
            <button
              onClick={() => setIsLeftSidebarOpen(false)}
              className="lg:hidden absolute top-4 right-14 z-50 p-1.5 bg-slate-800/90 text-slate-400 hover:text-white rounded-lg transition-all border border-slate-700/50 hover:bg-slate-700"
              title="Close Workspace Sidebar"
            >
              <X className="h-4 w-4" />
            </button>

            <WorkspaceSidebar
              token={token}
              userEmail={user.email}
              workspaces={workspaces}
              activeWorkspaceId={activeWorkspaceId}
              conversations={conversations}
              activeConversationId={activeConversationId}
              onSelectWorkspace={setActiveWorkspaceId}
              onSelectConversation={setActiveConversationId}
              onCreateWorkspace={handleCreateWorkspace}
              onDeleteWorkspace={handleDeleteWorkspace}
              onCreateConversation={handleCreateConversation}
              onDeleteConversation={handleDeleteConversation}
              onLogout={handleLogout}
            />
          </div>
        </div>
      </>

      {/* 2. Middle Body Viewport (Ingestion + Active Chat Panel) */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden min-w-0">
        
        {/* Sleek Top App Header containing sidebar toggle buttons */}
        <header className="h-14 bg-slate-900/90 backdrop-blur-md border-b border-slate-800 px-4 flex items-center justify-between shrink-0 select-none z-30">
          <div className="flex items-center gap-3">
            {/* Left Toggle Button */}
            <button
              onClick={() => setIsLeftSidebarOpen(!isLeftSidebarOpen)}
              className={`p-2 rounded-xl transition-all flex items-center justify-center border ${
                isLeftSidebarOpen 
                  ? 'bg-slate-800/80 text-sky-400 border-slate-700' 
                  : 'text-slate-400 hover:text-white border-slate-800 hover:border-slate-700 hover:bg-slate-800/80'
              }`}
              title={isLeftSidebarOpen ? "Collapse Left Sidebar" : "Expand Left Sidebar"}
            >
              <Menu className="h-4.5 w-4.5" />
            </button>

            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-sky-400" />
              <span className="text-sm font-bold text-white tracking-tight">KnowledgeHub AI</span>
            </div>
          </div>

          {/* Center Workspace Status Badge */}
          <div className="hidden md:flex items-center gap-2 text-xs text-slate-400">
            {activeWorkspaceId && workspaces.find(w => w.id === activeWorkspaceId) && (
              <div className="flex items-center gap-1.5 bg-slate-950/40 px-3 py-1 rounded-full border border-slate-800/60">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span className="font-semibold text-slate-400">Workspace:</span>
                <span className="text-sky-400 font-bold truncate max-w-[150px]">
                  {workspaces.find(w => w.id === activeWorkspaceId)?.name}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Right Toggle Button */}
            <button
              onClick={() => setIsRightSidebarOpen(!isRightSidebarOpen)}
              className={`p-2 rounded-xl transition-all flex items-center justify-center border ${
                isRightSidebarOpen 
                  ? 'bg-slate-800/80 text-sky-400 border-slate-700' 
                  : 'text-slate-400 hover:text-white border-slate-800 hover:border-slate-700 hover:bg-slate-800/80'
              }`}
              title={isRightSidebarOpen ? "Collapse Pipeline Monitor" : "Expand Pipeline Monitor"}
            >
              <Activity className={`h-4.5 w-4.5 ${isPending ? 'text-sky-400 animate-pulse' : ''}`} />
            </button>
          </div>
        </header>

        {/* ChatGPT Chat Interface with Unified Source Composer */}
        <ChatPanel
          messages={messages}
          isPending={isPending}
          onSendMessage={handleSendMessage}
          hasDocuments={documents.length > 0}
          documents={documents}
          onUploadFile={handleUploadFile}
          onIngestUrl={handleIngestUrl}
          onCrawlWebsite={handleCrawlWebsite}
          onRecrawlWebsite={handleRecrawlWebsite}
          onDeleteDocument={handleDeleteDocument}
        />

      </div>

      {/* 3. Right Agent Workflow Visualization Sidebar Container */}
      <>
        {/* Mobile/Tablet Backdrop for Right Sidebar */}
        {isRightSidebarOpen && (
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-xs z-40 lg:hidden transition-opacity duration-300"
            onClick={() => setIsRightSidebarOpen(false)}
          />
        )}
        <div
          className={`
            fixed top-0 bottom-0 right-0 z-50 bg-slate-950 flex flex-col h-screen
            transform transition-all duration-300 ease-in-out select-none
            lg:static lg:z-auto lg:h-screen lg:flex lg:flex-col shrink-0
            ${isRightSidebarOpen 
              ? 'translate-x-0 w-80 opacity-100 border-l border-slate-800' 
              : 'translate-x-full lg:translate-x-0 lg:w-0 lg:opacity-0 lg:border-l-0 overflow-hidden'
            }
          `}
        >
          {/* Internal wrapper to prevent content squishing/text compression */}
          <div className="w-80 h-full flex flex-col relative shrink-0">
            {/* Close button for mobile & tablet inside sidebar */}
            <button
              onClick={() => setIsRightSidebarOpen(false)}
              className="lg:hidden absolute top-4 right-4 z-50 p-1.5 bg-slate-900/90 text-slate-400 hover:text-white rounded-lg transition-all border border-slate-800 hover:border-slate-700"
              title="Close Pipeline Sidebar"
            >
              <X className="h-4 w-4" />
            </button>

            <AgentWorkflowVisualizer
              logs={selectedMessageLogs}
              isPending={isPending}
            />
          </div>
        </div>
      </>

    </div>
  );
}
