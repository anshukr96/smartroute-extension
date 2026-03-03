This diagram shows the component hierarchy and dependencies in the React timer application, illustrating the parent-child relationships and state management flow.

```mermaid
graph TD
    subgraph "Root Component"
        A[App.jsx<br/>Main application component<br/>State: totalTimer array]
    end

    subgraph "Child Components"
        B[Counter.jsx<br/>Individual timer component<br/>Receives no props from parent]
    end

    subgraph "State Management"
        C[useState: totalTimer<br/>Array of timer identifiers<br/>Initial: [1]]
        D[addTimer function<br/>Adds new timer to array<br/>Triggers re-render]
    end

    subgraph "Event Handlers"
        E[onClick: addTimer<br/>Button click handler<br/>Updates totalTimer state]
    end

    subgraph "Rendering Logic"
        F[Array.map()<br/>Renders Counter for each timer<br/>Key: array index]
        G[Dynamic Counter instances<br/>One per timer in array]
    end

    %% Component relationships
    A --> B
    A --> C
    A --> D
    A --> E
    A --> F
    F --> G

    %% State flow
    C -.-> D
    D -.-> E
    E -.-> C

    %% Rendering flow
    C -.-> F
    F -.-> B

    %% Styling
    H[App.css<br/>Global styles]
    I[Counter component styles<br/>Scoped to component]

    A --> H
    B --> I
```