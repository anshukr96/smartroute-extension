# Changelog

All notable changes to **SmartRoute** are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/) and this project adheres to [Semantic Versioning](https://semver.org/).

---

## [0.2.0] — 2026-03-03

### Added

#### Streaming UX
- **Markdown rendering during streaming** — assistant responses now render as formatted HTML in real time (fenced code blocks, inline code, bold, italic, h1–h3 headers, unordered lists, links). A minimal inline renderer (~80 lines) is bundled directly in the webview script with no external dependencies.
- **Stop generation button** — the Send button transforms into a red Stop button while a response is streaming. Clicking it aborts the in-progress request via `AbortController` and appends `[stopped]` to the partial response.
- **"Thinking…" placeholder** — an italicised, dimmed "Thinking…" label is shown in the assistant bubble before the first token arrives, giving immediate feedback that the request is in flight.
- **XSS-safe rendering** — all model output is HTML-escaped before markdown patterns are applied. Only `http`/`https` links are rendered as anchors; all other URL schemes are replaced with `#`.
- **AbortSignal threading** — `PromptRequest` and `ModelCallOptions` now carry an optional `signal?: AbortSignal`. Each provider's streaming loop (`callAnthropic`, `callOpenAI`, `callOpenRouter`, `callGoogle`) checks `signal.aborted` before each iteration and exits cleanly, calling `onDone` with whatever tokens accumulated.

#### Per-file context pinning
- **Per-file context pinning** — pin any file so it is always included in every SmartRoute request, regardless of which file is open in the editor. Pinned files persist across VS Code restarts (backed by workspace state).
  - `SmartRoute: Pin File for Context` command — pins the active editor file; also available via right-click in the Explorer and editor tab context menus.
  - `SmartRoute: Unpin File` command — opens a QuickPick list of pinned files to remove.
  - Pinned files tray in the chat panel — shows pinned file chips with one-click unpin (`x`) and a `+ Pin current file` button; hidden when no files are pinned.

---

## [0.1.0] — 2026-02-22

### Added

#### Core Routing
- **3-tier smart routing engine** — classifies every prompt into Simple / Medium / Complex and dispatches to the cheapest capable model
- **Multi-provider support** — Anthropic (Claude Haiku 4.5 / Sonnet 4.6 / Opus 4.6), OpenAI (GPT-4o mini / GPT-4o / o3), Google (Gemini Flash / Pro / Ultra), OpenRouter gateway
- **Classifier Agent** — LLM-based classifier returning `{ taskType, tier, confidence }` with prefix hint support (`@research`, `@plan`, `@build`, `@fix`, `@review`)
- **Orchestrator Agent** — central coordinator that pipelines Classifier → Prompt Engineer → Context Manager → Model Router → Usage Logger → Feedback Agent

#### Context Optimisation
- **Context Compression** — strips code comments, normalizes whitespace, deduplicates unchanged files before every API call
- **Conversation Windowing** — maintains sliding history per tier (Tier 1: 3 turns, Tier 2: 6 turns, Tier 3: 10 turns) to prevent context bloat
- **Prompt Engineer Agent** — generates optimised system prompts per task type and tier

#### Research & Learning
- **Research Sub-Agent** — weekly scrape of live Anthropic, OpenAI, and Google developer documentation to keep system prompts current
- **Knowledge Base caching** — prompts best-practices stored in `.smartroute/prompt-knowledge-base.json`, auto-refreshed weekly

#### Analytics & Feedback
- **Usage Logger Agent** — records token counts, model used, task type, and timestamp for every interaction (no prompt content)
- **Real-time Dashboard** — Chart.js powered webview showing daily/weekly/monthly token spend, model distribution, and estimated cost savings vs. always using Tier 3
- **Feedback Agent** — thumbs up/down on every response; 👎 triggers automatic re-route to the next tier and logs calibration data

#### Admin & Configuration
- **Admin Panel** — manage API keys, set daily token budgets, configure routing overrides, and set optional org telemetry endpoint
- **Secure API key storage** — all keys stored in VS Code's encrypted `SecretStorage` (never written to disk)
- **Routing overrides** — pin any `taskType` to a specific model via settings JSON
- **Budget alerts** — daily token budget enforcement with configurable per-developer cap

#### UI
- **Copilot-style Chat Panel** — activity bar entry with `⚡ SmartRoute` icon, accessible via `Ctrl+Shift+A` / `Cmd+Shift+A`
- **Activity Bar integration** — dedicated SmartRoute container in the VS Code sidebar
- **Status bar indicator** — shows current routing tier for the active session

#### Developer Experience
- TypeScript source with strict mode enabled
- esbuild bundler for fast development iteration and minified production output
- `.vscodeignore` configured to keep VSIX lean (source files excluded)
- `.smartroute/` workspace directory for local usage data (gitignored by default)

---

## Roadmap

Planned for future releases:

- **[0.3.0]** Team dashboard — aggregate token spend across org via telemetry endpoint
- **[0.3.0]** Prompt caching support (Anthropic prompt caching API)
- **[0.4.0]** JetBrains IDE plugin (IntelliJ / PyCharm)
- **[1.0.0]** GA release with full test suite and Marketplace verification badge
