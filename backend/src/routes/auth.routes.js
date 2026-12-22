import { Router } from 'express';
import {
  getMe,
  getOfficialMe,
  login,
  loginHod,
  loginOfficial,
  logout,
  logoutOfficial,
  register,
  registerOfficer,
} from '../controllers/auth.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { authenticateOfficial } from '../middleware/officialAuth.middleware.js';

const router = Router();

// Public routes
router.post('/register', register);
router.post('/login', login);
router.post('/official/login', loginOfficial);
router.post('/hod/login', loginHod);

// Official / HOD portal authenticated routes
router.get('/official/me', authenticateOfficial, getOfficialMe);
router.post('/official/logout', authenticateOfficial, logoutOfficial);

// Authenticated citizen/Supabase routes
router.post('/logout', authenticate, logout);
router.get('/me', authenticate, getMe);

// Admin-only routes
router.post('/officers', authenticate, authorize('admin'), registerOfficer);

export default router;
