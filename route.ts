import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, Type } from "@google/genai";
import { getSupabaseAdmin } from "../../../lib/supabase";

export const maxDuration = 60;

interface ScriptScene {
  narration: string;
  imagePrompt: string;
}

interface GeneratedScript {
  title: string;
  scenes: ScriptScene[];
}

const STYLE_PROMPTS: Record<string, string> = {
  realistic:
    "photorealistic 8k DSLR photography, authentic candid street lighting, crisp facial detail, shallow depth of field, ultra sharp",
  anime:
    "high-budget modern Japanese anime key visual, Makoto Shinkai and Studio Ghibli inspired lighting, expressive cel shading, vibrant colors, crisp linework",
  cartoon3d:
    "stylized 3D animated movie frame, Pixar and DreamWorks quality, soft subsurface scattering, expressive shapes, studio global illumination",
  comic2d:
    "modern 2D vector illustration and graphic novel art, bold clean ink lines, vivid cel-shaded colors, dynamic composition",
  commercial:
    "luxury commercial studio macro photography, dramatic rim lighting, crisp reflections, condensation droplets, high-end advertising look",
  cinematic:
    "dark moody film still, anamorphic lens flare, dramatic chiaroscuro shadows, rich color grading, 35mm film grain",
};

const CATEGORY_HINTS: Record<string, string> = {
  general: "engaging visual storytelling tailored to the topic",
  people: "expressive real-life human subjects, lifestyle environments, relatable emotion",
  cars: "sleek automotive showcase, glossy paint reflections, rolling motion, dramatic headlights and asphalt",
  products: "high-end product showcase (bottles, drinks, gadgets, packaging) on clean studio surfaces",
  food: "mouth-watering macro food and fresh fruit visuals, vibrant natural colors, splashes and crisp texture",
  motivation: "powerful dramatic scenes symbolizing grit, focus, success, and transformation",
  facts: "intriguing, vivid visual metaphors and historical/scientific scenes that spark curiosity",
};

const DIMENSIONS: Record<string, { width: string; height: string }> = {
  "9:16": { width: "768", height: "1344" },
  "16:9": { width: "1344", height: "768" },
  "1:1": { width: "1024", height: "1024" },
};

async function callFluxImage(
  model: string,
  prompt: string,
  width: string,
  height: string
) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;

  const form = new FormData();
  form.append(
    "prompt",
    `${prompt}, no text, no letters, no watermark, no logos`
  );
  form.append("width", width);
  form.append("height", height);

  return fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
      },
      body: form,
    }
  );
}

async function generateCloudflareImage(
  prompt: string,
  width: string,
  height: string,
  fallbackStyle: string
): Promise<string> {
  const res = await callFluxImage(
    "@cf/black-forest-labs/flux-2-klein-4b",
    prompt,
    width,
    height
  );

  if (!res.ok) {
    const errText = await res.text();

    if (errText.includes("3030")) {
      const safeRes = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            prompt: `bright clean visual scene, ${fallbackStyle}, cinematic lighting, family friendly`,
            steps: 4,
          }),
        }
      );

      if (safeRes.ok) {
        const safeData = await safeRes.json();
        if (safeData?.result?.image) {
          return `data:image/jpeg;base64,${safeData.result.image}`;
        }
      }
    }

    throw new Error(`Cloudflare image error: ${errText}`);
  }

  const data = await res.json();
  if (!data?.result?.image) {
    throw new Error("Cloudflare did not return an image");
  }

  return `data:image/jpeg;base64,${data.result.image}`;
}

async function generateCloudflareAudio(
  text: string,
  speaker = "luna"
): Promise<string> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/deepgram/aura-2-en`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        speaker,
        encoding: "mp3",
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Cloudflare TTS error: ${errText}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  const base64 = Buffer.from(arrayBuffer).toString("base64");
  return `data:audio/mpeg;base64,${base64}`;
}

export async function POST(req: NextRequest) {
  const supabaseAdmin = getSupabaseAdmin();

  try {
    const authHeader = req.headers.get("authorization");
    const token = authHeader?.replace("Bearer ", "");
    if (!token) {
      return NextResponse.json({ error: "Please log in first." }, { status: 401 });
    }

    const {
      data: { user },
      error: authError,
    } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      return NextResponse.json({ error: "Invalid session." }, { status: 401 });
    }

    const body = await req.json();
    const topic = String(body?.topic || "").trim();
    const style = String(body?.style || "realistic");
    const category = String(body?.category || "general");
    const aspectRatio = String(body?.aspectRatio || "9:16");
    const voice = String(body?.voice || "luna");

    if (topic.length < 3) {
      return NextResponse.json(
        { error: "Please enter a video topic (at least 3 characters)." },
        { status: 400 }
      );
    }

    const styleDesc = STYLE_PROMPTS[style] || STYLE_PROMPTS.realistic;
    const categoryDesc = CATEGORY_HINTS[category] || CATEGORY_HINTS.general;
    const dims = DIMENSIONS[aspectRatio] || DIMENSIONS["9:16"];

    const { data: deducted, error: deductError } = await supabaseAdmin.rpc(
      "deduct_credit",
      { p_user_id: user.id }
    );

    if (deductError || !deducted) {
      return NextResponse.json(
        { error: "Insufficient credits. Please buy credits to generate a video." },
        { status: 402 }
      );
    }

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

      const geminiRes = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: `Create a gripping, continuous 55-second video script about: "${topic}".
Category focus: ${categoryDesc}.
Visual style for all scenes: ${styleDesc}.

Break it into exactly 8 connected scenes that flow step-by-step in strict chronological order with no jumping or skipping, starting from the opening beat and ending on a strong hook or emotional climax.
For each of the 8 scenes provide:
- "narration": 1-2 natural, vivid spoken sentences (18-24 words per scene, no emojis, no stage directions).
- "imagePrompt": a strictly family-friendly, safe-for-work visual description matching the exact style above and maintaining consistent character appearance across every scene (avoid slang, drugs, alcohol, weapons, or sensitive words).`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    narration: { type: Type.STRING },
                    imagePrompt: { type: Type.STRING },
                  },
                  required: ["narration", "imagePrompt"],
                },
              },
            },
            required: ["title", "scenes"],
          },
        },
      });

      const parsed: GeneratedScript = JSON.parse(geminiRes.text!);
      const scriptScenes = parsed.scenes.slice(0, 8);

      const renderedScenes: Array<{
        narration: string;
        imagePrompt: string;
        imageUrl: string;
        audioUrl: string;
      }> = [];

      // Run in batches of 4 to keep speed fast without hitting concurrency spikes
      for (let i = 0; i < scriptScenes.length; i += 4) {
        const batch = scriptScenes.slice(i, i + 4);
        const batchResults = await Promise.all(
          batch.map(async (scene) => {
            const fullPrompt = `${scene.imagePrompt}, ${styleDesc}`;
            const [imageUrl, audioUrl] = await Promise.all([
              generateCloudflareImage(
                fullPrompt,
                dims.width,
                dims.height,
                `${categoryDesc}, ${styleDesc}`
              ),
              generateCloudflareAudio(scene.narration, voice),
            ]);

            return {
              narration: scene.narration,
              imagePrompt: scene.imagePrompt,
              imageUrl,
              audioUrl,
            };
          })
        );
        renderedScenes.push(...batchResults);
      }

      const fullScript = renderedScenes.map((s) => s.narration).join(" ");
      await supabaseAdmin.from("videos").insert({
        user_id: user.id,
        topic: `[${style}/${category}] ${topic}`,
        script: fullScript,
        scenes: renderedScenes.map((s) => ({
          narration: s.narration,
          imagePrompt: s.imagePrompt,
        })),
        status: "completed",
      });

      return NextResponse.json({
        title: parsed.title,
        aspectRatio,
        scenes: renderedScenes,
      });
    } catch (aiError) {
      const { data: profile } = await supabaseAdmin
        .from("profiles")
        .select("credits")
        .eq("id", user.id)
        .single();

      if (profile) {
        await supabaseAdmin
          .from("profiles")
          .update({ credits: profile.credits + 1 })
          .eq("id", user.id);
      }

      throw aiError;
    }
  } catch (err) {
    console.error("Generate error:", err);
    const message =
      err instanceof Error ? err.message : "Failed to generate video.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}