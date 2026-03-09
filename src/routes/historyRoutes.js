import express from 'express';
import { getUserGenerations, deleteGeneration, proxyDownload } from '../controllers/historyController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.get('/generated-images', protect, getUserGenerations);
router.delete('/generated-images/:id', protect, deleteGeneration);
router.get('/generated-images/download', protect, proxyDownload);

export default router;
