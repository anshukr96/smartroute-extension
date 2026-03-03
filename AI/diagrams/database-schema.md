This diagram illustrates the relational database schema for the AI Accountability Coach, showing the relationships between users, goals, milestones, action items, and daily check-ins.

```mermaid
erDiagram
    users ||--o{ goals : "has many"
    goals ||--o{ milestones : "breaks down into"
    milestones ||--o{ action_items : "contains"
    users ||--o{ daily_checkins : "performs"
    goals ||--o{ daily_checkins : "tracks progress for"

    users {
        integer id PK
        varchar email UK
        varchar password_hash
        varchar name
        time preferred_checkin_time
        timestamp created_at
        timestamp updated_at
    }

    goals {
        integer id PK
        integer user_id FK
        varchar title
        text description
        text execution_plan
        date deadline
        varchar status
        integer progress_percentage
        timestamp created_at
        timestamp updated_at
    }

    milestones {
        integer id PK
        integer goal_id FK
        varchar title
        text description
        date deadline
        boolean is_completed
        timestamp completed_at
        integer order_index
        timestamp created_at
        timestamp updated_at
    }

    action_items {
        integer id PK
        integer milestone_id FK
        varchar title
        boolean is_completed
        timestamp completed_at
        integer order_index
        timestamp created_at
        timestamp updated_at
    }

    daily_checkins {
        integer id PK
        integer user_id FK
        integer goal_id FK
        date checkin_date
        text accomplishments
        text blockers
        text next_steps
        text ai_feedback
        timestamp completed_at
        timestamp created_at
    }
```