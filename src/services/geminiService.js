import { GoogleGenAI, Type } from '@google/genai';
import sharp from 'sharp';
import { config } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';

// Model IDs (override via env for quick testing).
const ANALYSIS_MODEL = process.env.GEMINI_ANALYSIS_MODEL || 'gemini-3-flash-preview';
const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Remove code fences and leading chatter Gemini sometimes prepends to JSON
const cleanJsonResponse = (text) => {
    if (!text) return '';

    const stripped = text.replace(/^```(?:json|JSON)?\s*/i, '').replace(/\s*```$/i, '').trim();

    // Keep only from the first opening brace/bracket onward to drop phrases like
    // "Below is a JSON" that cause JSON.parse to throw.
    const start = stripped.search(/[\[{]/);
    if (start === -1) return stripped;

    const candidate = stripped.slice(start);
    const lastBrace = Math.max(candidate.lastIndexOf('}'), candidate.lastIndexOf(']'));
    return lastBrace !== -1 ? candidate.slice(0, lastBrace + 1).trim() : candidate.trim();
};

// Some responses put text in candidates/parts instead of .text
const extractResponseText = (response) => {
    if (!response) return '';
    if (typeof response.text === 'string' && response.text.trim()) return response.text;

    const parts = response?.candidates?.flatMap((candidate) => candidate?.content?.parts || []) || [];
    const textParts = parts.filter((p) => typeof p.text === 'string').map((p) => p.text);
    return textParts.join('\n');
};

const getGeminiClient = () => {
    if (!config.ai.geminiKey) {
        throw new AppError('GEMINI_API_KEY is not configured in .env', 500);
    }
    return new GoogleGenAI({ apiKey: config.ai.geminiKey });
};

const parseImageInput = (input, fallbackMimeType = 'image/jpeg') => {
    if (!input) return null;

    if (typeof input !== 'string') {
        throw new AppError('Image input must be a base64 string or data URL.', 400);
    }

    const trimmed = input.trim();
    const dataUriMatch = trimmed.match(/^data:(.+?);base64,(.+)$/);

    if (dataUriMatch) {
        return {
            mimeType: dataUriMatch[1],
            data: dataUriMatch[2],
            dataUri: trimmed,
        };
    }

    return {
        mimeType: fallbackMimeType,
        data: trimmed,
        dataUri: `data:${fallbackMimeType};base64,${trimmed}`,
    };
};

// Upscale very small images so Gemini doesn't reject low-res inputs
const normalizeImageForGemini = async (image, minDimension = 512) => {
    if (!image) return null;

    try {
        const buffer = Buffer.from(image.data, 'base64');
        const metadata = await sharp(buffer, { failOn: 'none' }).metadata();

        const width = metadata.width || 0;
        const height = metadata.height || 0;

        // Already large enough
        if (width >= minDimension && height >= minDimension) {
            return image;
        }

        // If dimensions are missing, still try to upscale by treating as square
        const safeWidth = width || minDimension;
        const safeHeight = height || minDimension;
        const scale = Math.max(minDimension / safeWidth, minDimension / safeHeight, 1);

        const targetWidth = Math.round(safeWidth * scale);
        const targetHeight = Math.round(safeHeight * scale);

        const resized = await sharp(buffer, { failOn: 'none' })
            .resize({ width: targetWidth, height: targetHeight, fit: 'cover' })
            .toBuffer();

        const base64 = resized.toString('base64');
        return {
            ...image,
            data: base64,
            dataUri: `data:${image.mimeType};base64,${base64}`,
        };
    } catch (err) {
        logger.warn(`[Gemini] Small image normalization skipped: ${err.message}`);
        return image;
    }
};

const extractInlineImagePart = (response) => {
    const candidates = response?.candidates || [];

    for (const candidate of candidates) {
        const parts = candidate?.content?.parts || [];
        for (const part of parts) {
            if (part?.inlineData?.data) {
                return part.inlineData;
            }
        }
    }

    return null;
};

const enhanceGeneratedImage = async (rawBuffer) => {
    const image = sharp(rawBuffer, { failOn: 'none' });
    const metadata = await image.metadata();
    const width = metadata.width || 0;

    if (width >= 2000) {
        return sharp(rawBuffer, { failOn: 'none' })
            .png({ compressionLevel: 6 })
            .toBuffer();
    }

    return sharp(rawBuffer, { failOn: 'none' })
        .resize({
            width: 2048,
            withoutEnlargement: false,
            kernel: sharp.kernel.lanczos3,
        })
        .sharpen({ sigma: 1.1, m1: 0.8, m2: 1.5, x1: 2, y2: 10, y3: 20 })
        .png({ compressionLevel: 6 })
        .toBuffer();
};

// Analyze product photo and return AI Director suggestions
export const analyzeProduct = async (imageInput) => {
    logger.info('[Gemini] Analyzing product image...');
    const ai = getGeminiClient();
    const image = await normalizeImageForGemini(parseImageInput(imageInput));

    const response = await ai.models.generateContent({
        model: ANALYSIS_MODEL,
        contents: {
            parts: [
                { inlineData: { data: image.data, mimeType: image.mimeType } },
                {
                    text: [
                        'Analyze this jewellery product photo.',
                        'Identify the product type, material, and target audience.',
                        'Return JSON with: product_type, material, target_audience,',
                        'staging_prompt, and 3 director_suggestions',
                        '(id, label, description, recommended_mood,',
                        'recommended_enhancements[], custom_staging_prompt, accent_color).',
                    ].join(' '),
                },
            ],
        },
        config: {
            response_mime_type: 'application/json',
            response_schema: {
                type: Type.OBJECT,
                properties: {
                    product_type: { type: Type.STRING },
                    material: { type: Type.STRING },
                    target_audience: { type: Type.STRING },
                    staging_prompt: { type: Type.STRING },
                    director_suggestions: {
                        type: Type.ARRAY,
                        items: {
                            type: Type.OBJECT,
                            properties: {
                                id: { type: Type.STRING },
                                label: { type: Type.STRING },
                                description: { type: Type.STRING },
                                recommended_mood: { type: Type.STRING },
                                recommended_enhancements: {
                                    type: Type.ARRAY,
                                    items: { type: Type.STRING },
                                },
                                custom_staging_prompt: { type: Type.STRING },
                                accent_color: { type: Type.STRING },
                            },
                            required: [
                                'id',
                                'label',
                                'description',
                                'recommended_mood',
                                'recommended_enhancements',
                                'custom_staging_prompt',
                                'accent_color',
                            ],
                        },
                    },
                },
                required: ['product_type', 'material', 'target_audience', 'staging_prompt', 'director_suggestions'],
            },
        },
    });

    const rawText = extractResponseText(response) || '{}';
    const cleaned = cleanJsonResponse(rawText);

    try {
        const parsed = JSON.parse(cleaned);
        logger.info('[Gemini] Product analysis complete.');
        return parsed;
    } catch (parseError) {
        const fallbackMatch = cleaned.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
        if (fallbackMatch) {
            try {
                const parsed = JSON.parse(fallbackMatch[0]);
                logger.warn(`[Gemini] JSON parse required fallback extraction: ${parseError.message}`);
                logger.info('[Gemini] Product analysis complete (fallback parse).');
                return parsed;
            } catch (fallbackError) {
                logger.error(`[Gemini] Fallback JSON parse failed: ${fallbackError.message}`);
            }
        }

        logger.error(
            `[Gemini] Unable to parse analysis response. Error: ${parseError.message}. Preview: ${cleaned.slice(0, 500)}`
        );
        throw new AppError('Gemini returned an unparseable analysis response.', 502);
    }
};

// Generate a product/lifestyle/model image
export const generateImage = async (prompt, originalImageInput, referenceImageInput, aspectRatio = '1:1', size) => {
    logger.info(`[Gemini] Generating image [ratio: ${aspectRatio}]...`);
    const ai = getGeminiClient();

    const original = await normalizeImageForGemini(parseImageInput(originalImageInput));
    const reference = await normalizeImageForGemini(parseImageInput(referenceImageInput));
    const rawTargetSize = size ? String(size).trim() : '';

    const parseSizeToMm = (raw) => {
        if (!raw) return null;
        const s = raw.toLowerCase().trim();
        const numUnit = s.match(/(\d+(?:\.\d+)?)\s*(mm|millimeter|millimeters|cm|centimeter|centimeters|in|inch|inches|\"|')/);
        const numOnly = s.match(/(\d+(?:\.\d+)?)/);
        let val = null;
        let unit = null;
        if (numUnit) {
            val = parseFloat(numUnit[1]);
            unit = numUnit[2];
        }
        if (val === null || Number.isNaN(val)) return null;
        let mm = val;
        if (unit?.startsWith('cm')) mm = val * 10;
        else if (unit === 'in' || unit === 'inch' || unit === 'inches' || unit === '"' || unit === "'") mm = val * 25.4;
        // keep one decimal place
        return Math.round(mm * 10) / 10;
    };

    const parsedSizeMm = parseSizeToMm(rawTargetSize);

    const parts = [{ text: prompt }];

    if (original) {
        const sizeGuardrails = rawTargetSize
            ? [
                `User specifically requested size: "${rawTargetSize}".`,
                parsedSizeMm ? `(Absolute physical measurement constraint: ${parsedSizeMm} mm).` : '',
                `EXTREMELY IMPORTANT: Scale the jewellery realistically on the body to precisely represent the requested size "${rawTargetSize}".`,
                'CRITICAL SIZING GUIDE FOR EARRINGS:',
                'For Studs / Width / Diameter (resting on earlobe):',
                '- 3mm to 4mm = Very small, delicate, covers a tiny central spot on the earlobe.',
                '- 5mm to 6mm = Standard medium stud, noticeable but leaves plenty of visible earlobe.',
                '- 7mm to 8mm = Large stud, covers a significant portion of the lower earlobe but does not overhang.',
                '- 10mm+ = Oversized stud, covering the entire width of the earlobe.',
                'For Drop / Dangle Length (from piercing downwards):',
                '- 10mm to 15mm = Tiny drop, resting just below the earlobe.',
                '- 30mm = Ends around the jawline.',
                '- 50mm = Ends slightly below the jawline.',
                '- 65mm+ = Very long, extending midway down the neck or collarbone.',
                'Ensure you apply this EXACT visual scale based on the requested measurement.',
                'If the item is a ring, necklace, or bracelet, map the target measurement to realistic body scale in a similar precise manner.',
                'NEVER IGNORE THE USER SIZE, AND NO NOT MAKE IT LARGER THAN REQUESTED.',
            ].filter(Boolean).join(' ')
            : 'Treat the jewellery size as locked: never upscale beyond the pixel size seen here; you may shrink up to 15% if needed. If the product is an earring, keep total earring height <= 12% of visible ear height and end the drop at or above the bottom of the earlobe.';

        parts.push({
            text: [
                'The next image is the exact jewellery reference. Preserve its geometry, stone count, metal tone, and proportions.',
                rawTargetSize ? `Do NOT preserve its original physical scale. Instead, resize it strictly to match: "${rawTargetSize}".` : 'Preserve its physical scale.',
                sizeGuardrails,
                rawTargetSize ? '' : 'Do not enlarge the jewellery for style reasons.',
            ].filter(Boolean).join(' '),
        });
        parts.push({
            inlineData: {
                data: original.data,
                mimeType: original.mimeType,
            },
        });
    }

    if (reference) {
        const referenceText = [
            'Use the next image ONLY for pose, framing, and hand/body positioning.',
            rawTargetSize
                ? `Ignore its jewellery scale. The jewellery MUST be scaled precisely to the user's requested size: "${rawTargetSize}".`
                : 'Ignore its jewellery scale and design; jewellery scale must follow the constraints from the primary product reference (never larger; at most 10% smaller; <= 12% of ear height).',
            'Generate a different human identity (face, skin variation, hairstyle, outfit) while matching the model description in the prompt.',
            'Do not copy the reference background. Preserve the original jewellery design exactly and do not redesign it.',
        ].filter(Boolean);

        parts.push({
            text: referenceText.join(' '),
        });
        parts.push({
            inlineData: {
                data: reference.data,
                mimeType: reference.mimeType,
            },
        });
    }

    if (rawTargetSize) {
        parts.push({
            text: `FINAL INSTRUCTION: The user has requested a specific size override. You MUST scale the jewellery on the model/body to EXACTLY match this size request: "${rawTargetSize}". Size accuracy is the absolute highest priority. Do NOT preserve the original scale if it contradicts the requested size.`,
        });
    }

    const response = await ai.models.generateContent({
        model: IMAGE_MODEL,
        contents: { parts },
        config: {
            outputMimeType: 'image/png',
            generationConfig: {
                outputCompressionQuality: 100,
            },
            imageConfig: { aspectRatio },
        },
    });

    const inlineImage = extractInlineImagePart(response);
    if (!inlineImage?.data) {
        throw new AppError('Gemini image generation returned no image data.', 500);
    }

    logger.info('[Gemini] Image generation complete. Applying detail-preserving enhancement...');

    try {
        const rawBuffer = Buffer.from(inlineImage.data, 'base64');
        const enhancedBuffer = await enhanceGeneratedImage(rawBuffer);
        logger.info('[Gemini] Detail-preserving enhancement complete.');
        return `data:image/png;base64,${enhancedBuffer.toString('base64')}`;
    } catch (sharpError) {
        logger.error(`[Gemini] Enhancement failed, returning raw image: ${sharpError.message}`);
        return `data:${inlineImage.mimeType || 'image/png'};base64,${inlineImage.data}`;
    }
};

// Batch compliance check for generated images
export const validateBatchCompliance = async (imageUrls) => {
    logger.info(`[Gemini] Compliance check on ${imageUrls.length} images...`);
    const ai = getGeminiClient();

    const parts = await Promise.all(imageUrls.map(async (url) => {
        const parsed = await normalizeImageForGemini(parseImageInput(url, 'image/png'));
        return {
            inlineData: {
                data: parsed.data,
                mimeType: parsed.mimeType,
            },
        };
    }));

    parts.push({
        text: 'Evaluate these generated jewellery listing images for marketplace compliance. For each image, provide is_compliant (boolean) and improvements (string array). Return as a JSON array of results in the same order as images provided.',
    });

    const response = await ai.models.generateContent({
        model: ANALYSIS_MODEL,
        contents: { parts },
        config: {
            response_mime_type: 'application/json',
            response_schema: {
                type: Type.ARRAY,
                items: {
                    type: Type.OBJECT,
                    properties: {
                        is_compliant: { type: Type.BOOLEAN },
                        improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['is_compliant', 'improvements'],
                },
            },
        },
    });

    const rawText = extractResponseText(response) || '[]';
    const text = cleanJsonResponse(rawText);
    logger.info('[Gemini] Compliance check complete.');
    return JSON.parse(text);
};
