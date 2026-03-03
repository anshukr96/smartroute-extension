This diagram shows the REST API endpoints and their handlers for the AI Accountability Coach application, organized by functional area.

```mermaid
graph TD
    subgraph "Authentication Routes (/api/auth)"
        A1[POST /signup<br/>Create new user account<br/>routes/auth.js:32]
        A2[POST /login<br/>Authenticate user & return JWT<br/>routes/auth.js:95]
    end

    subgraph "Goals Routes (/api/goals)"
        G1[POST /intake<br/>AI-guided goal intake conversation<br/>routes/goals.js:18]
        G2[POST /create<br/>Create goal with AI execution plan<br/>routes/goals.js:70]
        G3[GET /<br/>Get user's goals<br/>routes/goals.js:140]
        G4[GET /:id<br/>Get specific goal with milestones<br/>routes/goals.js:170]
        G5[PUT /:id<br/>Update goal<br/>routes/goals.js:210]
        G6[DELETE /:id<br/>Delete goal<br/>routes/goals.js:250]
        G7[POST /:id/milestones<br/>Add milestone to goal<br/>routes/goals.js:280]
        G8[PUT /milestones/:id<br/>Update milestone<br/>routes/goals.js:320]
        G9[DELETE /milestones/:id<br/>Delete milestone<br/>routes/goals.js:360]
        G10[POST /milestones/:id/actions<br/>Add action item<br/>routes/goals.js:390]
    end

    subgraph "Check-ins Routes (/api/checkins)"
        C1[POST /start<br/>Start daily check-in conversation<br/>routes/checkins.js:18]
        C2[POST /continue<br/>Continue check-in conversation<br/>routes/checkins.js:60]
        C3[POST /complete<br/>Complete check-in & save<br/>routes/checkins.js:100]
        C4[GET /history<br/>Get check-in history<br/>routes/checkins.js:140]
    end

    subgraph "Middleware"
        M1[authenticateToken<br/>JWT validation<br/>middleware/auth.js]
        M2[CORS<br/>Cross-origin requests<br/>server.js:18]
        M3[express.json<br/>JSON parsing<br/>server.js:19]
    end

    subgraph "Server Setup"
        S1[Express App<br/>server.js:15]
        S2[Static Files<br/>public/ directory<br/>server.js:22]
        S3[Health Check<br/>GET /health<br/>server.js:30]
    end

    %% Route connections
    S1 --> A1
    S1 --> A2
    S1 --> G1
    S1 --> G2
    S1 --> G3
    S1 --> G4
    S1 --> G5
    S1 --> G6
    S1 --> G7
    S1 --> G8
    S1 --> G9
    S1 --> G10
    S1 --> C1
    S1 --> C2
    S1 --> C3
    S1 --> C4

    %% Middleware connections
    A1 --> M1
    A2 --> M1
    G1 --> M1
    G2 --> M1
    G3 --> M1
    G4 --> M1
    G5 --> M1
    G6 --> M1
    G7 --> M1
    G8 --> M1
    G9 --> M1
    G10 --> M1
    C1 --> M1
    C2 --> M1
    C3 --> M1
    C4 --> M1

    S1 --> M2
    S1 --> M3
    S1 --> S2
    S1 --> S3
```