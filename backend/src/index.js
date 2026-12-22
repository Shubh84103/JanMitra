import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import authRouter from './routes/auth.js';
import grievancesRouter from './routes/grievances.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(
  cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  })
);
app.use(express.json());

app.get('/', (_req, res) => {
  res.json({
    service: 'janmitra-backend',
    message: 'JanMitra Backend API is running',
  });
});

app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'janmitra-backend',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRouter);
app.use('/api/grievances', grievancesRouter);

app.listen(PORT, () => {
  console.log(`JanMitra backend listening on http://localhost:${PORT}`);
});
