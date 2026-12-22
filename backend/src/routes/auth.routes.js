import { Router } from 'express';
import {
  getMe,
  login,
  logout,
  register,
  registerOfficer,
} from '../controllers/auth.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';

const router = Router();

// Public routes
router.post('/register', register);
router.post('/login', login);

// Authenticated routes
router.post('/logout', authenticate, logout);
router.get('/me', authenticate, getMe);

// Admin-only routes
router.post('/officers', authenticate, authorize('admin'), registerOfficer);

export default router;
