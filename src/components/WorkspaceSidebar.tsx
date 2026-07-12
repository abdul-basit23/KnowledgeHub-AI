import React, { useState, useEffect } from 'react';
import { 
  FolderOpen, Plus, Trash2, MessageSquare, LogOut, Search, ChevronDown, FolderPlus, Compass
} from 'lucide-react';
import { Workspace, Conversation } from '../types';

interface WorkspaceSidebarProps {
  token: string;
  userEmail: string;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  conversations: Conversation[];
  activeConversationId: string;
  onSelectWorkspace: (id: string) => void;
  onSelectConversation: (id: string) => void;
  onCreateWorkspace: (name: string, description?: string) => Promise<void>;
  onDeleteWorkspace: (id: string) => Promise<void>;
  onCreateConversation: (title?: string) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
  onLogout: () => void;
}

export default function WorkspaceSidebar({
  userEmail,
  workspaces,
  activeWorkspaceId,
  conversations,
  activeConversationId,
  onSelectWorkspace,
  onSelectConversation,
  onCreateWorkspace,
  onDeleteWorkspace,
  onCreateConversation,
  onDeleteConversation,
  onLogout,
}: WorkspaceSidebarProps) {
  const [showWorkspaceModal, setShowWorkspaceModal] = useState(false);
  const [wsName, setWsName] = useState('');
  const [wsDesc, setWsDesc] = useState('');
  
  const [showConvoModal, setShowConvoModal] = useState(false);
  const [convoTitle, setConvoTitle] = useState('');
  
  const [searchQuery, setSearchQuery] = useState('');

  const activeWorkspace = workspaces.find(w => w.id === activeWorkspaceId);

  const handleCreateWorkspaceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsName.trim()) return;
    await onCreateWorkspace(wsName, wsDesc);
    setWsName('');
    setWsDesc('');
    setShowWorkspaceModal(false);
  };

  const handleCreateConvoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onCreateConversation(convoTitle.trim() || undefined);
    setConvoTitle('');
    setShowConvoModal(false);
  };

  const filteredConversations = conversations.filter(c => 
    c.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="w-80 bg-slate-900 border-r border-slate-800 flex flex-col h-screen select-none text-slate-300 font-sans">
      {/* Header Profile & Workspace Selection */}
      <div className="p-4 border-b border-slate-800 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-sky-500 flex items-center justify-center text-white font-bold font-sans">
              {userEmail.substring(0, 1).toUpperCase()}
            </div>
            <div className="flex flex-col truncate max-w-[140px]">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">User Account</span>
              <span className="text-sm font-semibold text-white truncate">{userEmail}</span>
            </div>
          </div>
          <button 
            onClick={onLogout}
            className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-slate-800/60 rounded-lg transition-all"
            title="Log Out"
          >
            <LogOut className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Workspace Selector */}
        <div className="relative">
          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Knowledge Workspace</label>
          <div className="flex items-center gap-1.5">
            <select 
              value={activeWorkspaceId}
              onChange={(e) => onSelectWorkspace(e.target.value)}
              className="flex-1 bg-slate-800/80 hover:bg-slate-800 text-sm text-white font-medium px-3 py-2 rounded-xl border border-slate-700/60 focus:outline-none focus:ring-2 focus:ring-sky-500 appearance-none cursor-pointer"
            >
              {workspaces.map(w => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
            <button 
              onClick={() => setShowWorkspaceModal(true)}
              className="p-2 bg-slate-800/80 hover:bg-slate-700/80 text-sky-400 border border-slate-700/60 rounded-xl transition-all"
              title="Add New Workspace"
            >
              <FolderPlus className="h-4 w-4" />
            </button>
            {workspaces.length > 1 && (
              <button 
                onClick={() => onDeleteWorkspace(activeWorkspaceId)}
                className="p-2 bg-slate-800/80 hover:bg-red-950/40 text-red-400 hover:text-red-300 border border-slate-700/60 rounded-xl transition-all"
                title="Delete Current Workspace"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Conversations Search */}
      <div className="p-3">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="text"
            placeholder="Search conversations..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 border border-slate-800/80 bg-slate-950/40 text-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 text-xs placeholder-slate-600"
          />
        </div>
      </div>

      {/* Chats List */}
      <div className="flex-1 overflow-y-auto px-3 py-2 flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-widest px-2 mb-1">
          <span>Conversations</span>
          <button 
            onClick={() => setShowConvoModal(true)}
            className="p-1 text-sky-400 hover:text-sky-300 rounded hover:bg-slate-800/40 transition-all"
            title="Create Conversation"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {filteredConversations.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-600 flex flex-col items-center gap-1">
            <Compass className="h-8 w-8 text-slate-700" />
            <span>No conversations found</span>
            <button 
              onClick={() => setShowConvoModal(true)}
              className="text-sky-400 hover:underline mt-1 font-semibold"
            >
              Create one now
            </button>
          </div>
        ) : (
          filteredConversations.map(c => {
            const isActive = c.id === activeConversationId;
            return (
              <div
                key={c.id}
                className={`group flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-all ${
                  isActive 
                    ? 'bg-gradient-to-r from-sky-550/15 to-indigo-550/5 text-white font-medium border-l-4 border-sky-500 pl-1.5' 
                    : 'hover:bg-slate-800/45 text-slate-400 hover:text-slate-200'
                }`}
                onClick={() => onSelectConversation(c.id)}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <MessageSquare className={`h-4 w-4 shrink-0 ${isActive ? 'text-sky-400' : 'text-slate-500'}`} />
                  <span className="truncate text-xs">{c.title}</span>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteConversation(c.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 hover:bg-slate-800 hover:text-red-400 rounded transition-all text-slate-500"
                  title="Delete Conversation"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Info Workspace Details */}
      {activeWorkspace && (
        <div className="p-4 bg-slate-950/40 border-t border-slate-850 text-xs flex flex-col gap-1">
          <span className="font-bold text-slate-500">Active Workspace:</span>
          <span className="text-white font-semibold truncate">{activeWorkspace.name}</span>
          <span className="text-slate-400 line-clamp-2">{activeWorkspace.description || 'No description provided.'}</span>
        </div>
      )}

      {/* Modal Workspace */}
      {showWorkspaceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-slate-800 border border-slate-700 rounded-2xl max-w-sm w-full p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white mb-4">Create New Workspace</h3>
            <form onSubmit={handleCreateWorkspaceSubmit} className="space-y-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Workspace Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Q3 Finance Research"
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Description</label>
                <textarea
                  placeholder="What is this knowledge base for?"
                  value={wsDesc}
                  onChange={(e) => setWsDesc(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 h-20 resize-none"
                />
              </div>
              <div className="flex gap-3 justify-end mt-2">
                <button
                  type="button"
                  onClick={() => setShowWorkspaceModal(false)}
                  className="px-3 py-1.5 border border-slate-700 rounded-xl text-slate-400 text-xs hover:bg-slate-750 transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-sky-500 text-white rounded-xl text-xs font-semibold hover:bg-sky-400 transition-all"
                >
                  Create Workspace
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Conversation */}
      {showConvoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-slate-800 border border-slate-700 rounded-2xl max-w-sm w-full p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white mb-4">New Conversation</h3>
            <form onSubmit={handleCreateConvoSubmit} className="space-y-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Title (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Question about API limits"
                  value={convoTitle}
                  onChange={(e) => setConvoTitle(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <div className="flex gap-3 justify-end mt-2">
                <button
                  type="button"
                  onClick={() => setShowConvoModal(false)}
                  className="px-3 py-1.5 border border-slate-700 rounded-xl text-slate-400 text-xs hover:bg-slate-750 transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-sky-500 text-white rounded-xl text-xs font-semibold hover:bg-sky-400 transition-all"
                >
                  Create Chat
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
