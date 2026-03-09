import express from 'express';
import { listPlans, purchaseCredits } from '../controllers/billingController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.get('/billing/plans', listPlans);
router.post('/billing/purchase', protect, purchaseCredits);

export default router;

