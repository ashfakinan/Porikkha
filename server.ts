import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';

const PORT = 3000;
const MODEL_NAME = 'gemini-4-hydrogen';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Per-user server-side rate-limit guard (reinforced alongside Firestore user daily counters)
const serverUsageMap = new Map<string, { date: string; advice: number; explain: number }>();

function checkServerRateLimit(uid: string, kind: 'advice' | 'explain', maxPerDay: number): boolean {
  const today = new Date().toISOString().slice(0, 10);
  const key = uid || 'anon';
  const entry = serverUsageMap.get(key);
  if (!entry || entry.date !== today) {
    serverUsageMap.set(key, {
      date: today,
      advice: kind === 'advice' ? 1 : 0,
      explain: kind === 'explain' ? 1 : 0,
    });
    return true;
  }
  if (entry[kind] >= maxPerDay) {
    return false;
  }
  entry[kind] += 1;
  return true;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '512kb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // POST /api/ai/study-advice
  // Receives ONLY computed chapter stats (no raw questions) and returns 3 priorities, 7-day plan, and motivation
  app.post('/api/ai/study-advice', async (req, res) => {
    try {
      const { uid, lang, stats } = req.body as {
        uid?: string;
        lang?: 'en' | 'bn';
        stats?: Array<{
          subject: string;
          chapter: string;
          attempts: number;
          accuracy: number;
          avgTimeSec: number;
          trend: string;
          status: string;
          slowButCorrect: boolean;
        }>;
      };

      if (!uid || !Array.isArray(stats) || stats.length === 0) {
        return res.status(400).json({ error: 'Valid user ID and chapter stats are required.' });
      }

      if (!checkServerRateLimit(uid, 'advice', 3)) {
        return res.status(429).json({
          error: 'Daily limit of 3 AI study advice requests reached. Try again tomorrow.',
        });
      }

      const ai = getAiClient();
      const targetLang = lang === 'bn' ? 'Bangla (বাংলা)' : 'English';
      const compactStats = stats.slice(0, 20).map((s) => ({
        subject: s.subject,
        chapter: s.chapter,
        attempts: s.attempts,
        accuracyPct: s.accuracy,
        avgSec: s.avgTimeSec,
        trend: s.trend,
        status: s.status,
        slowButCorrect: s.slowButCorrect,
      }));

      const prompt = `You are an experienced Bangladesh HSC & university admission mentor.
Analyze these computed chapter statistics for a student and give actionable study advice strictly in ${targetLang}.
Stats JSON: ${JSON.stringify(compactStats)}

Return JSON with:
- priorities: exactly 3 concise priority items focusing on the weakest or slowest chapters
- plan7Days: array of 7 objects ({ day: "Day 1".., focus: "specific chapter + daily MCQ target" })
- motivation: 1 short encouraging paragraph (2-3 sentences max).`;

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              priorities: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              plan7Days: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    day: { type: Type.STRING },
                    focus: { type: Type.STRING },
                  },
                  required: ['day', 'focus'],
                },
              },
              motivation: { type: Type.STRING },
            },
            required: ['priorities', 'plan7Days', 'motivation'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      return res.json(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate study advice.';
      console.error('Gemini study-advice error:', msg);
      return res.status(500).json({ error: msg });
    }
  });

  // POST /api/ai/explain
  // Generates a clear HSC/Admission MCQ explanation when missing
  app.post('/api/ai/explain', async (req, res) => {
    try {
      const { uid, lang, subject, chapter, question, options, correctIndex } = req.body as {
        uid?: string;
        lang?: 'en' | 'bn';
        subject?: string;
        chapter?: string;
        question?: string;
        options?: string[];
        correctIndex?: number;
      };

      if (
        !uid ||
        !question ||
        !Array.isArray(options) ||
        options.length !== 4 ||
        typeof correctIndex !== 'number'
      ) {
        return res.status(400).json({ error: 'Invalid question payload for explanation.' });
      }

      if (!checkServerRateLimit(uid, 'explain', 10)) {
        return res.status(429).json({
          error: 'Daily limit of 10 AI explanations reached. Try again tomorrow.',
        });
      }

      const ai = getAiClient();
      const targetLang = lang === 'bn' ? 'Bangla (বাংলা)' : 'English';
      const correctLetter = 'ABCD'[correctIndex] || 'A';

      const prompt = `Explain why option ${correctLetter} is correct for this Bangladesh HSC / admission MCQ.
Subject: ${subject || 'Science'} | Chapter: ${chapter || 'General'}
Question: ${question}
Options:
A. ${options[0]}
B. ${options[1]}
C. ${options[2]}
D. ${options[3]}
Correct Answer: ${correctLetter}. ${options[correctIndex]}

Write a crisp 2-4 sentence explanation in ${targetLang}. Wrap mathematical formulas or chemical equations in $...$ for KaTeX rendering. Return plain text only.`;

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
      });

      const explanation = (response.text ?? '').trim();
      if (!explanation) {
        return res.status(500).json({ error: 'Model returned an empty explanation.' });
      }
      return res.json({ explanation });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate explanation.';
      console.error('Gemini explain error:', msg);
      return res.status(500).json({ error: msg });
    }
  });

  // Vite dev middleware OR production static files
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Porikkha server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
