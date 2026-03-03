This diagram shows the architecture of SmartRoute's agent system, illustrating the relationships and data flow between different specialized agents that work together to optimize AI interactions.

```mermaid
graph TD
    subgraph "Core Agents"
        O[OrchestratorAgent<br/>Central coordinator<br/>Manages request lifecycle]
        C[ClassifierAgent<br/>Task classification<br/>Determines task type & complexity]
        PE[PromptEngineerAgent<br/>Prompt optimization<br/>Crafts efficient prompts]
        CM[ContextManagerAgent<br/>Context compression<br/>Reduces token usage]
        UL[UsageLoggerAgent<br/>Usage tracking<br/>Logs tokens & costs]
        FA[FeedbackAgent<br/>Feedback processing<br/>Learns from user ratings]
    end

    subgraph "Infrastructure"
        MR[ModelRouter<br/>Provider management<br/>Routes to optimal models]
        DB[(Local Database<br/>SQLite/IndexedDB<br/>Usage records & feedback)]
    end

    subgraph "UI Components"
        CP[ChatPanel<br/>User interface<br/>Main interaction point]
        DP[DashboardPanel<br/>Analytics view<br/>Usage statistics]
        AP[AdminPanel<br/>Admin controls<br/>Configuration & testing]
    end

    subgraph "External Services"
        Anthropic[Anthropic API<br/>Claude models]
        OpenAI[OpenAI API<br/>GPT models]
        Google[Google AI<br/>Gemini models]
        OpenRouter[OpenRouter<br/>Multi-provider routing]
    end

    %% Agent relationships
    O --> C
    O --> PE
    O --> CM
    O --> UL
    O --> FA
    O --> MR

    C --> MR
    FA --> UL

    %% Data flow
    UL --> DB
    FA --> DB

    %% UI connections
    CP --> O
    DP --> UL
    AP --> MR
    AP --> PE
    AP --> O

    %% External API connections
    MR --> Anthropic
    MR --> OpenAI
    MR --> Google
    MR --> OpenRouter

    %% Data flow arrows
    O -.-> UL
    UL -.-> DB
    FA -.-> DB
    DB -.-> MR
    DB -.-> O
```