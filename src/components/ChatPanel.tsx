import React, { useState, useRef, useEffect } from 'react';
import { 
  Send, Compass, BookOpen, Quote, ShieldAlert, Sparkles, User, HelpCircle, ChevronRight, 
  FileText, Globe, Plus, Trash2, RotateCw, AlertCircle, CheckCircle, Sliders, Info, 
  ExternalLink, X, ChevronDown, ChevronUp, RefreshCw, Upload
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Message, Citation, Document } from '../types';

interface ChatPanelProps {
  messages: Message[];
  isPending: boolean;
  onSendMessage: (text: string) => Promise<void>;
  hasDocuments: boolean;
  documents: Document[];
  onUploadFile: (file: File) => Promise<void>;
  onIngestUrl: (url: string) => Promise<void>;
  onCrawlWebsite: (url: string, limits: { maxPages: number; maxDepth: number; timeout: number; maxTotalSize: number }) => Promise<void>;
  onRecrawlWebsite: (id: string) => Promise<void>;
  onDeleteDocument: (id: string) => Promise<void>;
}

export default function ChatPanel({
  messages,
  isPending,
  onSendMessage,
  hasDocuments,
  documents,
  onUploadFile,
  onIngestUrl,
  onCrawlWebsite,
  onRecrawlWebsite,
  onDeleteDocument,
}: ChatPanelProps) {
  const [input, setInput] = useState('');
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Ingestion Menu & Modals State
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isScrapeModalOpen, setIsScrapeModalOpen] = useState(false);
  const [isCrawlModalOpen, setIsCrawlModalOpen] = useState(false);
  
  // Scrape URL fields
  const [urlInput, setUrlInput] = useState('');
  const [submittingUrl, setSubmittingUrl] = useState(false);

  // Crawl Website fields
  const [crawlUrl, setCrawlUrl] = useState('');
  const [maxPages, setMaxPages] = useState<number>(20);
  const [maxDepth, setMaxDepth] = useState<number>(3);
  const [timeout, setTimeoutVal] = useState<number>(10000);
  const [maxTotalSize, setMaxTotalSize] = useState<number>(5 * 1024 * 1024); // 5MB default
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [submittingCrawl, setSubmittingCrawl] = useState(false);

  // File Upload state
  const [uploadingFile, setUploadingFile] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Recrawl State
  const [recrawlingDocId, setRecrawlingDocId] = useState<string | null>(null);

  // Audit Log State
  const [expandedWebsiteLogs, setExpandedWebsiteLogs] = useState<string | null>(null);
  
  // Drag-and-drop state
  const [isDragging, setIsDragging] = useState(false);

  // Close upload popover when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Auto scroll to bottom
  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isPending]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isPending) return;
    onSendMessage(input.trim());
    setInput('');
  };

  const handleSuggestionClick = (text: string) => {
    if (isPending) return;
    onSendMessage(text);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    setError('');

    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      const file = files[0];
      const validExtensions = ['.pdf', '.docx', '.txt', '.md', '.csv'];
      const fileExt = '.' + file.name.split('.').pop()?.toLowerCase();
      
      if (!validExtensions.includes(fileExt)) {
        setError('Unsupported file format. Please upload PDF, DOCX, TXT, MD, or CSV.');
        return;
      }

      setUploadingFile(true);
      try {
        await onUploadFile(file);
      } catch (err: any) {
        setError(err.message || 'Failed to upload and index document.');
      } finally {
        setUploadingFile(false);
      }
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    const files = e.target.files;
    if (files && files.length > 0) {
      setUploadingFile(true);
      try {
        await onUploadFile(files[0]);
      } catch (err: any) {
        setError(err.message || 'Failed to upload and index document.');
      } finally {
        setUploadingFile(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    }
  };

  const handleSingleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setError('');
    setSubmittingUrl(true);

    try {
      await onIngestUrl(urlInput.trim());
      setUrlInput('');
      setIsScrapeModalOpen(false);
    } catch (err: any) {
      setError(err.message || 'Failed to scrape and index URL.');
    } finally {
      setSubmittingUrl(false);
    }
  };

  const handleCrawlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!crawlUrl.trim()) return;
    setError('');
    setSubmittingCrawl(true);

    try {
      await onCrawlWebsite(crawlUrl.trim(), {
        maxPages,
        maxDepth,
        timeout,
        maxTotalSize,
      });
      setCrawlUrl('');
      setIsCrawlModalOpen(false);
    } catch (err: any) {
      setError(err.message || 'Failed to start crawling.');
    } finally {
      setSubmittingCrawl(false);
    }
  };

  const handleRecrawlClick = async (docId: string) => {
    setError('');
    setRecrawlingDocId(docId);
    try {
      await onRecrawlWebsite(docId);
    } catch (err: any) {
      setError(err.message || 'Failed to re-crawl website.');
    } finally {
      setRecrawlingDocId(null);
    }
  };

  const formatSize = (bytes?: number) => {
    if (bytes === undefined || bytes === null) return '0 B';
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const suggestions = [
    'What is the core refund policy outlined in our policy document?',
    'Summarize the critical technical requirements from our product specification.',
    'Are there any notable restrictions or limitations discussed in our sources?',
  ];

  return (
    <div 
      className="flex-1 flex flex-col min-h-0 overflow-hidden bg-slate-900 font-sans relative"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden File Input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        className="hidden"
        accept=".pdf,.docx,.txt,.md,.csv"
      />

      {/* Drag & Drop Visual Backdrop Overlay */}
      {isDragging && (
        <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-xs border-2 border-dashed border-sky-500/50 m-4 rounded-2xl z-50 flex flex-col items-center justify-center text-center p-6 animate-in fade-in duration-200">
          <div className="h-16 w-16 rounded-2xl bg-sky-500/10 text-sky-400 flex items-center justify-center mb-4 border border-sky-500/20 animate-bounce">
            <Upload className="h-8 w-8" />
          </div>
          <h3 className="text-sm font-bold text-white mb-1">Upload to Knowledge Base</h3>
          <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
            Drop your PDF, DOCX, TXT, MD, or CSV files here to index them instantly into this workspace.
          </p>
        </div>
      )}

      <div className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
        
        {/* Messages Scrolling Panel */}
        <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 space-y-6">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-12">
              <div className="h-14 w-14 rounded-2xl bg-gradient-to-tr from-sky-500 to-indigo-500 flex items-center justify-center text-white shadow-lg shadow-sky-500/10 mb-6 animate-pulse">
                <Sparkles className="h-7 w-7" />
              </div>
              <h2 className="text-xl font-bold text-white mb-2">Query Your Knowledge Base</h2>
              <p className="text-xs text-slate-500 leading-relaxed mb-8">
                {hasDocuments 
                  ? 'Ask complex questions. The RAG Agent pipeline will analyze your query, retrieve matching chunks, evaluate relevant context, and construct factual answers with precise citations.'
                  : 'Start by uploading files or websites directly in the composer below. Once vectorized, you can run factual semantic queries here.'}
              </p>

              {hasDocuments && (
                <div className="w-full flex flex-col gap-2">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest text-left px-1 mb-1">Suggested Prompts</span>
                  {suggestions.map((s, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleSuggestionClick(s)}
                      className="text-left text-xs text-slate-400 hover:text-white p-3 rounded-xl border border-slate-800 bg-slate-950/20 hover:bg-slate-950/45 hover:border-slate-700/60 transition-all flex items-center gap-2"
                    >
                      <ChevronRight className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                      <span className="truncate">{s}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-6 max-w-4xl mx-auto">
              {messages.map((m) => {
                const isUser = m.role === 'user';
                return (
                  <div key={m.id} className={`flex gap-4 ${isUser ? 'justify-end' : 'justify-start'}`}>
                    
                    {/* Assistant Avatar */}
                    {!isUser && (
                      <div className="h-8 w-8 rounded-lg bg-gradient-to-tr from-sky-500 to-indigo-500 text-white flex items-center justify-center shrink-0 shadow-md">
                        <Sparkles className="h-4.5 w-4.5" />
                      </div>
                    )}

                    {/* Message Bubble */}
                    <div className={`flex flex-col gap-2.5 max-w-[85%] ${isUser ? 'items-end' : 'items-start'}`}>
                      <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        isUser 
                          ? 'bg-sky-500 text-white font-medium shadow-md' 
                          : 'bg-slate-800/60 border border-slate-700/40 text-slate-200 shadow-sm'
                      }`}>
                        {isUser ? (
                          m.content
                        ) : (
                          <div className="text-slate-200 space-y-2">
                            <ReactMarkdown
                              components={{
                                p: ({ children }) => <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>,
                                ul: ({ children }) => <ul className="list-disc pl-5 mb-2 space-y-1">{children}</ul>,
                                ol: ({ children }) => <ol className="list-decimal pl-5 mb-2 space-y-1">{children}</ol>,
                                li: ({ children }) => <li className="text-slate-300">{children}</li>,
                                h1: ({ children }) => <h1 className="text-base font-bold text-white mt-3 mb-1.5">{children}</h1>,
                                h2: ({ children }) => <h2 className="text-sm font-bold text-white mt-2.5 mb-1">{children}</h2>,
                                h3: ({ children }) => <h3 className="text-xs font-bold text-white mt-2 mb-0.5">{children}</h3>,
                                strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
                                code: ({ className, children }: any) => {
                                  const match = /language-(\w+)/.exec(className || '');
                                  const isInline = !match && typeof children === 'string' && !children.includes('\n');
                                  if (isInline) {
                                    return <code className="bg-slate-900 border border-slate-800 rounded px-1 py-0.5 text-xs text-rose-400 font-mono">{children}</code>;
                                  }
                                  return (
                                    <pre className="bg-slate-950 border border-slate-850 rounded-lg p-3 my-2 overflow-x-auto text-xs text-sky-400 font-mono">
                                      <code>{children}</code>
                                    </pre>
                                  );
                                },
                                blockquote: ({ children }) => <blockquote className="border-l-4 border-slate-700 pl-3 italic text-slate-400 my-2">{children}</blockquote>,
                                a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer" className="text-sky-400 hover:underline">{children}</a>
                              }}
                            >
                              {m.content}
                            </ReactMarkdown>
                          </div>
                        )}
                      </div>

                      {/* Source Citations Display */}
                      {!isUser && m.sources && m.sources.length > 0 && (
                        <div className="flex flex-col gap-1.5 w-full">
                          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest px-1">Sources Cited:</span>
                          <div className="flex flex-wrap gap-2">
                            {m.sources.map((src, idx) => {
                              const isWeb = src.sourceType === 'url';
                              return (
                                <button
                                  key={idx}
                                  onClick={() => setActiveCitation(src)}
                                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-950/30 hover:bg-slate-950/60 hover:border-slate-700/60 text-[11px] text-slate-400 hover:text-white transition-all cursor-pointer font-medium max-w-[200px]"
                                >
                                  {isWeb ? <Globe className="h-3 w-3 text-sky-400 shrink-0" /> : <FileText className="h-3 w-3 text-slate-500 shrink-0" />}
                                  <span className="truncate">{src.documentName}</span>
                                  {src.pageNumber && (
                                    <span className="bg-slate-800 text-[9px] px-1 rounded text-slate-500">Pg {src.pageNumber}</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* User Avatar */}
                    {isUser && (
                      <div className="h-8 w-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center shrink-0 border border-slate-700 shadow-sm">
                        <User className="h-4.5 w-4.5" />
                      </div>
                    )}

                  </div>
                );
              })}

              {/* Pending Typing indicator */}
              {isPending && (
                <div className="flex gap-4 justify-start">
                  <div className="h-8 w-8 rounded-lg bg-gradient-to-tr from-sky-500 to-indigo-500 text-white flex items-center justify-center shrink-0 animate-pulse">
                    <Sparkles className="h-4.5 w-4.5" />
                  </div>
                  <div className="bg-slate-800/40 border border-slate-700/30 rounded-2xl px-5 py-4 text-sm text-slate-400 flex items-center gap-2">
                    <div className="flex space-x-1">
                      <div className="h-1.5 w-1.5 bg-slate-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                      <div className="h-1.5 w-1.5 bg-slate-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                      <div className="h-1.5 w-1.5 bg-slate-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                    <span className="text-xs font-mono text-slate-500">Pipeline in flight...</span>
                  </div>
                </div>
              )}

              <div ref={scrollRef} />
            </div>
          )}
        </div>

        {/* Floating Citation Overlay */}
        {activeCitation && (
          <div className="absolute inset-x-0 bottom-0 top-0 z-40 bg-black/50 backdrop-blur-xs flex items-end justify-center p-4">
            <div className="bg-slate-850 border border-slate-700 rounded-2xl max-w-xl w-full p-6 shadow-2xl animate-in slide-in-from-bottom-5 duration-150">
              <div className="flex justify-between items-start mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-sky-950/50 text-sky-400">
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-white truncate max-w-[320px]" title={activeCitation.documentName}>
                      {activeCitation.documentName}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wide">
                      Similarity confidence: {(activeCitation.score * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setActiveCitation(null)}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-lg text-xs transition-all"
                >
                  Close
                </button>
              </div>

              <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl flex gap-3 relative overflow-hidden">
                <Quote className="h-6 w-6 text-sky-500/20 absolute left-2 top-2 shrink-0" />
                <div className="text-xs text-slate-300 font-mono leading-relaxed pl-5 relative z-10 whitespace-pre-wrap">
                  {activeCitation.text}
                </div>
              </div>

              {activeCitation.pageNumber && (
                <div className="mt-3 flex justify-end text-[10px] text-slate-500 font-mono">
                  Page Number Reference: {activeCitation.pageNumber}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Unified Bottom Chat Composer UI */}
        <div className="p-4 border-t border-slate-800/80 bg-slate-900/60 shrink-0">
          <div className="max-w-4xl mx-auto flex flex-col">
            
            {/* 1. Processing / Error Outputs */}
            {error && (
              <div className="mb-3 p-3 bg-red-950/40 border border-red-900/50 text-red-200 text-xs rounded-xl flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-red-400 shrink-0" />
                  <span>{error}</span>
                </div>
                <button 
                  onClick={() => setError('')} 
                  className="text-slate-400 hover:text-white p-0.5 rounded-md hover:bg-slate-800 transition-all"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Local file uploads/indexing spinners */}
            {(uploadingFile) && (
              <div className="mb-3 flex items-center gap-2 px-3 py-1.5 bg-slate-950/40 border border-sky-900/30 rounded-xl text-xs text-sky-400 self-start animate-pulse">
                <RotateCw className="h-3.5 w-3.5 animate-spin" />
                <span>Uploading and analyzing document...</span>
              </div>
            )}

            {/* 2. Removable Document/Site Chips Row */}
            {documents.length > 0 && (
              <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto scrollbar-thin p-1 mb-2.5 bg-slate-950/20 rounded-xl border border-slate-850/40">
                {documents.map((doc) => {
                  const isUrl = doc.type === 'url';
                  const isWebsite = doc.type === 'website';
                  const isProcessing = doc.status === 'processing';
                  const isCompleted = doc.status === 'completed';
                  const isFailed = doc.status === 'failed';

                  // Website status metrics
                  const progress = doc.metadata.crawlProgress;
                  const crawledCount = progress?.pagesCrawled ?? doc.metadata.pageCount ?? 0;
                  const limits = doc.metadata.crawlLimits || { maxPages: 20 };

                  return (
                    <div 
                      key={doc.id}
                      className="flex items-center gap-2 px-3 py-1.5 bg-slate-950/60 border border-slate-800/80 hover:border-slate-700/80 rounded-xl text-xs text-slate-300 transition-all shrink-0 relative"
                    >
                      {/* Type Icon */}
                      <div className={
                        isWebsite ? 'text-sky-400' : isUrl ? 'text-emerald-400' : 'text-slate-400'
                      }>
                        {isWebsite ? (
                          <Globe className={`h-3.5 w-3.5 ${isProcessing ? 'animate-spin' : ''}`} />
                        ) : isUrl ? (
                          <Globe className="h-3.5 w-3.5" />
                        ) : (
                          <FileText className="h-3.5 w-3.5" />
                        )}
                      </div>

                      {/* Name & Status */}
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-white max-w-[120px] md:max-w-[180px] truncate" title={doc.name}>
                          {doc.name}
                        </span>

                        {isProcessing && (
                          <span className="text-[10px] text-sky-400 flex items-center gap-0.5 animate-pulse">
                            <RotateCw className="h-3 w-3 animate-spin shrink-0" />
                            {isWebsite ? `(${crawledCount}/${limits.maxPages})` : ''}
                          </span>
                        )}

                        {isFailed && (
                          <span 
                            className="text-[10px] text-red-400 flex items-center gap-0.5 cursor-help"
                            title={doc.metadata.error || doc.metadata.crawlProgress?.error || 'Unknown error'}
                          >
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          </span>
                        )}

                        {isCompleted && isWebsite && (
                          <span className="text-[10px] text-slate-500">
                            ({crawledCount} pgs)
                          </span>
                        )}
                      </div>

                      {/* Action Buttons inside Chip */}
                      <div className="flex items-center gap-1 ml-1 border-l border-slate-800 pl-1.5">
                        {/* Website Recrawl */}
                        {isWebsite && !isProcessing && (
                          <button
                            type="button"
                            onClick={() => handleRecrawlClick(doc.id)}
                            disabled={recrawlingDocId === doc.id}
                            className="p-1 text-slate-500 hover:text-sky-400 hover:bg-slate-800 rounded-md transition-all disabled:opacity-25"
                            title="Recrawl Website"
                          >
                            <RotateCw className={`h-3 w-3 ${recrawlingDocId === doc.id ? 'animate-spin text-sky-400' : ''}`} />
                          </button>
                        )}

                        {/* Website Inspect logs */}
                        {isWebsite && doc.metadata.crawledPages && doc.metadata.crawledPages.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setExpandedWebsiteLogs(doc.id)}
                            className="p-1 text-slate-500 hover:text-indigo-400 hover:bg-slate-800 rounded-md transition-all"
                            title="Inspect Crawl Logs"
                          >
                            <Info className="h-3 w-3" />
                          </button>
                        )}

                        {/* Delete source */}
                        <button
                          type="button"
                          onClick={() => onDeleteDocument(doc.id)}
                          disabled={isProcessing}
                          className="p-1 text-slate-500 hover:text-red-400 hover:bg-slate-800 rounded-md transition-all disabled:opacity-25"
                          title="Remove Source"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 3. Composer Entry Form Box */}
            <form onSubmit={handleSubmit} className="relative bg-slate-950 border border-slate-800 rounded-2xl focus-within:border-sky-500/80 focus-within:ring-2 focus-within:ring-sky-500/10 transition-all">
              <div className="flex items-center px-4 py-3 gap-2">
                
                {/* Left: "+" Upload Menu Button & Popover */}
                <div className="relative" ref={menuRef}>
                  <button
                    type="button"
                    onClick={() => setIsMenuOpen(!isMenuOpen)}
                    className="p-2 hover:bg-slate-800 text-slate-400 hover:text-white rounded-xl transition-all flex items-center justify-center shrink-0"
                    title="Add document or website"
                  >
                    <Plus className={`h-5 w-5 transition-transform duration-200 ${isMenuOpen ? 'rotate-45 text-sky-400' : ''}`} />
                  </button>
                  
                  {/* Popover Dropdown Menu */}
                  {isMenuOpen && (
                    <div className="absolute bottom-12 left-0 w-64 bg-slate-900 border border-slate-850 rounded-xl shadow-2xl p-1.5 z-50 animate-in slide-in-from-bottom-2 duration-150 flex flex-col gap-0.5">
                      <div className="px-3 py-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-850 mb-1">
                        Ingest to Knowledge Base
                      </div>
                      
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs text-slate-300 hover:text-white hover:bg-slate-800/85 rounded-lg transition-all text-left w-full font-medium"
                      >
                        <FileText className="h-4 w-4 text-sky-400 shrink-0" />
                        <div className="flex flex-col">
                          <span>Upload Document</span>
                          <span className="text-[9px] text-slate-500 font-normal">PDF, DOCX, TXT, MD, CSV</span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          setIsScrapeModalOpen(true);
                        }}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs text-slate-300 hover:text-white hover:bg-slate-800/85 rounded-lg transition-all text-left w-full font-medium"
                      >
                        <Globe className="h-4 w-4 text-emerald-400 shrink-0" />
                        <div className="flex flex-col">
                          <span>Scrape Single URL</span>
                          <span className="text-[9px] text-slate-500 font-normal">Extract a single web page</span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          setIsCrawlModalOpen(true);
                        }}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs text-slate-300 hover:text-white hover:bg-slate-800/85 rounded-lg transition-all text-left w-full font-medium"
                      >
                        <RefreshCw className="h-4 w-4 text-indigo-400 shrink-0" />
                        <div className="flex flex-col">
                          <span>Crawl Entire Website</span>
                          <span className="text-[9px] text-slate-500 font-normal">Deep domain spider-crawler</span>
                        </div>
                      </button>
                    </div>
                  )}
                </div>

                {/* Center: Text Input */}
                <input
                  type="text"
                  placeholder={
                    isPending 
                      ? "RAG Agent pipeline is executing..." 
                      : hasDocuments 
                        ? "Ask about your documents (e.g. 'What is the refund policy?')..." 
                        : "Ask a question (or add sources on left to query them)..."
                  }
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={isPending}
                  className="flex-1 bg-transparent text-white text-sm focus:outline-none placeholder-slate-500 disabled:opacity-40 py-1"
                />

                {/* Right: Send Button */}
                <button
                  type="submit"
                  disabled={isPending || !input.trim()}
                  className="p-2.5 bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-white rounded-xl transition-all disabled:opacity-30 disabled:hover:from-sky-500 disabled:hover:to-indigo-600 flex items-center justify-center shrink-0 shadow-lg shadow-sky-500/10"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </form>
          </div>
        </div>

      </div>

      {/* ==================== INLINE DIALOGS & MODALS ==================== */}

      {/* Scrape URL Modal */}
      {isScrapeModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex justify-between items-center mb-4">
              <div className="flex items-center gap-2">
                <Globe className="h-5 w-5 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">Scrape Single Web Page</h3>
              </div>
              <button
                onClick={() => {
                  setIsScrapeModalOpen(false);
                  setUrlInput('');
                  setError('');
                }}
                className="text-slate-400 hover:text-white p-1 hover:bg-slate-800 rounded-lg transition-all"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            
            <p className="text-xs text-slate-400 leading-relaxed mb-4">
              Enter a specific web URL (e.g. documentation page, blog post, or article) to scrape its text and index it into the active workspace knowledge base.
            </p>

            <form onSubmit={handleSingleUrlSubmit} className="space-y-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Web Page URL</label>
                <input
                  type="url"
                  required
                  placeholder="https://example.com/blog/intro-to-rag"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  disabled={submittingUrl}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500/50 text-white rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500/20 placeholder-slate-600 disabled:opacity-50"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsScrapeModalOpen(false);
                    setUrlInput('');
                    setError('');
                  }}
                  disabled={submittingUrl}
                  className="px-4 py-2 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white rounded-xl text-xs transition-all disabled:opacity-50 font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingUrl || !urlInput.trim()}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs transition-all disabled:opacity-50 font-medium flex items-center gap-1.5 shadow-lg shadow-emerald-500/10"
                >
                  {submittingUrl ? (
                    <>
                      <RotateCw className="h-3 w-3 animate-spin" />
                      <span>Scraping...</span>
                    </>
                  ) : (
                    <span>Scrape & Index</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Crawl Website Modal */}
      {isCrawlModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex justify-between items-center mb-3">
              <div className="flex items-center gap-2">
                <RefreshCw className="h-5 w-5 text-indigo-400 animate-spin-slow" />
                <h3 className="text-sm font-bold text-white">Deep Crawl Website</h3>
              </div>
              <button
                onClick={() => {
                  setIsCrawlModalOpen(false);
                  setCrawlUrl('');
                  setError('');
                }}
                className="text-slate-400 hover:text-white p-1 hover:bg-slate-800 rounded-lg transition-all"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed mb-4">
              Provide a domain to spider and index multiple sub-pages automatically. Respects standard caps to protect performance.
            </p>

            <form onSubmit={handleCrawlSubmit} className="space-y-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Root Domain URL</label>
                <input
                  type="url"
                  required
                  placeholder="https://docs.example.com"
                  value={crawlUrl}
                  onChange={(e) => setCrawlUrl(e.target.value)}
                  disabled={submittingCrawl}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-indigo-500/50 text-white rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500/20 placeholder-slate-600 disabled:opacity-50"
                />
              </div>

              {/* Collapsible Advanced settings */}
              <div className="border border-slate-850 bg-slate-950/20 rounded-xl p-3">
                <button
                  type="button"
                  onClick={() => setShowAdvanced(!showAdvanced)}
                  className="flex items-center justify-between w-full text-[10px] font-bold text-slate-400 uppercase tracking-wider hover:text-white transition-all"
                >
                  <div className="flex items-center gap-1.5">
                    <Sliders className="h-3 w-3 text-indigo-400" />
                    <span>Advanced Crawler Settings</span>
                  </div>
                  {showAdvanced ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </button>

                {showAdvanced && (
                  <div className="grid grid-cols-2 gap-3 mt-3 pt-2 border-t border-slate-850/50 animate-in fade-in duration-150">
                    
                    {/* Max Pages */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[9px] font-bold text-slate-500">Max Pages</label>
                      <select
                        value={maxPages}
                        onChange={(e) => setMaxPages(parseInt(e.target.value))}
                        className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-[10px] text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      >
                        <option value={5}>5 pages</option>
                        <option value={10}>10 pages</option>
                        <option value={20}>20 pages (Default)</option>
                        <option value={50}>50 pages</option>
                        <option value={100}>100 pages</option>
                      </select>
                    </div>

                    {/* Depth */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[9px] font-bold text-slate-500">Max Depth</label>
                      <select
                        value={maxDepth}
                        onChange={(e) => setMaxDepth(parseInt(e.target.value))}
                        className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-[10px] text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      >
                        <option value={1}>1 (Strictly main page)</option>
                        <option value={2}>2 (Linked pages)</option>
                        <option value={3}>3 (Linked links, default)</option>
                        <option value={5}>5 (Deep traversal)</option>
                      </select>
                    </div>

                    {/* Timeout */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[9px] font-bold text-slate-500">Timeout per Page</label>
                      <select
                        value={timeout}
                        onChange={(e) => setTimeoutVal(parseInt(e.target.value))}
                        className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-[10px] text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      >
                        <option value={5000}>5 seconds</option>
                        <option value={10000}>10 seconds (Default)</option>
                        <option value={20000}>20 seconds</option>
                        <option value={30000}>30 seconds</option>
                      </select>
                    </div>

                    {/* Max Download size */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[9px] font-bold text-slate-500">Bandwidth Cap</label>
                      <select
                        value={maxTotalSize}
                        onChange={(e) => setMaxTotalSize(parseInt(e.target.value))}
                        className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-[10px] text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      >
                        <option value={1 * 1024 * 1024}>1 MB</option>
                        <option value={2 * 1024 * 1024}>2 MB</option>
                        <option value={5 * 1024 * 1024}>5 MB (Default)</option>
                        <option value={10 * 1024 * 1024}>10 MB</option>
                        <option value={20 * 1024 * 1024}>20 MB</option>
                      </select>
                    </div>

                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsCrawlModalOpen(false);
                    setCrawlUrl('');
                    setError('');
                  }}
                  disabled={submittingCrawl}
                  className="px-4 py-2 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white rounded-xl text-xs transition-all disabled:opacity-50 font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingCrawl || !crawlUrl.trim()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs transition-all disabled:opacity-50 font-medium flex items-center gap-1.5 shadow-lg shadow-indigo-500/10"
                >
                  {submittingCrawl ? (
                    <>
                      <RotateCw className="h-3 w-3 animate-spin" />
                      <span>Crawling...</span>
                    </>
                  ) : (
                    <span>Start Crawl</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Crawl Pages Audit Log Modal */}
      {expandedWebsiteLogs && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-xl w-full p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[80vh]">
            {(() => {
              const activeDoc = documents.find(d => d.id === expandedWebsiteLogs);
              if (!activeDoc) return null;
              
              const crawledPagesList = (activeDoc.metadata.crawledPages || []) as any[];

              return (
                <>
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-slate-300">Crawl Audit Log: {activeDoc.name}</span>
                      <span className="text-[10px] text-slate-500">List of crawler landing actions and content structures</span>
                    </div>
                    <button
                      onClick={() => setExpandedWebsiteLogs(null)}
                      className="text-slate-400 hover:text-white p-1 hover:bg-slate-800 rounded-lg transition-all"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-2 pr-1 scrollbar-thin">
                    {crawledPagesList.length === 0 ? (
                      <div className="text-center py-8 text-xs text-slate-500">No pages crawled yet.</div>
                    ) : (
                      crawledPagesList.map((page, pIdx) => {
                        const isSuccess = page.status === 'success';
                        return (
                          <div 
                            key={pIdx} 
                            className={`flex flex-col gap-1.5 p-3 rounded-xl border text-[11px] ${
                              isSuccess 
                                ? 'bg-slate-950/40 border-emerald-950/30' 
                                : 'bg-red-950/10 border-red-950/30'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-4">
                              <span className="font-semibold text-slate-200 truncate flex-1">
                                {page.title || page.url}
                              </span>
                              <span className={`px-2 py-0.5 rounded-full font-bold text-[8px] uppercase shrink-0 ${
                                isSuccess ? 'bg-emerald-950/80 text-emerald-400' : 'bg-red-950/80 text-red-400'
                              }`}>
                                {isSuccess ? 'Crawled' : 'Failed'}
                              </span>
                            </div>

                            <div className="text-slate-400 truncate hover:text-sky-400 flex items-center gap-1.5 select-all">
                              <span className="text-slate-600 font-mono text-[9px] shrink-0">URL:</span>
                              <a href={page.url} target="_blank" rel="noreferrer" className="truncate flex items-center gap-0.5 hover:underline">
                                {page.url}
                                <ExternalLink className="h-2.5 w-2.5 inline text-slate-500" />
                              </a>
                            </div>

                            {isSuccess ? (
                              <div className="flex items-center gap-4 text-slate-500 text-[10px] font-medium border-t border-slate-850/50 pt-1.5 mt-0.5">
                                <span>Words Extracted: <strong className="text-slate-400">{page.wordCount}</strong></span>
                                {page.headings && page.headings.length > 0 && (
                                  <span className="truncate">Headings: <strong className="text-slate-400" title={page.headings.join(', ')}>{page.headings.length} sections</strong></span>
                                )}
                              </div>
                            ) : (
                              <div className="text-red-400/90 italic font-mono text-[10px] leading-relaxed border-t border-slate-850/50 pt-1.5 mt-0.5">
                                Reason: {page.error || 'Unknown HTTP loading failure'}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="flex justify-end pt-4 border-t border-slate-800 mt-4">
                    <button
                      onClick={() => setExpandedWebsiteLogs(null)}
                      className="px-4 py-2 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white rounded-xl text-xs transition-all font-medium"
                    >
                      Close Logs
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

    </div>
  );
}
