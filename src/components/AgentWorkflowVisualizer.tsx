import { useEffect, useState } from 'react';
import { 
  Play, CheckCircle2, AlertTriangle, AlertCircle, Clock, Terminal, ChevronRight, Activity
} from 'lucide-react';
import { AgentLog } from '../types';

interface AgentWorkflowVisualizerProps {
  logs: AgentLog[];
  isPending: boolean;
}

export default function AgentWorkflowVisualizer({ logs, isPending }: AgentWorkflowVisualizerProps) {
  const [animatedLogs, setAnimatedLogs] = useState<AgentLog[]>([]);

  // If pending, we can simulate log messages if logs is empty to show the pipeline running in real-time
  useEffect(() => {
    if (isPending && logs.length === 0) {
      const simulatedSteps = [
        { agentName: 'System Orchestrator', status: 'info', message: 'Initializing distributed agent orchestration pipeline...' },
        { agentName: 'Query Analyzer Agent', status: 'info', message: 'Decomposing search intent, expanding contextual dependencies...' },
        { agentName: 'Retriever Agent', status: 'info', message: 'Interrogating workspace vector embedding matrices...' },
        { agentName: 'Context Evaluator Agent', status: 'info', message: 'Analyzing candidate texts for semantic alignment...' },
        { agentName: 'Answer Generator Agent', status: 'info', message: 'Synthesizing response from validated facts...' },
        { agentName: 'Citation Validator Agent', status: 'info', message: 'Executing factual sanity check & compiling citation matrix...' },
      ];

      setAnimatedLogs([]);
      let index = 0;
      
      const interval = setInterval(() => {
        if (index < simulatedSteps.length) {
          const step = simulatedSteps[index];
          setAnimatedLogs(prev => {
            // Ensure we don't add duplicate or invalid steps
            return [...prev, {
              agentName: step.agentName,
              status: step.status as any,
              message: step.message,
              timestamp: new Date().toISOString()
            }];
          });
          index++;
        } else {
          clearInterval(interval);
        }
      }, 1100);

      return () => clearInterval(interval);
    } else if (!isPending) {
      setAnimatedLogs(logs);
    }
  }, [logs, isPending]);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'success':
        return <CheckCircle2 className="h-4 w-4 text-emerald-400" />;
      case 'warning':
        return <AlertTriangle className="h-4 w-4 text-amber-400" />;
      case 'error':
        return <AlertCircle className="h-4 w-4 text-red-400" />;
      default:
        return <Clock className="h-4 w-4 text-sky-400 animate-pulse" />;
    }
  };

  const formatTime = (isoString: string) => {
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <div className="w-80 border-l border-slate-800 bg-slate-950 flex flex-col h-screen font-sans text-slate-300">
      {/* Visualizer Header */}
      <div className="p-4 border-b border-slate-850 flex items-center justify-between bg-slate-900/40">
        <div className="flex items-center gap-2">
          <Activity className="h-4.5 w-4.5 text-sky-400 animate-pulse" />
          <span className="text-xs font-bold uppercase tracking-wider text-white">Agent Pipeline Monitor</span>
        </div>
        {isPending && (
          <span className="flex h-2 w-2 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sky-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-sky-500"></span>
          </span>
        )}
      </div>

      {/* Visualizer Body */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        {animatedLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center py-24 text-slate-600 gap-2">
            <Terminal className="h-10 w-10 text-slate-800" />
            <p className="text-xs font-medium">Pipeline Telemetry Idle</p>
            <p className="text-[10px] text-slate-700 max-w-[180px]">Submit a chat message to monitor the LangGraph-style agent layers.</p>
          </div>
        ) : (
          <div className="relative border-l-2 border-slate-800 pl-4 space-y-5">
            {animatedLogs.map((log, index) => {
              if (!log) return null;
              const isCurrentActive = isPending && index === animatedLogs.length - 1;
              return (
                <div 
                  key={index} 
                  className={`relative flex flex-col gap-1 transition-all duration-300 ${
                    isCurrentActive ? 'scale-102 pl-1' : ''
                  }`}
                >
                  {/* State Node Circle */}
                  <div className="absolute -left-[25px] top-0.5 bg-slate-950 p-0.5 rounded-full z-10">
                    {getStatusIcon(log.status)}
                  </div>

                  {/* Header info */}
                  <div className="flex items-center justify-between text-[10px]">
                    <span className={`font-bold uppercase tracking-wide ${
                      isCurrentActive ? 'text-sky-400' : 'text-slate-400'
                    }`}>
                      {log.agentName}
                    </span>
                    <span className="text-slate-600 font-mono">
                      {formatTime(log.timestamp)}
                    </span>
                  </div>

                  {/* Log Content */}
                  <div className={`text-xs p-2.5 rounded-xl border font-mono leading-relaxed ${
                    isCurrentActive 
                      ? 'bg-sky-950/20 border-sky-900/60 text-sky-200' 
                      : log.status === 'success'
                        ? 'bg-emerald-950/5 border-emerald-900/20 text-slate-300'
                        : log.status === 'warning'
                          ? 'bg-amber-950/5 border-amber-900/20 text-amber-200'
                          : log.status === 'error'
                            ? 'bg-red-950/10 border-red-900/20 text-red-200'
                            : 'bg-slate-900/40 border-slate-850 text-slate-400'
                  }`}>
                    {log.message}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live State Legend */}
      <div className="p-3 border-t border-slate-850 bg-slate-900/20 flex justify-between items-center text-[10px] text-slate-500 font-mono">
        <span className="flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-sky-400 inline-block animate-pulse"></span>
          Running
        </span>
        <span className="flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 inline-block"></span>
          Success
        </span>
        <span className="flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500 inline-block"></span>
          Warning
        </span>
      </div>
    </div>
  );
}
