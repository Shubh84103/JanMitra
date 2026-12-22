import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { checkDatabaseHealth } from './config/supabase.js';
import { createRateLimiter } from './middleware/rateLimit.middleware.js';
import analyticsRoutes from './routes/analytics.routes.js';
import assignmentRoutes from './routes/assignment.routes.js';
import authRoutes from './routes/auth.routes.js';
import complaintRoutes from './routes/complaint.routes.js';
import departmentRoutes from './routes/department.routes.js';
import hodDashboardRoutes from './routes/hodDashboard.routes.js';
import notificationRoutes from './routes/notification.routes.js';
import officerRoutes from './routes/officer.routes.js';
import officialDashboardRoutes from './routes/officialDashboard.routes.js';
import sachivalayamRoutes from './routes/sachivalayam.routes.js';
import verificationRoutes from './routes/verification.routes.js';
import { errorHandler, notFoundHandler } from './utils/errors.js';

const app = express();
app.disable('x-powered-by');

const allowedOrigins = (
  process.env.FRONTEND_URL || 'http://localhost:5173,http://127.0.0.1:5173'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.use(
  cors({
    origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);
app.use(express.json({ limit: '1mb' }));

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many authentication requests, please try again later.',
});

const writeRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: 'Too many write requests, please try again later.',
});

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

app.get('/api/db-health', async (_req, res) => {
  try {
    await checkDatabaseHealth();
    res.status(200).json({
      status: 'ok',
      service: 'janmitra-backend',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Database health check failed:', error.message);
    res.status(503).json({
      status: 'error',
      service: 'janmitra-backend',
      database: 'disconnected',
      message: 'Database connectivity check failed',
      timestamp: new Date().toISOString(),
    });
  }
});

app.use('/api/auth', authRateLimiter, authRoutes);
app.use('/api/complaints', writeRateLimiter, complaintRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/officers', officerRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/sachivalayams', sachivalayamRoutes);
app.use('/api/official', officialDashboardRoutes);
app.use('/api/hod', hodDashboardRoutes);
app.use('/api/grievances', verificationRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
