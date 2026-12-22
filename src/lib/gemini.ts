import { GoogleGenAI } from '@google/genai'

interface Generated {
  image: Buffer
  usage: string
}

export type Generate = (prompt: string, images: readonly Buffer[]) => Promise<Generated>

const IMAGE_MODEL = 'gemini-3.1-flash-lite-image'

/** Reads GEMINI_API_KEY and GOOGLE_GEMINI_BASE_URL, which AI Gateway sets in functions. */
export const generateWithGateway: Generate = async (prompt, images) => {
  const parts = [
    { text: prompt },
    ...images.map((image) => ({ inlineData: { mimeType: 'image/png', data: image.toString('base64') } })),
  ]
  const response = await new GoogleGenAI({}).models.generateContent({
    model: IMAGE_MODEL,
    contents: [{ role: 'user', parts }],
    config: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '16:9' } },
  })
  const data = response.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data !== undefined)?.inlineData?.data
  if (data === undefined) {throw new Error('The model returned no image')}
  return { image: Buffer.from(data, 'base64'), usage: JSON.stringify(response.usageMetadata ?? {}) }
}
