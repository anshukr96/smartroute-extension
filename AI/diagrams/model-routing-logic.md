This diagram illustrates SmartRoute's intelligent model routing system, showing how prompts are automatically routed to the most cost-effective AI model based on task complexity and type.

```mermaid
flowchart TD
    subgraph "Input Analysis"
        A[Receive PromptRequest<br/>userMessage + context]
        B[ClassifierAgent analyzes<br/>task type & complexity]
    end

    subgraph "Task Classification"
        C{Task Type?}
        C -->|feature_build| D[Complexity routing]
        C -->|bug_fix| D
        C -->|refactor| D
        C -->|architecture| D
        C -->|brainstorm| E[Creative routing]
        C -->|explain| E
        C -->|boilerplate| F[Simple routing]
        C -->|review| G[Review routing]
        C -->|test_write| H[Test routing]
        C -->|docs| I[Documentation routing]
    end

    subgraph "Complexity Tiers"
        D --> J{Tier 1<br/>Simple tasks}
        D --> K{Tier 2<br/>Medium complexity}
        D --> L{Tier 3<br/>High complexity}
    end

    subgraph "Routing Decisions"
        J --> M[Fastest/cheapest model<br/>GPT-4o-mini, Claude Haiku]
        K --> N[Balanced performance/cost<br/>GPT-4o, Claude Sonnet]
        L --> O[Best performance<br/>Claude Opus, GPT-4 Turbo]

        E --> P[Creative models<br/>Claude Sonnet, GPT-4o]
        F --> Q[Basic models<br/>Any fast model]
        G --> R[Careful analysis models<br/>Claude Opus, GPT-4]
        H --> S[Test generation models<br/>Claude Sonnet]
        I --> T[Documentation models<br/>Claude Sonnet]
    end

    subgraph "Provider Selection"
        U[Anthropic<br/>Claude models]
        V[OpenAI<br/>GPT models]
        W[Google<br/>Gemini models]
        X[OpenRouter<br/>Multi-provider]
    end

    subgraph "Cost Optimization"
        Y[Token usage estimation]
        Z[Historical performance data]
        AA[Real-time pricing]
        BB[Route to lowest cost<br/>for required capability]
    end

    subgraph "Fallback Logic"
        CC{Primary model fails?}
        CC -->|No| DD[Use selected model]
        CC -->|Yes| EE[Try backup model<br/>in same tier]
        EE --> FF{Backup works?}
        FF -->|Yes| GG[Use backup model]
        FF -->|No| HH[Escalate to higher tier]
    end

    %% Flow connections
    A --> B
    B --> C

    M --> U
    M --> V
    M --> W
    N --> U
    N --> V
    O --> U
    O --> V
    P --> U
    P --> V
    Q --> U
    Q --> V
    Q --> W
    R --> U
    R --> V
    S --> U
    T --> U

    U --> Y
    V --> Y
    W --> Y
    X --> Y

    Y --> Z
    Z --> AA
    AA --> BB
    BB --> CC

    CC --> DD
    EE --> FF
    FF --> GG
    HH --> O
```