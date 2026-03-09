import express from 'express';
import {
    analyzeController,
    generateController,
    tryonController,
    analyzeProductController,
    generateModelController,
    validateComplianceController,
} from '../controllers/aiController.js';
import { getPromptTemplates } from '../controllers/promptController.js';
import { optionalAuth, protect } from '../middleware/auth.js';

const router = express.Router();

// ── Legacy / fal.ai routes ────────────────────────────────────────────────
router.post('/analyze', analyzeController);             // disabled stub
router.post('/generate', generateController);           // disabled stub
router.post('/tryon', protect, tryonController);   // fal.ai flux-2-pro pipeline

// ── NEW: Gemini-powered routes ────────────────────────────────────────────
router.post('/analyze-product', optionalAuth, analyzeProductController);    // Gemini product analysis
router.post('/generate-model', protect, generateModelController);       // Gemini image generation
router.post('/validate-compliance', optionalAuth, validateComplianceController); // Gemini batch check
router.get('/prompt-templates', getPromptTemplates);    // Centralised prompt presets

export default router;
