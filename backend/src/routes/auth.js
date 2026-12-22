import express from 'express';
import {
  createCitizenAccount,
  createSessionToken,
  findCitizenByPhone,
  getDatabaseConfig,
  getPublicDatabaseStatus,
} from '../utils/citizenStore.js';
import {
  getOtpConfig,
  getPublicOtpStatus,
  normalizePhoneNumber,
  requestOtp,
  verifyOtp,
} from '../utils/otpService.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const router = express.Router();

// Non-secret diagnostic status endpoint for SMS provider & database readiness.
router.get('/otp/status', (_req, res) => {
  res.status(200).json({
    ...getPublicOtpStatus(),
    database: getPublicDatabaseStatus(),
  });
});

// Send or resend a real 6-digit OTP via the configured SMS provider.
// For registration, checks for an existing account first when DB is configured
// so duplicate mobile numbers are rejected before sending an SMS.
router.post('/otp/send', async (req, res) => {
  try {
    const { phone, purpose } = req.body || {};
    const normalizedPurpose = purpose === 'login' ? 'login' : 'register';
    const otpConfig = getOtpConfig();
    const phoneCheck = normalizePhoneNumber(phone, otpConfig.defaultCountryCode);

    if (!phoneCheck.valid) {
      return res.status(400).json({
        code: 'INVALID_PHONE',
        message: phoneCheck.error,
      });
    }

    if (normalizedPurpose === 'register' && getDatabaseConfig().configured) {
      const lookup = await findCitizenByPhone(phoneCheck.normalized);
      if (!lookup.ok) {
        return res.status(lookup.httpStatus).json({
          code: lookup.code,
          message: lookup.message,
        });
      }
      if (lookup.citizen) {
        return res.status(409).json({
          code: 'DUPLICATE_PHONE',
          message:
            'A citizen account with this mobile number already exists. Please sign in instead.',
        });
      }
    }

    const result = await requestOtp({ rawPhone: phone, purpose: normalizedPurpose });

    if (!result.ok) {
      return res.status(result.httpStatus).json({
        code: result.code,
        message: result.message,
        ...(typeof result.retryAfterSeconds === 'number'
          ? { retryAfterSeconds: result.retryAfterSeconds }
          : {}),
      });
    }

    return res.status(200).json(result.data);
  } catch (err) {
    console.error('Error in POST /api/auth/otp/send:', err);
    return res.status(500).json({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Unexpected server error while sending OTP.',
    });
  }
});

// Verify OTP and create the citizen account in Supabase PostgreSQL (no password stored).
// Only creates an account AFTER real backend OTP verification succeeds.
router.post('/register/verify-otp', async (req, res) => {
  try {
    const { fullName, phone, email, otp, preferredLanguage } = req.body || {};

    if (typeof fullName !== 'string' || fullName.trim().length < 2) {
      return res.status(400).json({
        code: 'INVALID_FULL_NAME',
        message: 'Full name is required (at least 2 characters).',
      });
    }

    const trimmedEmail = typeof email === 'string' ? email.trim() : '';
    if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
      return res.status(400).json({
        code: 'INVALID_EMAIL',
        message: 'Please enter a valid email address.',
      });
    }

    const verification = verifyOtp({
      rawPhone: phone,
      otp,
      purpose: 'register',
    });

    if (!verification.ok) {
      return res.status(verification.httpStatus).json({
        code: verification.code,
        message: verification.message,
        ...(typeof verification.attemptsRemaining === 'number'
          ? { attemptsRemaining: verification.attemptsRemaining }
          : {}),
      });
    }

    const created = await createCitizenAccount({
      fullName: fullName.trim(),
      phone: verification.phone,
      email: trimmedEmail || null,
      preferredLanguage: typeof preferredLanguage === 'string' ? preferredLanguage : 'en',
    });

    if (!created.ok) {
      return res.status(created.httpStatus).json({
        code: created.code,
        message: created.message,
        otpVerified: true,
        accountPersisted: false,
      });
    }

    const sessionToken = createSessionToken(created.citizen);
    return res.status(201).json({
      status: 'registered',
      otpVerified: true,
      accountPersisted: true,
      sessionToken,
      user: created.citizen,
      message: 'Citizen account created and verified successfully.',
    });
  } catch (err) {
    console.error('Error in POST /api/auth/register/verify-otp:', err);
    return res.status(500).json({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Unexpected server error while completing registration.',
    });
  }
});

export default router;
