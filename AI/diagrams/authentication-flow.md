This diagram shows the user authentication flow for the AI Accountability Coach application, including signup, login, and JWT token validation processes.

```mermaid
sequenceDiagram
    participant U as User
    participant F as Frontend
    participant A as Auth API
    participant DB as Database
    participant J as JWT Middleware

    %% Signup Flow
    rect rgb(240, 248, 255)
        U->>F: Click "Sign Up"
        F->>A: POST /api/auth/signup<br/>{email, password, name}
        A->>A: Validate input & email format
        A->>DB: Check if user exists
        DB-->>A: User exists check result
        alt User doesn't exist
            A->>A: Hash password with bcrypt
            A->>DB: INSERT new user
            DB-->>A: User created
            A->>A: Generate JWT token
            A-->>F: 201 Created<br/>{token, user}
            F->>F: Store token in localStorage
            F-->>U: Redirect to dashboard
        else User exists
            A-->>F: 409 Conflict<br/>"User already exists"
        end
    end

    %% Login Flow
    rect rgb(255, 248, 240)
        U->>F: Enter credentials & login
        F->>A: POST /api/auth/login<br/>{email, password}
        A->>DB: SELECT user by email
        DB-->>A: User data
        alt User found
            A->>A: Compare password hash
            alt Password matches
                A->>A: Generate JWT token
                A-->>F: 200 OK<br/>{token, user}
                F->>F: Store token in localStorage
                F-->>U: Redirect to dashboard
            else Password doesn't match
                A-->>F: 401 Unauthorized<br/>"Invalid credentials"
            end
        else User not found
            A-->>F: 401 Unauthorized<br/>"Invalid credentials"
        end
    end

    %% Protected Route Access
    rect rgb(248, 255, 248)
        U->>F: Access protected page
        F->>F: Check for stored token
        alt Token exists
            F->>A: GET /api/goals<br/>Authorization: Bearer {token}
            A->>J: Validate JWT token
            J-->>A: Token valid/ decoded user info
            A->>DB: Query user goals
            DB-->>A: Goals data
            A-->>F: 200 OK<br/>{goals}
            F-->>U: Display goals
        else No token
            F-->>U: Redirect to login
        end
    end
```