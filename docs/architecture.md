# JanMitra Architecture Overview

JanMitra is structured as a modular monorepo with three independent services so three developers can work in parallel on separate GitHub branches without merge conflicts.

## Modules & Branch Ownership

| Directory | Stack | Default Port | Suggested Branch | Responsibility |
|---|---|---|---|---|
| `frontend/` | React + Vite | `5173` | `feat/frontend` | Citizen portal UI, grievance submission, status tracking |
| `backend/` | Node.js + Express | `5000` | `feat/backend` | REST API, auth, Supabase PostgreSQL persistence, orchestration |
| `ai-service/` | Python + FastAPI | `8000` | `feat/ai-service` | NLP/LLM grievance classification, urgency scoring, department routing |
| `docs/` | Markdown | — | shared | Architecture, API contracts, database schema |

## Planned Data Flow

1. **Citizen** submits a grievance via `frontend/`.
2. `frontend/` sends the request to `backend/` (Express API).
3. `backend/` calls `ai-service/` (FastAPI) to classify category, priority, and target department.
4. `backend/` persists the grievance and routing metadata in **Supabase PostgreSQL**.
