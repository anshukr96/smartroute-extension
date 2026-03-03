This diagram illustrates the data flow and storage architecture in SmartRoute, showing how usage data, feedback, and configuration are stored and used to improve routing decisions.

```mermaid
graph TD
    subgraph "Data Sources"
        A[User Prompts<br/>Raw input messages]
        B[File Context<br/>Project files & code]
        C[User Feedback<br/>Thumbs up/down ratings]
        D[API Responses<br/>Token counts & costs]
        E[Model Performance<br/>Response times & quality]
    end

    subgraph "Processing Pipeline"
        F[ClassifierAgent<br/>Task type & complexity]
        G[ContextManagerAgent<br/>Content compression]
        H[PromptEngineerAgent<br/>Prompt optimization]
        I[UsageLoggerAgent<br/>Metrics collection]
        J[FeedbackAgent<br/>Rating processing]
    end

    subgraph "Storage Layer"
        K[(Local Database<br/>SQLite/IndexedDB)]
        L[TokenUsageRecord<br/>timestamp, provider, model<br/>prompt_tokens, completion_tokens<br/>taskType, tier, feedback]
        M[KnowledgeBase<br/>Best practices by provider]
        N[Configuration<br/>Model preferences & settings]
    end

    subgraph "Analytics Engine"
        O[Usage Summary<br/>Daily/weekly/monthly totals]
        P[Model Distribution<br/>Usage by provider/model]
        Q[Routing Accuracy<br/>Positive feedback %]
        R[Cost Savings<br/>Tokens saved vs baseline]
        S[Performance Metrics<br/>Response times by model]
    end

    subgraph "Decision Engine"
        T[Model Router<br/>Routing decisions]
        U[Historical Data<br/>Past performance]
        V[Real-time Pricing<br/>Current API costs]
        W[User Preferences<br/>Model priorities]
    end

    subgraph "Output"
        X[Optimized Prompts<br/>To AI providers]
        Y[Analytics Dashboard<br/>Usage reports]
        Z[Smart Routing<br/>Cost-effective model selection]
    end

    %% Data flow
    A --> F
    B --> G
    C --> J
    D --> I
    E --> I

    F --> H
    G --> H
    H --> I
    I --> K
    J --> K

    K --> L
    K --> M
    K --> N

    L --> O
    L --> P
    L --> Q
    L --> R
    L --> S

    O --> T
    P --> T
    Q --> T
    R --> T
    S --> T
    U --> T
    V --> T
    W --> T

    T --> X
    T --> Z
    O --> Y
    P --> Y
    Q --> Y
    R --> Y
    S --> Y

    %% Feedback loop
    Z -.-> D
    X -.-> D
    D -.-> I
    I -.-> K
    K -.-> U
    U -.-> T
```