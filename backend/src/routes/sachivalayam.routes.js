import { Router } from 'express';
import {
  getNearestSachivalayam,
  getOfficersForSachivalayam,
  getSachivalayamById,
  getSachivalayams,
} from '../controllers/sachivalayam.controller.js';

const router = Router();

router.get('/nearest', getNearestSachivalayam);
router.get('/', getSachivalayams);
router.get('/:id', getSachivalayamById);
router.get('/:id/officers', getOfficersForSachivalayam);

export default router;
