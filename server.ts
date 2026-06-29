import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;

// Enable JSON parsing with higher limit for base64 image data
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Initialize Gemini client on the server side
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

// API Route for Casualty Spot Scanner
app.post("/api/scan-casualty", async (req, res) => {
  try {
    const { image, mimeType, description } = req.body;

    if (!image && !description) {
      return res.status(400).json({ error: "Provide either an image scan or a description of symptoms." });
    }

    const systemInstruction = `You are an elite, on-the-spot emergency medicine AI responder. 
Your goal is to quickly triage, diagnose symptoms, and deliver precise, life-saving step-by-step first-aid protocols.
You must remain extremely direct, calm, objective, and realistic. 

Analyze the provided inputs (which may include a casualty photo, a symptom description, or both).
Establish an on-the-spot triage rating:
- "CRITICAL": Life-threatening emergency requiring immediate intervention (e.g., cardiac arrest, drowning, heavy bleeding, severe shock, unresponsive, choking, stroke).
- "URGENT": Non-life threatening but high priority requiring rapid care (e.g., deep cuts, broken bones, severe burns, scorpion/snake bites).
- "STABLE": Minor injuries or situations (e.g., minor scrapes, mild insect bites, small first-degree burns).

Identify specific injuries, estimate vital signs issues, outline step-by-step ordered first-aid actions, state danger signs to monitor, suggest the specific emergency hotline, and specify if CPR is indicated. Include a comforting reassurance message that the first aider can read aloud or play.`;

    const prompt = `CASUALTY SCAN REPORT:
User-provided description of incident/symptoms: ${description || "No text description provided. Inspecting visual cues only."}

Analyze the casualty's condition and output the diagnostic report.`;

    let contents: any;

    if (image) {
      // Remove data URI prefix if present (e.g. "data:image/jpeg;base64,")
      const base64Data = image.replace(/^data:image\/[a-z]+;base64,/, "");
      
      const imagePart = {
        inlineData: {
          mimeType: mimeType || "image/jpeg",
          data: base64Data,
        },
      };
      
      contents = {
        parts: [imagePart, { text: prompt }],
      };
    } else {
      contents = prompt;
    }

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            triageRating: {
              type: Type.STRING,
              description: "The emergency triage status: 'CRITICAL', 'URGENT', or 'STABLE'.",
            },
            injuryAssessment: {
              type: Type.STRING,
              description: "A summary assessment of the visible/described injuries or medical condition.",
            },
            vitalSignsEstimate: {
              type: Type.STRING,
              description: "Estimated state of vital signs (e.g., 'Pulse rate likely elevated; check for rapid shallow breathing, sign of shock').",
            },
            immediateFirstAid: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: "Step-by-step, ordered instructions for direct first-aid treatment to be applied right now.",
            },
            dangerSigns: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: "Key indicators of worsening condition that demand immediate emergency escalation.",
            },
            suggestedService: {
              type: Type.STRING,
              description: "The specific emergency response service to dial (e.g., 'Ambulance (102/108)' or 'Poison Control').",
            },
            isCprIndicated: {
              type: Type.BOOLEAN,
              description: "Set to true only if the casualty is unresponsive and not breathing normally, indicating CPR should begin immediately.",
            },
            reassurancePhrase: {
              type: Type.STRING,
              description: "A comforting, direct phrase to say out loud to keep the casualty and responder calm.",
            },
          },
          required: [
            "triageRating",
            "injuryAssessment",
            "vitalSignsEstimate",
            "immediateFirstAid",
            "dangerSigns",
            "suggestedService",
            "isCprIndicated",
            "reassurancePhrase",
          ],
        },
      },
    });

    const report = JSON.parse(response.text || "{}");
    res.json(report);

  } catch (error: any) {
    console.error("AI Casualty Scan Error:", error);
    res.status(500).json({ 
      error: "Failed to perform AI casualty scan. Please ensure your Gemini API key is configured correctly in Secrets.",
      details: error.message 
    });
  }
});

// API Route for Voice Translation
app.post("/api/translate", async (req, res) => {
  try {
    const { text, targetLanguage } = req.body;
    if (!text || !targetLanguage) {
      return res.status(400).json({ error: "Missing text or targetLanguage parameters." });
    }

    if (targetLanguage === "en") {
      return res.json({ translatedText: text });
    }

    const languageName = targetLanguage === "hi" ? "Hindi" : targetLanguage === "te" ? "Telugu" : "English";

    const systemInstruction = `You are an elite medical and emergency care translator.
Translate the provided English medical, first-aid, or symptom text into natural, easy-to-understand spoken ${languageName}.
Your translation must be highly accurate and phrased in simple, reassuring terms so that an untrained bystander can easily follow the spoken instructions during an emergency.
Keep medical jargon simplified (or provide the localized common term alongside it if appropriate).
DO NOT include any commentary, explanations, intros, or markdown formatting. ONLY return the plain translated text in the target language script (${languageName}).`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `Translate this text to ${languageName}: ${text}`,
      config: {
        systemInstruction: systemInstruction,
      },
    });

    const translatedText = response.text?.trim() || text;
    res.json({ translatedText });
  } catch (error: any) {
    console.error("AI Translation Error:", error);
    res.status(500).json({ error: error.message || "Failed to translate text" });
  }
});

// Vite middleware integration for full-stack capability
async function initializeServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

initializeServer();
