import { PROMPT_TEMPLATES } from '../config/promptTemplates.js';

/**
 * GET /api/prompt-templates
 * Returns reusable prompt presets so the frontend never hardcodes prompts.
 */
export const getPromptTemplates = (req, res) => {
    res.status(200).json({
        status: 'success',
        templates: PROMPT_TEMPLATES,
    });
};
