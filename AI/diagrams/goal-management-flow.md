This diagram shows the complete user journey for creating and managing goals in the AI Accountability Coach, from initial intake through milestone creation and progress tracking.

```mermaid
flowchart TD
    subgraph "Goal Intake Phase"
        U1[User visits goal intake page]
        U2[User describes goal in natural language]
        AI1[AI Coach asks clarifying questions]
        U3[User provides more details]
        AI2[AI generates structured goal with execution plan]
        U4[User reviews and approves goal]
    end

    subgraph "Goal Creation Phase"
        API1[POST /api/goals/create<br/>Save goal to database]
        DB1[Insert goal record<br/>users ← goals]
        API2[Return goal ID and details]
    end

    subgraph "Milestone Breakdown Phase"
        AI3[AI analyzes execution plan]
        AI4[AI creates milestones<br/>goals ← milestones]
        API3[POST /api/goals/:id/milestones<br/>Save milestones]
        DB2[Insert milestone records]
    end

    subgraph "Action Items Phase"
        AI5[AI breaks milestones into action items<br/>milestones ← action_items]
        API4[POST /api/milestones/:id/actions<br/>Save action items]
        DB3[Insert action item records]
    end

    subgraph "Progress Tracking Phase"
        U5[User completes action items]
        U6[User marks milestones complete]
        API5[PUT /api/goals/:id<br/>Update progress percentage]
        DB4[Update goal progress]
    end

    subgraph "Daily Check-ins"
        CRON1[Cron job triggers daily check-in]
        U7[User receives check-in reminder]
        U8[User starts check-in conversation]
        AI6[AI Coach reviews progress<br/>analyzes blockers]
        U9[User reports accomplishments & blockers]
        AI7[AI provides feedback & next steps]
        API6[POST /api/checkins/complete<br/>Save check-in record]
        DB5[Insert daily_checkin record<br/>users ← daily_checkins<br/>goals ← daily_checkins]
    end

    subgraph "Goal Completion"
        U10[All milestones completed]
        API7[PUT /api/goals/:id<br/>status = 'completed']
        DB6[Update goal status]
        U11[User receives completion celebration]
    end

    %% Flow connections
    U1 --> U2
    U2 --> AI1
    AI1 --> U3
    U3 --> AI2
    AI2 --> U4
    U4 --> API1

    API1 --> DB1
    DB1 --> API2
    API2 --> AI3

    AI3 --> AI4
    AI4 --> API3
    API3 --> DB2
    DB2 --> AI5

    AI5 --> API4
    API4 --> DB3
    DB3 --> U5

    U5 --> U6
    U6 --> API5
    API5 --> DB4
    DB4 --> CRON1

    CRON1 --> U7
    U7 --> U8
    U8 --> AI6
    AI6 --> U9
    U9 --> AI7
    AI7 --> API6
    API6 --> DB5
    DB5 --> U10

    U10 --> API7
    API7 --> DB6
    DB6 --> U11
```