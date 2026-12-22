import os
from datetime import datetime, timezone

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

load_dotenv()

app = FastAPI(
    title="JanMitra AI Service",
    description="AI-assisted citizen grievance classification and routing service",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("BACKEND_URL", "http://localhost:5000")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def read_root():
    return {
        "service": "janmitra-ai-service",
        "message": "JanMitra AI Service is running",
    }


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "janmitra-ai-service",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
