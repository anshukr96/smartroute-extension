This diagram illustrates the SmartRoute extension's agent orchestration flow, showing how user prompts are processed through multiple AI agents to optimize token usage and route to the most cost-effective model.

```mermaid
sequenceDiagram
    participant U as User
    participant O as OrchestratorAgent
    participant C as ClassifierAgent
    participant PE as PromptEngineerAgent
    participant CM as ContextManagerAgent
    participant UL as UsageLoggerAgent
    participant MR as ModelRouter
    participant AI as AI Provider

    %% Initial prompt processing
    U->>O: Submit prompt request<br/>{userMessage, files, projectContext}
    O->>C: Classify task type & complexity<br/>analyze userMessage
    C->>C: Determine TaskType & ComplexityTier
    C-->>O: ClassificationResult<br/>{taskType, complexityTier, confidence}

    %% Context optimization
    O->>CM: Compress context<br/>analyze files & projectContext
    CM->>CM: Remove redundant information<br/>summarize large files
    CM-->>O: Optimized context chunks<br/>{contextChunks, tokensSaved}

    %% Prompt engineering
    O->>PE: Engineer optimized prompt<br/>based on taskType & context
    PE->>PE: Craft system prompt & user message<br/>remove unnecessary details
    PE-->>O: OptimizedRequest<br/>{systemPrompt, userMessage, contextChunks}

    %% Model routing decision
    O->>MR: Get routing decision<br/>based on complexityTier & taskType
    MR->>MR: Select provider & model<br/>consider cost & capabilities
    MR-->>O: RoutingDecision<br/>{provider, model, tier}

    %% Execute request
    O->>AI: Send optimized prompt<br/>to selected AI provider
    AI-->>O: Streaming response<br/>{tokens, completion}

    %% Logging & feedback
    O->>UL: Log usage record<br/>{tokens, provider, model, savings}
    UL->>UL: Store TokenUsageRecord<br/>in local database
    UL-->>O: usageRecordId

    %% Response handling
    O-->>U: Stream response to user<br/>with routing info & savings

    %% Feedback collection (async)
    U->>O: Provide thumbs up/down feedback
    O->>UL: Update feedback rating<br/>in usage record
    UL->>UL: Calculate routing accuracy<br/>for future decisions
```