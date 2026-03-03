This diagram shows the user interface flow and interactions within the SmartRoute VS Code extension, illustrating how users interact with the chat panel, dashboard, and admin controls.

```mermaid
stateDiagram-v2
    [*] --> Idle: Extension activated

    state "Main Interface" as Main {
        [*] --> ChatView
        ChatView --> ChatView: User types prompt
        ChatView --> Processing: Submit prompt
        Processing --> Streaming: Orchestrator processes
        Streaming --> ChatView: Display response
        Streaming --> Error: API failure
        Error --> ChatView: Show error message

        ChatView --> DashboardView: Click dashboard button
        DashboardView --> ChatView: Click back to chat

        ChatView --> AdminView: Admin command
        AdminView --> ChatView: Click back

        note right of ChatView
            Main chat interface
            Shows routing decisions
            Token savings display
        end note

        note right of DashboardView
            Usage analytics
            Cost savings reports
            Model performance stats
        end note

        note right of AdminView
            Configuration settings
            Model testing
            Debug information
        end note
    }

    Idle --> Main: User opens chat panel
    Main --> Idle: User closes panel

    state Processing {
        [*] --> Classify: Analyze prompt
        Classify --> Optimize: Compress context
        Optimize --> Route: Select model
        Route --> Execute: Send to AI
        Execute --> [*]
    }

    state Streaming {
        [*] --> Receive: Get response tokens
        Receive --> Display: Show in UI
        Display --> Complete: Response finished
        Complete --> Feedback: Wait for rating
        Feedback --> [*]
    }

    state Error {
        [*] --> Detect: Error occurred
        Detect --> Fallback: Try backup model
        Fallback --> Success: Backup works
        Fallback --> Fail: Show error
        Success --> [*]
        Fail --> [*]
    }
```