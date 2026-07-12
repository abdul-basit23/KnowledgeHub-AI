# KnowledgeHub AI 🧠

KnowledgeHub AI is a state-of-the-art, production-grade **Universal Document & Website Retrieval-Augmented Generation (RAG) Assistant**. Built with React, TypeScript, Tailwind CSS, Express, and powered by the **Google Gemini API**, it provides robust multi-workspace document management, high-performance semantic retrieval, and an interactive agent workflow.

---

## 🚀 Key Architectural Features

### 1. Multi-Agent RAG Workflow
The assistant processes every user query through a series of dedicated, collaborative AI agents that mimic a LangGraph-style pipeline:
*   **Query Analyzer Agent**: Evaluates user intent, distinguishes between conversational greetings versus complex factual queries, resolves ambiguous references, and performs **synonym-based query expansion** and keyword extraction.
*   **Retriever Agent**: Executes an optimized hybrid retrieval algorithm to scan relevant text and web pages in the active workspace.
*   **Context Evaluator Agent**: Scores each retrieved chunk to verify relevance to the user's question, weeding out irrelevant passages and preventing LLM hallucination.
*   **Response Generation Agent**: Synthesizes the highly relevant retrieved chunks and the conversation memory, producing a precise, context-bounded answer with source citations.
*   **Answer Validator Agent**: Audits the generated output against the raw source documents to verify facts and guarantee absolute alignment with truth.

### 2. High-Precision Hybrid Retrieval Pipeline
Instead of relying strictly on flat keyword matching, KnowledgeHub AI uses a state-of-the-art hybrid approach:
*   **Semantic Vector Search**: Generates dense vector embeddings for document chunks and user queries using Gemini embedding models to capture deep conceptual meaning.
*   **BM25 Lexical Search**: Runs custom probabilistic keyword scoring (BM25) over tokenized text to capture exact matches, unique IDs, jargon, and code tokens.
*   **Linear Fusion & Normalization**: Dynamically normalizes semantic and lexical scores, fusing them using a weighted $\alpha$-parameter.
*   **Cross-Attention Reranking**: Passes candidate chunks to Gemini to perform cross-attention scoring, re-indexing and pruning candidates based on direct semantic alignment.

### 3. Dynamic Conversation Memory & Summary Compression
KnowledgeHub AI maintains deep session-based context, acting like a true conversational partner:
*   **Conversational Awareness**: Resolves complex follow-up questions containing pronouns and context-sensitive references (e.g., *"compare it with the previous document"* or *"summarize the first one"*).
*   **Rolling Memory Compression**: When chat history grows long (more than 8 messages), the **Memory Manager Agent** automatically processes older history, synthesizing it into a high-density, bulleted summary of facts, preferences, and references, maintaining a clean context window.
*   **Evidence Priority**: The system integrates session memory without overriding source documents, ensuring retrieved document evidence remains the absolute source of truth.

---

## 🛠️ Project Structure

```
.
├── server.ts               # Custom Express server with Vite middleware integration
├── src/
│   ├── App.tsx             # Main application shell and UI router
│   ├── types.ts            # Type safety definitions and agent response schemas
│   ├── components/         # Interactive UI components
│   │   ├── ChatPanel.tsx               # Modern chat interface with stream-like logging
│   │   ├── WorkspaceSidebar.tsx       # Multi-workspace & document ingestion drawer
│   │   ├── AgentWorkflowVisualizer.tsx # Visual progress steps of current agents
│   │   └── Auth.tsx                    # Clean login interface
│   ├── db/
│   │   └── database.ts     # Persistent local JSON storage for workspaces & conversations
│   └── rag/
│       ├── agents.ts       # Coordinated multi-agent decision engine
│       ├── gemini.ts       # Low-level Google GenAI SDK calls & error recovery fallbacks
│       ├── ingestion.ts    # Web scraping, parsing, and vector embedding calculators
│       └── retrieval.ts    # Hybrid Search (BM25 + Vector) and cross-attention reranking
```

---

## ⚙️ Setup and Installation

### Prerequisites
*   **Node.js** (v18 or higher)
*   **Gemini API Key** (Set up via the AI Studio Settings or your local environment)

### Environment Variables
Create a `.env` file in the root directory (based on `.env.example`):
```env
# Google Gemini API key for server-side execution
GEMINI_API_KEY=your_actual_gemini_api_key
```

### Run Locally

1.  **Install dependencies**:
    ```bash
    npm install
    ```
2.  **Start development server**:
    ```bash
    npm run dev
    ```
    This starts the interactive client on port `3000` with the custom hot-reloaded Express backend.
3.  **Build and Compile for Production**:
    ```bash
    npm run build
    ```
    This bundles the frontend via Vite and compiles the custom Express server to `dist/server.cjs` using `esbuild`.
4.  **Start production server**:
    ```bash
    npm run start
    ```

---

## 📜 Development Conventions & Guidelines

*   **API Security**: All sensitive API keys (including `GEMINI_API_KEY`) run strictly on the server-side (`server.ts` or `src/rag/`) to guarantee safety. No credentials are leaked to the client browser.
*   **Local Persistence**: All workspaces, uploaded documents, conversation histories, and rolling memory summaries are saved in a local, transactional JSON database to survive server restarts.
*   **Icons**: Rendered using standard modern icons from `lucide-react`.
*   **Type Safety**: Heavily structured interfaces under `/src/types.ts` prevent runtime failures.
