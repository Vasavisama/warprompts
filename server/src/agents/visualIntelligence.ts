import { GoogleGenAI, Type } from '@google/genai';
import sharp from 'sharp';
import { z } from 'zod';
import type { ItemCategory, VisualMetadata } from '@trace/shared';
import type { AppConfig } from '../config/env.js';

const geminiVisualSchema = z.object({
  category: z.string(),
  subtype: z.string(),
  primaryColor: z.string(),
  secondaryColors: z.array(z.string()),
  brand: z.string().nullable().optional(),
  shape: z.string(),
  material: z.string(),
  visibleDamage: z.array(z.string()),
  stickersOrMarkings: z.array(z.string()),
  distinctiveFeatures: z.array(z.string()),
  confidence: z.string(),
  visualEvidence: z.array(z.string()),
  uncertaintyNotes: z.array(z.string()),
});

export interface VisualAnalysisInput {
  imageBuffer?: Buffer;
  mimeType?: string;
  reportContext: {
    category: ItemCategory;
    title: string;
    description: string;
    color: string;
    brand: string;
    distinctiveMarks: string;
  };
}

const VALID_CATEGORIES = new Set<ItemCategory>([
  'bag',
  'electronics',
  'wallet_id',
  'keys',
  'accessories',
  'clothing',
  'documents',
  'other',
]);

function rgbToColorName(r: number, g: number, b: number): string {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;

  if (max - min < 22) {
    if (lightness < 52) return 'black';
    if (lightness < 115) return 'charcoal grey';
    if (lightness < 195) return 'silver grey';
    return 'white';
  }
  if (b > r + 20 && b >= g) {
    return lightness < 95 ? 'navy blue' : 'blue';
  }
  if (r > g + 35 && r > b + 35) {
    return lightness < 95 ? 'burgundy' : 'red';
  }
  if (g > r + 20 && g > b + 15) {
    return lightness < 95 ? 'dark green' : 'green';
  }
  if (r > 140 && g > 95 && b < 90) {
    return 'brown';
  }
  return 'multicolour';
}

export async function analyzeWithFallback(
  input: VisualAnalysisInput,
  fallbackReason = 'Gemini API key not configured: deterministic image-statistics and metadata fallback executed.',
): Promise<VisualMetadata> {
  const { reportContext, imageBuffer } = input;
  let detectedColor = reportContext.color || 'unknown';
  const evidence: string[] = [];
  const uncertaintyNotes: string[] = [fallbackReason];

  if (imageBuffer && imageBuffer.length > 0) {
    try {
      const stats = await sharp(imageBuffer).stats();
      const meta = await sharp(imageBuffer).metadata();
      const [rChan, gChan, bChan] = stats.channels;
      if (rChan && gChan && bChan) {
        const pixelColor = rgbToColorName(rChan.mean, gChan.mean, bChan.mean);
        evidence.push(
          `Image pixel channel means (RGB ${Math.round(rChan.mean)}, ${Math.round(gChan.mean)}, ${Math.round(bChan.mean)}) align with ${pixelColor} tones.`,
        );
        if (!reportContext.color || reportContext.color.toLowerCase() === 'unknown') {
          detectedColor = pixelColor;
        }
      }
      if (meta.width && meta.height) {
        evidence.push(`Processed photograph resolution: ${meta.width}x${meta.height}px.`);
      }
    } catch {
      uncertaintyNotes.push('Image pixel statistics could not be extracted; relying on structured report metadata.');
    }
  } else {
    uncertaintyNotes.push('No photograph attached to this report.');
  }

  const text = `${reportContext.title} ${reportContext.description} ${reportContext.distinctiveMarks}`.toLowerCase();
  const subtype = text.includes('laptop')
    ? 'laptop bag'
    : text.includes('backpack')
      ? 'backpack'
      : text.includes('duffel')
        ? 'duffel bag'
        : text.includes('sleeve')
          ? 'protective sleeve'
          : text.includes('charger')
            ? 'power adapter'
            : text.includes('key')
              ? 'key set'
              : reportContext.category;

  const material = text.includes('canvas')
    ? 'canvas'
    : text.includes('leather')
      ? 'leather'
      : text.includes('nylon') || text.includes('polyester')
        ? 'woven nylon'
        : 'synthetic fabric / composite';

  const distinctiveFeatures = reportContext.distinctiveMarks
    ? reportContext.distinctiveMarks
        .split(/[,;.]/)
        .map((s) => s.trim())
        .filter((s) => s.length > 2)
    : [];

  if (distinctiveFeatures.length > 0) {
    evidence.push(`Reported visual features indexed: ${distinctiveFeatures.join('; ')}.`);
  }

  return {
    category: VALID_CATEGORIES.has(reportContext.category) ? reportContext.category : 'other',
    subtype,
    primaryColor: detectedColor,
    secondaryColors: text.includes('black') && !detectedColor.toLowerCase().includes('black') ? ['black trim'] : [],
    brand: reportContext.brand && reportContext.brand.toLowerCase() !== 'unknown' ? reportContext.brand : null,
    shape: text.includes('rectangular') || text.includes('laptop') ? 'rectangular carry case' : 'standard form factor',
    material,
    visibleDamage: text.includes('scuff') || text.includes('fray') || text.includes('scratch') ? ['minor surface wear'] : [],
    stickersOrMarkings: text.includes('sticker') || text.includes('patch') || text.includes('tag') ? ['visible decal or tag noted'] : [],
    distinctiveFeatures,
    confidence: imageBuffer ? 'medium' : 'low',
    visualEvidence: evidence.length > 0 ? evidence : ['Derived from submitted structured attributes.'],
    uncertaintyNotes,
    analysisMode: 'demo_fallback',
    analyzedAt: new Date().toISOString(),
  };
}

export async function runVisualIntelligenceAgent(
  input: VisualAnalysisInput,
  config: AppConfig,
): Promise<VisualMetadata> {
  if (!config.geminiApiKey || !input.imageBuffer) {
    return analyzeWithFallback(input);
  }

  const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
  const base64 = input.imageBuffer.toString('base64');

  const prompt = [
    'You are TRACE Visual Intelligence Agent for a lost-and-found investigation.',
    'Analyze the uploaded item photograph objectively. Do NOT hallucinate invisible brands or serial numbers.',
    'Report uncertainty explicitly if lighting, angle, or occlusion obscures details.',
    `Submitter context (verify visually, do not blindly copy if contradicted by image): title="${input.reportContext.title}", category="${input.reportContext.category}", reportedColor="${input.reportContext.color}", reportedBrand="${input.reportContext.brand}".`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model: config.geminiModel,
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: input.mimeType || 'image/jpeg',
              data: base64,
            },
          },
          { text: prompt },
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          subtype: { type: Type.STRING },
          primaryColor: { type: Type.STRING },
          secondaryColors: { type: Type.ARRAY, items: { type: Type.STRING } },
          brand: { type: Type.STRING, nullable: true },
          shape: { type: Type.STRING },
          material: { type: Type.STRING },
          visibleDamage: { type: Type.ARRAY, items: { type: Type.STRING } },
          stickersOrMarkings: { type: Type.ARRAY, items: { type: Type.STRING } },
          distinctiveFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
          confidence: { type: Type.STRING },
          visualEvidence: { type: Type.ARRAY, items: { type: Type.STRING } },
          uncertaintyNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'category',
          'subtype',
          'primaryColor',
          'secondaryColors',
          'shape',
          'material',
          'visibleDamage',
          'stickersOrMarkings',
          'distinctiveFeatures',
          'confidence',
          'visualEvidence',
          'uncertaintyNotes',
        ],
      },
    },
  });

  const rawText = response.text;
  if (!rawText) {
    throw new Error('Gemini returned empty response during visual analysis.');
  }

  const parsedResult = geminiVisualSchema.safeParse(JSON.parse(rawText));
  if (!parsedResult.success) {
    throw new Error(
      `Gemini returned invalid visual metadata JSON schema: ${parsedResult.error.issues[0]?.message ?? 'invalid structure'}`,
    );
  }
  const parsed = parsedResult.data;
  const normalizedCategory = VALID_CATEGORIES.has(parsed.category as ItemCategory)
    ? (parsed.category as ItemCategory)
    : input.reportContext.category;

  const normalizedConfidence =
    parsed.confidence === 'high' || parsed.confidence === 'medium' || parsed.confidence === 'low'
      ? parsed.confidence
      : 'medium';

  return {
    ...parsed,
    category: normalizedCategory,
    confidence: normalizedConfidence,
    brand: parsed.brand && parsed.brand.toLowerCase() !== 'unknown' ? parsed.brand : null,
    analysisMode: 'live_gemini',
    analyzedAt: new Date().toISOString(),
  };
}
