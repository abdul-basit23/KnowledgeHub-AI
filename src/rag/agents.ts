import { GoogleGenAI, Type } from '@google/genai';
import { ai, getEmbedding, generateContentWithRetry, DEFAULT_MODEL } from './gemini';
import { db } from '../db/database';
import { cosineSimilarity } from './ingestion';
import { performHybridSearch, rerankChunks } from './retrieval';
import { Message, Citation, AgentLog, QueryAnalysis, ContextEvaluation, ValidationReport } from '../types';

/**
 * Main RAG Agent Workflow orchestrating LangGraph-style agent layers
 */
export async function runAgentWorkflow(
  userId: string,
  workspaceId: string,
  conversationId: string,
  userQuery: string
): Promise<Message> {
  const agentLogs: AgentLog[] = [];
  const startTimestamp = new Date().toISOString();

  const addLog = (agentName: string, status: 'info' | 'success' | 'warning' | 'error', message: string) => {
    agentLogs.push({
      agentName,
      status,
      message,
      timestamp: new Date().toISOString(),
    });
    console.log(`[Agent: ${agentName}] [${status.toUpperCase()}] ${message}`);
  };

  try {
    // ----------------------------------------------------
    // STEP 0: Retrieve Conversation History & Maintain Memory
    // ----------------------------------------------------
    const history = await db.getMessages(conversationId);
    
    // Fetch conversation details to retrieve any existing running memory summary
    let existingSummary = '';
    try {
      const conversation = await db.getConversationById(conversationId, userId);
      if (conversation?.summary) {
        existingSummary = conversation.summary;
      }
    } catch (err) {
      console.warn('Could not fetch conversation details for summary memory:', err);
    }

    let summaryToUse = existingSummary;
    let recentHistoryMessages = history;
    
    // If the history is long (e.g., more than 8 messages), we summarize older messages to stay within context limits
    if (history.length > 8) {
      const olderMessages = history.slice(0, -4);
      recentHistoryMessages = history.slice(-4);
      
      addLog('Memory Agent', 'info', 'Conversation history is getting long. Summarizing older messages to compress context window...');
      
      const olderHistoryStr = olderMessages
        .map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
        .join('\n');
        
      const summaryPrompt = `
You are the Memory Manager Agent. Your goal is to create or update a running summary of a conversation between a User and an Assistant.
Below is the existing running summary (if any) and a set of new messages that have occurred since then.
Synthesize these into a single, cohesive, high-density, bulleted summary of key facts, questions asked, documents referenced, preferences expressed, and decisions made. Keep it concise, professional, and dense with facts. Do not lose key context about the documents discussed.

Existing Summary:
${existingSummary || '(No existing summary)'}

New Older Messages to Incorporate:
${olderHistoryStr}

Provide your response in a clear, concise bulleted summary. Do not include introductory text like "Here is the summary".
`;

      try {
        const response = await generateContentWithRetry({
          model: DEFAULT_MODEL,
          contents: summaryPrompt,
        });
        
        if (response.text) {
          summaryToUse = response.text.trim();
          await db.updateConversationSummary(conversationId, summaryToUse);
          addLog('Memory Agent', 'success', `Successfully updated conversation memory summary. Compressed ${olderMessages.length} older messages.`);
        }
      } catch (err) {
        addLog('Memory Agent', 'error', `Failed to update conversation summary: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const summaryHeader = summaryToUse ? `Running Summary of Older Conversation:\n${summaryToUse}\n\n` : '';
    const recentHistoryStr = summaryHeader + recentHistoryMessages
      .map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n');

    addLog('System Orchestrator', 'info', `Starting pipeline for conversation: ${conversationId}`);

    // ----------------------------------------------------
    // STEP 1: Query Analyzer Agent
    // ----------------------------------------------------
    addLog('Query Analyzer Agent', 'info', 'Analyzing query intent and rewriting/expanding for optimal search...');
    
    let queryAnalysis: QueryAnalysis = {
      isConversational: false,
      refinedQuery: userQuery,
      intent: 'General information query',
      expandedQuery: userQuery,
      keywords: [],
    };

    try {
      const analyzerPrompt = `
You are the Query Analyzer Agent. Your job is to analyze the user's latest query in the context of the recent conversation history.
Evaluate if the query is a simple conversational message (e.g. greetings, "thank you", "tell me a joke") or if it requires document retrieval (e.g. questions asking for facts, files content, policy lookup).

For retrieval queries, execute the following sub-tasks:
1. **Pronoun Expansion**: Rewrite the query to be self-contained so that a similarity search can find the best documentation. Expand pronouns like "it", "they", "this", "first one", "last email" to refer to the correct subject.
2. **Query Expansion**: Expand the query with key synonyms, adjacent concepts, or alternative terminology to maximize semantic retrieval coverage.
3. **Keyword Extraction**: Extract 3 to 6 key content terms (nouns/verbs/technical jargon) to power keyword/lexical indexes.

Conversation History:
${recentHistoryStr || '(No previous history)'}

User's Latest Query:
"${userQuery}"
`;

      const response = await generateContentWithRetry({
        model: DEFAULT_MODEL,
        contents: analyzerPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isConversational: {
                type: Type.BOOLEAN,
                description: 'Set to true if the query is a greeting, basic chatter, or general conversation not requiring document context. Set to false if it asks for specific information from files or documentation.'
              },
              refinedQuery: {
                type: Type.STRING,
                description: 'The self-contained, fully-qualified search query containing relevant subjects. Expand any pronouns based on history.'
              },
              intent: {
                type: Type.STRING,
                description: 'A brief description of the user\'s semantic goal.'
              },
              expandedQuery: {
                type: Type.STRING,
                description: 'An expanded version of the search query adding relevant synonyms, industry-standard terms, or related concepts.'
              },
              keywords: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'A list of 3-6 key terminology words or jargon extracted directly from the user query.'
              }
            },
            required: ['isConversational', 'refinedQuery', 'intent', 'expandedQuery', 'keywords']
          }
        }
      });

      if (response.text) {
        queryAnalysis = JSON.parse(response.text.trim());
        addLog(
          'Query Analyzer Agent',
          'success',
          `Parsed intent: "${queryAnalysis.intent}". Expanded Query: "${queryAnalysis.expandedQuery}". Keywords: [${(queryAnalysis.keywords || []).join(', ')}]`
        );
      }
    } catch (err) {
      addLog('Query Analyzer Agent', 'warning', `Analysis failed, defaulting to raw query. Error: ${err instanceof Error ? err.message : String(err)}`);
    }

    // ----------------------------------------------------
    // STEP 2: Retriever Agent
    // ----------------------------------------------------
    let retrievedChunks: Array<any> = [];
    let citations: Citation[] = [];

    // Pre-fetch workspace chunks to determine if any documents exist
    const workspaceChunks = await db.getChunks(workspaceId);
    const hasChunks = workspaceChunks.length > 0;

    if (queryAnalysis.isConversational) {
      addLog('Retriever Agent', 'info', 'Skipping search: Query determined to be conversational.');
    } else if (!hasChunks) {
      addLog('Retriever Agent', 'warning', 'No documents uploaded in this workspace. Search skipped.');
    } else {
      addLog('Retriever Agent', 'info', `Executing hybrid (Semantic + BM25 Lexical) search...`);
      
      // Perform hybrid search to gather top candidates
      const hybridCandidates = await performHybridSearch({
        workspaceChunks,
        refinedQuery: queryAnalysis.refinedQuery,
        expandedQuery: queryAnalysis.expandedQuery,
        keywords: queryAnalysis.keywords,
        alpha: 0.65, // Weight of semantic vector search
        similarityThreshold: 0.30, // Relaxed candidate-level threshold
        maxCandidates: 12, // Select top candidates for reranking
      });

      addLog(
        'Retriever Agent',
        hybridCandidates.length > 0 ? 'success' : 'warning',
        `Hybrid search retrieved ${hybridCandidates.length} candidate chunks above threshold (0.30).`
      );

      if (hybridCandidates.length > 0) {
        // Cross-attention reranking using Gemini model
        const rerankedList = await rerankChunks(
          queryAnalysis.refinedQuery,
          hybridCandidates.map(c => ({ chunk: c.chunk, hybridScore: c.hybridScore })),
          5, // Target Top K highly relevant chunks
          addLog
        );

        // Map back to the expected structure for subsequent agent logic, and ensure each has a 'score'
        retrievedChunks = rerankedList.map(chunk => {
          // Find original candidate to preserve score
          const cand = hybridCandidates.find(c => c.chunk.id === chunk.id);
          return {
            ...chunk,
            score: cand ? cand.hybridScore : 0.5,
          };
        });
      }
    }


    // ----------------------------------------------------
    // STEP 3: Context Evaluator Agent
    // ----------------------------------------------------
    let isContextRelevant = true;
    let evalReason = 'Direct conversation flow';

    if (retrievedChunks.length > 0) {
      addLog('Context Evaluator Agent', 'info', 'Evaluating relevance of retrieved document chunks...');
      try {
        const chunkContextStr = retrievedChunks
          .map((c, idx) => `[Chunk ${idx + 1}] Source: ${c.metadata.source}, Page: ${c.pageNumber || 'N/A'}\nText: ${c.text}`)
          .join('\n\n');

        const evalPrompt = `
You are the Context Evaluator Agent. Evaluate if the retrieved document chunks contain enough relevant information to answer the refined query.
Be conservative. If the chunks do not contain relevant facts to satisfy the query, set isRelevant to false.

Refined Query:
"${queryAnalysis.refinedQuery}"

Retrieved Context Chunks:
${chunkContextStr}
`;

        const response = await generateContentWithRetry({
          model: DEFAULT_MODEL,
          contents: evalPrompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                isRelevant: {
                  type: Type.BOOLEAN,
                  description: 'Whether the retrieved chunks contain relevant information to address the query.'
                },
                score: {
                  type: Type.NUMBER,
                  description: 'Relevance confidence score between 0.0 and 1.0.'
                },
                reason: {
                  type: Type.STRING,
                  description: 'Short reason for relevance decision.'
                }
              },
              required: ['isRelevant', 'score', 'reason']
            }
          }
        });

        if (response.text) {
          const contextEval: ContextEvaluation = JSON.parse(response.text.trim());
          isContextRelevant = contextEval.isRelevant;
          evalReason = contextEval.reason;
          addLog(
            'Context Evaluator Agent',
            isContextRelevant ? 'success' : 'warning',
            `Relevance evaluation: ${isContextRelevant ? 'SUFFICIENT' : 'INSUFFICIENT'}. Reason: "${contextEval.reason}"`
          );
        }
      } catch (err) {
        addLog('Context Evaluator Agent', 'warning', 'Evaluation failed, proceeding with all retrieved chunks.');
      }
    } else if (!queryAnalysis.isConversational) {
      isContextRelevant = false;
      evalReason = 'No chunks retrieved above similarity threshold';
      addLog('Context Evaluator Agent', 'warning', 'No document chunks available for evaluation.');
    }

    // ----------------------------------------------------
    // STEP 4: Answer Generator Agent
    // ----------------------------------------------------
    addLog('Answer Generator Agent', 'info', 'Generating final answer constrained by context...');
    let generatedAnswer = '';

    const systemInstruction = queryAnalysis.isConversational
      ? 'You are a helpful, professional AI assistant. Converse nicely with the user.'
      : !hasChunks
        ? 'You are KnowledgeHub AI, a professional enterprise-level RAG chatbot. Since there are currently no documents or website URLs uploaded or crawled in this active workspace, you must politely inform the user that there are no documents in this workspace yet. Gently guide them to upload files (PDF, DOCX, TXT, CSV) or crawl a website using the ingestion dashboard at the top of the interface, so you can help answer questions about them.'
        : `You are KnowledgeHub AI, a professional enterprise-level RAG chatbot.
Your job is to answer the user's question using ONLY the provided document context chunks.
Rules:
1. Support your statements using specific sources.
2. If the user query is not answered by the context, or if the chunks are irrelevant, you MUST say exactly: "Information not found in provided documents."
3. Avoid making things up, extrapolating, or using any general knowledge that is not supported by the context.
4. Keep the tone professional, objective, and clear.`;

    const contextBlock = isContextRelevant && retrievedChunks.length > 0
      ? retrievedChunks.map((c, idx) => `[Source: ${c.metadata.source}, Page: ${c.pageNumber || 'N/A'}] ${c.text}`).join('\n\n')
      : '(No relevant document context found)';

    const generatorPrompt = `
Context:
${contextBlock}

Conversation History:
${recentHistoryStr || '(No previous history)'}

User's Query:
"${queryAnalysis.refinedQuery}"
`;

    try {
      const response = await generateContentWithRetry({
        model: DEFAULT_MODEL,
        contents: generatorPrompt,
        config: {
          systemInstruction,
          temperature: 0.1, // low temperature to ensure factual RAG
        }
      });

      generatedAnswer = response.text || 'No response generated.';
      addLog('Answer Generator Agent', 'success', 'Answer generated successfully.');
    } catch (err) {
      generatedAnswer = 'An error occurred during response generation.';
      addLog('Answer Generator Agent', 'error', `Generation failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    // ----------------------------------------------------
    // STEP 5: Citation Validator Agent
    // ----------------------------------------------------
    if (isContextRelevant && retrievedChunks.length > 0 && !generatedAnswer.includes('Information not found')) {
      addLog('Citation Validator Agent', 'info', 'Validating answers, filtering citations, and ensuring alignment with sources...');
      let documentsInWorkspace: any[] = [];
      try {
        documentsInWorkspace = await db.getDocuments(workspaceId, userId);
      } catch (err) {
        addLog('Citation Validator Agent', 'warning', 'Failed to pre-fetch documents in workspace.');
      }

      try {
        const validatorPrompt = `
You are the Citation Validator Agent. Analyze the generated answer against the retrieved chunks.
Check which chunks were actually used to construct the answer. Filter out any chunks that are unrelated.
Generate a JSON report listing the index (1-based) of the chunks that are truly represented in the answer.

Generated Answer:
"${generatedAnswer}"

Chunks:
${retrievedChunks.map((c, idx) => `[Chunk ${idx + 1}] Source: ${c.metadata.source}, Page: ${c.pageNumber || 'N/A'}\nText: ${c.text}`).join('\n\n')}
`;

        const response = await generateContentWithRetry({
          model: DEFAULT_MODEL,
          contents: validatorPrompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                isAccurate: {
                  type: Type.BOOLEAN,
                  description: 'Whether the answer matches the sources with 100% fidelity.'
                },
                usedChunkIndices: {
                  type: Type.ARRAY,
                  items: { type: Type.INTEGER },
                  description: 'Indices of the retrieved chunks (1-based) that were actually cited in the answer.'
                },
                explanation: {
                  type: Type.STRING,
                  description: 'Fidelity evaluation explanation.'
                }
              },
              required: ['isAccurate', 'usedChunkIndices', 'explanation']
            }
          }
        });

        if (response.text) {
          const report = JSON.parse(response.text.trim());
          const usedIndices: number[] = report.usedChunkIndices || [];

          citations = retrievedChunks
            .map((chunk, idx) => {
              const doc = documentsInWorkspace.find(d => d.id === chunk.documentId);
              const isWebsite = doc?.type === 'website';
              return {
                documentId: chunk.documentId,
                documentName: isWebsite ? (chunk.metadata.title || chunk.metadata.source) : chunk.metadata.source,
                sourceType: doc?.type || 'file',
                pageNumber: chunk.pageNumber,
                url: isWebsite ? chunk.metadata.source : doc?.metadata.url,
                text: chunk.text,
                score: chunk.score,
                isUsed: usedIndices.includes(idx + 1),
              };
            })
            // Only keep chunks actually cited or if validator array is empty, keep top-scoring 2
            .filter((cit) => cit.isUsed || usedIndices.length === 0)
            .map(({ isUsed, ...rest }) => rest as Citation)
            .slice(0, 3); // Max 3 clean citations

          addLog(
            'Citation Validator Agent',
            'success',
            `Validated ${citations.length} clear source citations. Accuracy verified: ${report.isAccurate}.`
          );
        }
      } catch (err) {
        addLog('Citation Validator Agent', 'warning', 'Validation failed, extracting fallback citations from search results.');
        // Fallback citations
        citations = retrievedChunks.slice(0, 2).map(chunk => {
          const doc = documentsInWorkspace.find(d => d.id === chunk.documentId);
          const isWebsite = doc?.type === 'website';
          return {
            documentId: chunk.documentId,
            documentName: isWebsite ? (chunk.metadata.title || chunk.metadata.source) : chunk.metadata.source,
            sourceType: doc?.type || 'file',
            pageNumber: chunk.pageNumber,
            url: isWebsite ? chunk.metadata.source : doc?.metadata.url,
            text: chunk.text,
            score: chunk.score,
          };
        });
      }
    } else {
      addLog('Citation Validator Agent', 'info', 'Citation verification skipped.');
    }

    // Save message to database
    const finalMessage: Message = {
      id: `m_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      conversationId,
      role: 'assistant',
      content: generatedAnswer,
      sources: citations,
      agentLogs,
      timestamp: new Date().toISOString(),
    };

    addLog('System Orchestrator', 'success', 'RAG pipeline execution finished successfully.');
    return await db.saveMessage(finalMessage);

  } catch (error) {
    addLog('System Orchestrator', 'error', `Pipeline execution crashed: ${error instanceof Error ? error.message : String(error)}`);
    
    const errMessage: Message = {
      id: `m_${Date.now()}_error`,
      conversationId,
      role: 'assistant',
      content: 'I apologize, but an internal error occurred while running the agent orchestration workflow. Please verify your workspace documents and try again.',
      agentLogs,
      timestamp: new Date().toISOString(),
    };
    return await db.saveMessage(errMessage);
  }
}
