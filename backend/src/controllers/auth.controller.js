import {
  createOfficer,
  getUserProfile,
  loginUser,
  logoutUser,
  registerCitizen,
} from '../services/auth.service.js';
import { defaultOfficialAuthService } from '../services/officialAuth.service.js';
import {
  validateCreateOfficerInput,
  validateLoginInput,
  validateOfficialUidLoginInput,
  validateRegisterInput,
} from '../utils/validators.js';

export async function register(req, res, next) {
  try {
    const input = validateRegisterInput(req.body);
    const user = await registerCitizen(input);

    res.status(201).json({
      status: 'ok',
      message: 'Citizen registered successfully',
      data: { user },
    });
  } catch (err) {
    next(err);
  }
}

export async function login(req, res, next) {
  try {
    const input = validateLoginInput(req.body);
    const result = await loginUser(input);

    res.status(200).json({
      status: 'ok',
      message: 'Login successful',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function logout(req, res, next) {
  try {
    await logoutUser(req.accessToken);

    res.status(200).json({
      status: 'ok',
      message: 'Logged out successfully',
    });
  } catch (err) {
    next(err);
  }
}

export async function getMe(req, res, next) {
  try {
    const profile = await getUserProfile(req.user.id, req.user.email);

    res.status(200).json({
      status: 'ok',
      data: { user: profile },
    });
  } catch (err) {
    next(err);
  }
}

export async function registerOfficer(req, res, next) {
  try {
    const input = validateCreateOfficerInput(req.body);
    const officer = await createOfficer(input);

    res.status(201).json({
      status: 'ok',
      message: 'Officer account created successfully',
      data: { user: officer },
    });
  } catch (err) {
    next(err);
  }
}

export async function loginOfficial(req, res, next) {
  try {
    const input = validateOfficialUidLoginInput(req.body);
    const result = await defaultOfficialAuthService.loginOfficial(input);

    res.status(200).json({
      status: 'ok',
      message: 'Official login successful',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function loginHod(req, res, next) {
  try {
    const input = validateOfficialUidLoginInput(req.body);
    const result = await defaultOfficialAuthService.loginHod(input);

    res.status(200).json({
      status: 'ok',
      message: 'HOD login successful',
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

export async function getOfficialMe(req, res) {
  res.status(200).json({
    status: 'ok',
    data: { user: req.official },
  });
}

export async function logoutOfficial(req, res) {
  defaultOfficialAuthService.revokeOfficialToken(req.accessToken);
  res.status(200).json({
    status: 'ok',
    message: 'Logged out successfully',
  });
}
