import axios from 'axios';
import sharp from 'sharp';
import { config } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';

/* ──────────────────────────────────────────────────────────────────────────
   STUDIO SERVICE — "Product Only Studio" / Studio Minimal

   Pipeline (3 steps):
     1. Background Removal  — fal-ai/birefnet strips the plain background
                              and returns a PNG with a transparent alpha channel.
                              The jewellery pixels are 100% original — not generated.
     2. Background Creation — sharp generates a premium studio gradient background
                              locally (no extra API call — instant and reliable).
     3. Compositing         — sharp overlays the transparent jewellery PNG
                              on top of the generated background.

   The AI never re-draws the jewellery — only the background is created by the system.
   ────────────────────────────────────────────────────────────────────────── */

const STUDIO_OUTPUT_SIZE = 2048;

class StudioService {
    delay(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    ensureFalKey() {
        if (!config.ai.falKey) {
            throw new AppError('FAL_KEY is not configured in .env', 500);
        }
    }

    normalizeImageInput(jewelryBase64) {
        if (!jewelryBase64 || typeof jewelryBase64 !== 'string') {
            throw new AppError('A jewellery image is required.', 400);
        }

        return jewelryBase64.startsWith('data:')
            ? jewelryBase64
            : `data:image/jpeg;base64,${jewelryBase64}`;
    }

    /* ── STEP 1: Remove background with BiRefNet ─────────────────────────── */
    async removeBackground(jewelryBase64) {
        this.ensureFalKey();
        logger.info('[Studio] Step 1: Removing background via fal-ai/birefnet');

        const dataUri = this.normalizeImageInput(jewelryBase64);

        const submitRes = await axios.post(
            'https://queue.fal.run/fal-ai/birefnet',
            {
                image_url: dataUri,
                model: 'General Use (Light)',
                output_format: 'png',
                refine_foreground: true,
                sync_mode: false,
            },
            {
                headers: {
                    Authorization: `Key ${config.ai.falKey}`,
                    'Content-Type': 'application/json',
                },
                maxBodyLength: Infinity,
                maxContentLength: Infinity,
            },
        );

        const requestId = submitRes.data.request_id;
        if (!requestId) {
            throw new Error('BiRefNet submission failed — no request_id returned.');
        }

        const BASE = 'fal-ai/birefnet';
        const statusUrl = submitRes.data.status_url || `https://queue.fal.run/${BASE}/requests/${requestId}/status`;
        const resultUrl = submitRes.data.response_url || `https://queue.fal.run/${BASE}/requests/${requestId}`;

        for (let attempt = 0; attempt < 120; attempt += 1) {
            await this.delay(2000);
            const pollRes = await axios.get(statusUrl, {
                headers: { Authorization: `Key ${config.ai.falKey}` },
            });
            const status = pollRes.data.status;

            if (status === 'COMPLETED') {
                const resultRes = await axios.get(resultUrl, {
                    headers: { Authorization: `Key ${config.ai.falKey}` },
                });

                const imageUrl = resultRes.data?.response?.image?.url
                    || resultRes.data?.image?.url
                    || resultRes.data?.response?.images?.[0]?.url
                    || resultRes.data?.images?.[0]?.url;

                if (!imageUrl) {
                    logger.error('[Studio] BiRefNet raw result:', JSON.stringify(resultRes.data));
                    throw new Error('BiRefNet returned no image URL.');
                }

                logger.info('[Studio] Step 1 complete: background removed');
                return imageUrl;
            }

            if (status === 'FAILED') {
                throw new Error(pollRes.data.error || 'BiRefNet background removal failed.');
            }

            logger.info(`[Studio] BiRefNet polling attempt ${attempt + 1}... status: ${status}`);
        }

        throw new Error('BiRefNet timeout — exceeded maximum polling attempts.');
    }

    /* ── STEP 2: Create realistic two-zone studio background ───────────────── */
    async createStudioBackground(productType, width, height) {
        logger.info(`[Studio] Step 2: Creating realistic studio background for ${productType} (${width}x${height})`);

        const palettes = {
            Necklace: {
                bTop: '#6B5438', bBot: '#2C1E0E',
                sTop: '#5A5550', sMid: '#403C38', sBot: '#282422',
                hl: '#8A7258', vig: '#0A0804',
            },
            Ring: {
                bTop: '#C8C0B0', bBot: '#887C6C',
                sTop: '#D8D6D2', sMid: '#C0BEBA', sBot: '#A0A09C',
                hl: '#E0DED8', vig: '#504C48',
            },
            Bracelet: {
                bTop: '#7A6B52', bBot: '#362C1E',
                sTop: '#64686C', sMid: '#4C5054', sBot: '#333638',
                hl: '#8A7A65', vig: '#080808',
            },
            Earrings: {
                bTop: '#C0BAB0', bBot: '#807A70',
                sTop: '#D0CECC', sMid: '#B8B6B4', sBot: '#989694',
                hl: '#DCDAD6', vig: '#484440',
            },
            Anklet: {
                bTop: '#8A7258', bBot: '#3E2E18',
                sTop: '#706560', sMid: '#544845', sBot: '#342E2A',
                hl: '#9A8268', vig: '#100A04',
            },
            'Nose Ring': {
                bTop: '#282424', bBot: '#0C0A0A',
                sTop: '#201E1E', sMid: '#181616', sBot: '#0A0808',
                hl: '#383434', vig: '#020202',
            },
            Other: {
                bTop: '#504A44', bBot: '#1E1A16',
                sTop: '#3C3C3C', sMid: '#2C2C2C', sBot: '#181818',
                hl: '#605A54', vig: '#060606',
            },
        };

        const p = palettes[productType] || palettes.Other;
        const splitY = Math.round(height * 0.38);
        const surfaceH = height - splitY + 64;
        const horizonH = 36;

        const backdropSvg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bd" x1="0" y1="0" x2="0" y2="${height}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${p.bTop}"/>
      <stop offset="55%" stop-color="${p.bBot}"/>
      <stop offset="100%" stop-color="${p.bBot}"/>
    </linearGradient>
    <pattern id="drape" x="0" y="0" width="64" height="${height}" patternUnits="userSpaceOnUse">
      <rect x="0" width="22" height="${height}" fill="rgba(0,0,0,0.08)"/>
      <rect x="22" width="20" height="${height}" fill="rgba(255,255,255,0.04)"/>
      <rect x="42" width="22" height="${height}" fill="rgba(0,0,0,0.05)"/>
    </pattern>
    <radialGradient id="keylight" cx="50%" cy="0%" r="60%">
      <stop offset="0%" stop-color="${p.bTop}" stop-opacity="0.54"/>
      <stop offset="100%" stop-color="${p.bTop}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#bd)"/>
  <rect width="${width}" height="${height}" fill="url(#drape)"/>
  <rect width="${width}" height="${height}" fill="url(#keylight)"/>
</svg>`;

        const backdropBuffer = await sharp(Buffer.from(backdropSvg), { density: 240 })
            .blur(18)
            .png({ compressionLevel: 6 })
            .toBuffer();

        const surfaceSvg = `<svg width="${width}" height="${surfaceH}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="surf" x1="0" y1="0" x2="0" y2="${surfaceH}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${p.sTop}"/>
      <stop offset="40%" stop-color="${p.sMid}"/>
      <stop offset="100%" stop-color="${p.sBot}"/>
    </linearGradient>
    <linearGradient id="sides" x1="0" y1="0" x2="${width}" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${p.sBot}" stop-opacity="0.40"/>
      <stop offset="28%" stop-color="${p.sBot}" stop-opacity="0"/>
      <stop offset="72%" stop-color="${p.sBot}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${p.sBot}" stop-opacity="0.40"/>
    </linearGradient>
    <linearGradient id="topfade" x1="0" y1="0" x2="0" y2="64" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${p.sTop}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${p.sTop}" stop-opacity="1"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${surfaceH}" fill="url(#surf)"/>
  <rect width="${width}" height="${surfaceH}" fill="url(#sides)"/>
  <rect width="${width}" height="64" fill="url(#topfade)"/>
</svg>`;

        const surfaceBuffer = await sharp(Buffer.from(surfaceSvg), { density: 240 })
            .png()
            .toBuffer();

        const horizonSvg = `<svg width="${width}" height="${horizonH}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="hl" x1="0" y1="0" x2="0" y2="${horizonH}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${p.hl}" stop-opacity="0"/>
      <stop offset="45%" stop-color="${p.hl}" stop-opacity="0.36"/>
      <stop offset="100%" stop-color="${p.hl}" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="hlctr" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${p.hl}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="${p.hl}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${horizonH}" fill="url(#hl)"/>
  <rect width="${width}" height="${horizonH}" fill="url(#hlctr)"/>
</svg>`;

        const horizonBuffer = await sharp(Buffer.from(horizonSvg), { density: 240 })
            .png()
            .toBuffer();

        const vignetteSvg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="vg" cx="50%" cy="48%" r="70%">
      <stop offset="48%" stop-color="${p.vig}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${p.vig}" stop-opacity="0.72"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#vg)"/>
</svg>`;

        const vignetteBuffer = await sharp(Buffer.from(vignetteSvg), { density: 240 })
            .png()
            .toBuffer();

        const composited = await sharp(backdropBuffer)
            .composite([
                {
                    input: surfaceBuffer,
                    top: splitY - 64,
                    left: 0,
                    blend: 'over',
                },
                {
                    input: horizonBuffer,
                    top: Math.max(0, splitY - Math.round(horizonH / 2)),
                    left: 0,
                    blend: 'over',
                },
                {
                    input: vignetteBuffer,
                    top: 0,
                    left: 0,
                    blend: 'over',
                },
            ])
            .png({ compressionLevel: 6 })
            .toBuffer();

        logger.info('[Studio] Step 2 complete: realistic studio background created');
        return composited;
    }

    /* ── STEP 3: Composite jewellery PNG on top of the background ────────── */
    async compositeImages(jewelryPngUrl, bgBuffer) {
        logger.info('[Studio] Step 3: Compositing jewellery onto background');

        const jewelryRes = await axios.get(jewelryPngUrl, { responseType: 'arraybuffer' });
        const jewelryBuffer = Buffer.from(jewelryRes.data);

        const bgMeta = await sharp(bgBuffer).metadata();
        const bgWidth = bgMeta.width;
        const bgHeight = bgMeta.height;

        const targetWidth = Math.round(bgWidth * 0.72);

        const resizedJewelry = await sharp(jewelryBuffer, { failOn: 'none' })
            .resize({
                width: targetWidth,
                fit: 'inside',
                withoutEnlargement: false,
                kernel: sharp.kernel.lanczos3,
            })
            .sharpen({ sigma: 1.0, m1: 0.8, m2: 1.4, x1: 2, y2: 10, y3: 18 })
            .png()
            .toBuffer();

        const resizedMeta = await sharp(resizedJewelry).metadata();
        const surfaceZoneTop = Math.round(bgHeight * 0.38);
        const surfaceZoneH = bgHeight - surfaceZoneTop;

        const left = Math.round((bgWidth - resizedMeta.width) / 2);
        const surfaceCentreY = surfaceZoneTop + Math.round((surfaceZoneH - resizedMeta.height) / 2);
        const top = Math.max(surfaceZoneTop, surfaceCentreY - Math.round(bgHeight * 0.035));

        const composited = await sharp(bgBuffer)
            .composite([
                {
                    input: resizedJewelry,
                    top: Math.max(0, top),
                    left: Math.max(0, left),
                    blend: 'over',
                },
            ])
            .png({ compressionLevel: 6 })
            .toBuffer();

        const base64 = composited.toString('base64');
        logger.info('[Studio] Step 3 complete: composite image ready');
        return `data:image/png;base64,${base64}`;
    }

    /* ── Main entry point ─────────────────────────────────────────────────── */
    async generateStudioShot(jewelryBase64, productType) {
        try {
            logger.info(`[Studio] Starting 3-step guaranteed-preservation pipeline [Product: ${productType}]`);

            const jewelryPngUrl = await this.removeBackground(jewelryBase64);
            const bgBuffer = await this.createStudioBackground(productType, STUDIO_OUTPUT_SIZE, STUDIO_OUTPUT_SIZE);
            const compositedDataUri = await this.compositeImages(jewelryPngUrl, bgBuffer);

            return compositedDataUri;
        } catch (error) {
            const detail = error.response?.data?.detail || error.message;
            logger.error(`[Studio] Pipeline failed: ${detail}`);
            throw new AppError(`Studio generation failed: ${detail}`, 500);
        }
    }
}

export const studioService = new StudioService();
