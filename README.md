# JanMitra


**AI-Assisted Citizen Grievance Classification and Routing**

JanMitra is a modular hackathon project designed so three developers can build the **Frontend**, **Backend**, and **AI Service** independently on separate GitHub branches.

## Project Structure

```text
JanMitra/
  frontend/     # React + Vite (port 5173)
  backend/      # Node.js + Express (port 5000)
  ai-service/   # Python + FastAPI (port 8000)
  docs/         # Architecture and design documentation
```

Database: **Supabase PostgreSQL** (configured via environment variables in `.env`).

---

## Prerequisites

- **Node.js** (v18+ recommended) and **npm**
- **Python** (3.10+ recommended) and **pip**
- **Supabase** project credentials (for later database integration)

---

## Local Setup & Execution

Each module is self-contained with its own dependencies and `.env.example`.

### 1. Frontend (`frontend/`)

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

- Runs at: `http://localhost:5173`

### 2. Backend (`backend/`)

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

- Runs at: `http://localhost:5000`
- Health check: `GET http://localhost:5000/health`

### 3. AI Service (`ai-service/`)

```bash
cd ai-service
cp .env.example .env
python -m venv .venv
```

Activate the virtual environment:

- **Windows (PowerShell):** `.venv\Scripts\Activate.ps1`
- **Windows (CMD):** `.venv\Scripts\activate.bat`
- **macOS / Linux:** `source .venv/bin/activate`

Install dependencies and start the server:

```bash
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

- Runs at: `http://localhost:8000`
- Health check: `GET http://localhost:8000/health`
- Interactive API docs: `http://localhost:8000/docs`


## Team Git Workflow (3 Parallel Branches)

- `main` — stable integration branch
- `feat/frontend` — changes scoped to `frontend/`
- `feat/backend` — changes scoped to `backend/`
- `feat/ai-service` — changes scoped to `ai-service/`

Digital Public Infrastructure powered by AI
 ffa568474a08824871bc9f033a4fcd30565df3d7
