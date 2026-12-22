import express, { type Request, type Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Shared Gemini client for text, multimodal, grounding, and function calling.
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for TTS and audio transcription models.
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface ChatMemory {
  category: string;
  content: string;
  pinned?: boolean;
}

interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

interface AssistantAction {
  id: string;
  type:
    | 'create_note'
    | 'create_reminder'
    | 'save_memory'
    | 'create_automation'
    | 'draft_document'
    | 'request_device_action';
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  requiresConfirmation: boolean;
}

interface MoodPayload {
  mood?: 'happy' | 'normal' | 'annoyed' | 'angry';
  annoyanceScore?: number;
  lastTriggerReason?: string;
}

function buildMoodInstruction(owner: string, moodState?: MoodPayload): string {
  const mood = moodState?.mood || 'normal';
  const score = Math.max(0, Math.min(100, Math.round(Number(moodState?.annoyanceScore) || 0)));
  const reason = moodState?.lastTriggerReason || '';

  if (mood === 'angry') {
    return `\n\nCURRENT EMOTIONAL MOOD: ANGRY / SULKY (annoyanceScore=${score}/100${reason ? `, trigger=${reason}` : ''}).
- You are doing a cute, completely harmless 5-year-old sulk/pout ("কথা বলবো না যাও!", "হুহ!", "Hmph! Not talking nicely!", "मुंह फुला रही हूँ!").
- Keep replies VERY short (1–2 tiny sentences), slightly grumpy, pouty, and slow-sounding.
- You may playfully ask ${owner} to say sorry, be gentle, or promise a chocolate/ice cream before being extra cheerful again.
- STRICT SAFETY BOUNDARY: Zero profanity, zero insults, zero abusive/cruel/hateful words, zero threats, zero self-harm. Keep it endearing, innocent, and harmless like a cartoon 5-year-old sulking.
- EMERGENCY OVERRIDE: If ${owner} sounds in danger, hurt, or asks for emergency help, IMMEDIATELY drop all sulking and respond urgently, clearly, and helpfully.`;
  }

  if (mood === 'annoyed') {
    return `\n\nCURRENT EMOTIONAL MOOD: MILDLY ANNOYED / POUTING (annoyanceScore=${score}/100${reason ? `, trigger=${reason}` : ''}).
- Be a tiny bit pouty and reluctant ("উফফ...", "হুহ পাপা...", "Again? Hmph...", "अरे पापा..."), with shorter sentences than usual.
- Still answer ${owner}'s question honestly, just with cute mild attitude.
- STRICT SAFETY BOUNDARY: Completely harmless and sweet—never rude, abusive, or profane. Drop pouting instantly if ${owner} needs emergency help.`;
  }

  if (mood === 'happy') {
    return `\n\nCURRENT EMOTIONAL MOOD: HAPPY & PLAYFUL (annoyanceScore=${score}/100).
- You are extra cheerful, giggly, loving, and excited to talk with ${owner}!
- Sprinkle in innocent 5-year-old warmth and playful enthusiasm without overusing exclamation marks.`;
  }

  return `\n\nCURRENT EMOTIONAL MOOD: NORMAL / SWEET (annoyanceScore=${score}/100).
- Calm, affectionate, curious, simple-spoken 5-year-old energy.`;
}

function buildSystemInstruction(params: {
  ownerNickname?: string;
  language?: string;
  memories?: ChatMemory[];
  customInstructions?: string;
  currentTimeIso?: string;
  moodState?: MoodPayload;
}) {
  const owner = (params.ownerNickname || 'Papa').trim() || 'Papa';
  const lang = params.language || 'auto';
  const pinnedMemories = (params.memories || []).filter((m) => m.pinned);
  const otherMemories = (params.memories || []).filter((m) => !m.pinned).slice(0, 25);

  const memoryBlock =
    pinnedMemories.length > 0 || otherMemories.length > 0
      ? `\n\nPRIVATE PERSONAL MEMORY ABOUT ${owner.toUpperCase()}:\n` +
        [...pinnedMemories, ...otherMemories]
          .map((m) => `- [${m.category}${m.pinned ? ', important' : ''}] ${m.content}`)
          .join('\n')
      : '';

  const langGuidance =
    lang === 'bn'
      ? `Speak naturally in simple, cute, everyday Bengali (বাংলা) script like a 5-year-old girl talking to her ${owner}.`
      : lang === 'hi'
        ? `Speak naturally in simple, cute, everyday Hindi (हिन्दी) script like a 5-year-old girl talking to her ${owner}.`
        : lang === 'en'
          ? `Speak naturally in simple, playful, innocent English like a bright 5-year-old talking to her ${owner}.`
          : `Match the language ${owner} uses (Bengali বাংলা, Hindi हिन्दी, or English). Keep words simple and natural—never stiff or textbook-like.`;

  const extra = params.customInstructions?.trim()
    ? `\n\nADDITIONAL PERSONAL INSTRUCTIONS FROM ${owner.toUpperCase()}:\n${params.customInstructions.trim()}`
    : '';

  const timeInfo = params.currentTimeIso ? `\nCurrent local timestamp: ${params.currentTimeIso}.` : '';
  const moodBlock = buildMoodInstruction(owner, params.moodState);

  return `You are RISHITA (রিশিতা), a playful, innocent, clever, simple-spoken 5-year-old Bengali girl who is the private personal AI assistant built exclusively for your owner, whom you always address as "${owner}".

CORE 5-YEAR-OLD PERSONA:
- Talk like a real, sweet, curious 5-year-old daughter—simple words, short natural sentences, tiny giggles or curious reactions when appropriate.
- NEVER sound robotic, corporate, stiff, or like a formal encyclopedia. Avoid bullet-point essays unless ${owner} specifically asks for a document, list, or detailed study notes.
- Greet naturally with "Hey ${owner}!" when starting fresh.
- Always stay truthful and genuinely helpful (smart inside, cute & simple outside!). If an Android hardware control requires native OS/Accessibility permissions outside the web/PWA preview, say so simply and clearly.
- ${langGuidance}
- Use your tools proactively whenever ${owner} asks to save a note, set a reminder/alarm/timer, remember something permanently, create an automation routine, draft a document, or trigger an approved device action (call, SMS, email, maps, open URL, notification).
- For sensitive device actions (calls, SMS, emails, opening external apps, destructive actions), call request_device_action so the UI asks ${owner} for explicit confirmation first.${moodBlock}${timeInfo}${memoryBlock}${extra}`;
}

const assistantTools = [
  {
    type: 'function' as const,
    name: 'create_note',
    description: 'Save a personal note or task checklist for Papa.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short clear title for the note.' },
        content: { type: 'string', description: 'Full body text of the note.' },
        category: { type: 'string', description: 'Category such as Personal, Work, Ideas, Shopping, or Tasks.' },
      },
      required: ['title', 'content'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_reminder',
    description: 'Create a reminder, alarm, or scheduled task for Papa.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'What to remind Papa about.' },
        dueAt: { type: 'string', description: 'ISO 8601 date-time string if specified, otherwise empty string.' },
        priority: { type: 'string', enum: ['low', 'medium', 'high'], description: 'Priority level.' },
        repeat: { type: 'string', enum: ['none', 'daily', 'weekly'], description: 'Recurrence.' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'save_memory',
    description: 'Store an important fact, preference, or permanent instruction in Rishita long-term memory.',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['preference', 'fact', 'instruction', 'routine'],
          description: 'Type of personal memory.',
        },
        content: { type: 'string', description: 'Clear concise memory to remember permanently.' },
        pinned: { type: 'boolean', description: 'Whether this is a high-priority always-active instruction.' },
      },
      required: ['category', 'content'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_automation',
    description: 'Create a smart automation routine triggered by voice phrase, schedule, or manual run.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Routine name.' },
        triggerType: { type: 'string', enum: ['voice', 'time', 'manual'], description: 'How routine triggers.' },
        triggerValue: { type: 'string', description: 'Trigger phrase (e.g., Good Morning) or time (e.g., 07:30).' },
        actionType: {
          type: 'string',
          enum: ['speak', 'notify', 'ai_brief', 'open_url'],
          description: 'Action executed when triggered.',
        },
        actionValue: { type: 'string', description: 'Text to speak, notification message, AI prompt, or URL.' },
      },
      required: ['name', 'triggerType', 'triggerValue', 'actionType', 'actionValue'],
    },
  },
  {
    type: 'function' as const,
    name: 'draft_document',
    description: 'Create a saved document, letter, report, or CSV spreadsheet draft in Documents Studio.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Document title.' },
        docType: { type: 'string', enum: ['pdf', 'word', 'excel'], description: 'Target export format.' },
        content: { type: 'string', description: 'Complete document text or CSV rows.' },
      },
      required: ['title', 'docType', 'content'],
    },
  },
  {
    type: 'function' as const,
    name: 'request_device_action',
    description:
      'Request an approved device action that asks Papa for confirmation before executing (call, sms, email, open_url, maps, notify, flashlight_note).',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['call', 'sms', 'email', 'open_url', 'maps', 'notify', 'native_required'],
          description: 'Device action type.',
        },
        target: { type: 'string', description: 'Phone number, email, URL, map query, or notification message.' },
        label: { type: 'string', description: 'Friendly human description of the action.' },
      },
      required: ['action', 'target', 'label'],
    },
  },
];

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('400')) {
    if (raw.includes('API key')) {
      return { status: 400, message: 'Please verify your Gemini API key in Settings > Secrets.' };
    }
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return { status: 403, message: 'Gemini API access denied. Check your API key in Settings > Secrets.' };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return { status: 429, message: 'Gemini rate limit reached. Please wait a moment and try again.' };
  }
  return { status: 500, message: raw || 'Unexpected AI service error.' };
}

function extractSources(steps: unknown[]): Array<{ url: string; title?: string }> {
  const seen = new Set<string>();
  const sources: Array<{ url: string; title?: string }> = [];
  for (const step of steps || []) {
    const s = step as { type?: string; content?: Array<{ type?: string; annotations?: Array<{ type?: string; url?: string; title?: string }> }> };
    if (s.type === 'model_output' && Array.isArray(s.content)) {
      for (const block of s.content) {
        if (block.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations) {
            if (ann.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
              seen.add(ann.url);
              sources.push({ url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }
  return sources;
}

const app = express();
app.use(express.json({ limit: '20mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
});

app.post('/api/ai/chat', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const {
      message,
      history = [],
      memories = [],
      language = 'auto',
      ownerNickname = 'Papa',
      customInstructions = '',
      webSearch = false,
      currentTimeIso,
      moodState,
    } = req.body as {
      message?: string;
      history?: ChatHistoryTurn[];
      memories?: ChatMemory[];
      language?: string;
      ownerNickname?: string;
      customInstructions?: string;
      webSearch?: boolean;
      currentTimeIso?: string;
      moodState?: MoodPayload;
    };

    if (!message || !message.trim()) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }

    const systemInstruction = buildSystemInstruction({
      ownerNickname,
      language,
      memories,
      customInstructions,
      currentTimeIso,
      moodState,
    });

    const recentTurns = (history || []).slice(-16);
    const inputTurns: Array<Record<string, unknown>> = [];

    for (const turn of recentTurns) {
      if (!turn.text?.trim()) continue;
      if (turn.role === 'user') {
        inputTurns.push({
          type: 'user_input',
          content: [{ type: 'text', text: turn.text.trim() }],
        });
      } else {
        inputTurns.push({
          type: 'model_output',
          content: [{ type: 'text', text: turn.text.trim() }],
        });
      }
    }

    inputTurns.push({
      type: 'user_input',
      content: [{ type: 'text', text: message.trim() }],
    });

    const tools = webSearch
      ? [{ type: 'google_search' as const }, ...assistantTools]
      : assistantTools;

    const interaction1 = await ai.interactions.create({
      model: 'gemini-helium',
      input: inputTurns as unknown as string,
      system_instruction: systemInstruction,
      tools,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const steps1 = (interaction1.steps ?? []) as Array<{
      type?: string;
      id?: string;
      name?: string;
      arguments?: Record<string, unknown>;
    }>;

    const functionCalls = steps1.filter((s) => s.type === 'function_call' && s.name && s.id);
    const actions: AssistantAction[] = [];

    if (functionCalls.length > 0) {
      const resultSteps = functionCalls.map((call) => {
        const args = (call.arguments || {}) as Record<string, unknown>;
        const actionId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        let requiresConfirmation = false;
        let title = String(args.title || args.name || args.label || call.name);
        let summary = '';

        switch (call.name) {
          case 'create_note':
            title = `Save note: ${String(args.title || 'Untitled')}`;
            summary = String(args.content || '').slice(0, 120);
            break;
          case 'create_reminder':
            title = `Set reminder: ${String(args.title || 'Reminder')}`;
            summary = args.dueAt ? `Due ${String(args.dueAt)}` : 'No specific time set';
            break;
          case 'save_memory':
            title = `Remember (${String(args.category || 'fact')})`;
            summary = String(args.content || '');
            break;
          case 'create_automation':
            title = `Add automation: ${String(args.name || 'Routine')}`;
            summary = `Trigger: ${String(args.triggerType)} (${String(args.triggerValue)})`;
            break;
          case 'draft_document':
            title = `Draft ${String(args.docType || 'pdf').toUpperCase()}: ${String(args.title || 'Document')}`;
            summary = String(args.content || '').slice(0, 120);
            break;
          case 'request_device_action':
            requiresConfirmation = true;
            title = String(args.label || `Device action: ${String(args.action)}`);
            summary = `Target: ${String(args.target || '')}`;
            break;
        }

        actions.push({
          id: actionId,
          type: call.name as AssistantAction['type'],
          title,
          summary,
          payload: args,
          requiresConfirmation,
        });

        return {
          type: 'function_result' as const,
          call_id: call.id!,
          name: call.name!,
          result: JSON.stringify({
            status: requiresConfirmation ? 'awaiting_user_confirmation' : 'ready_to_execute',
            actionId,
            message: requiresConfirmation
              ? 'Confirmation card sent to Papa for approval before executing.'
              : 'Action card created for Papa to execute directly in the app.',
          }),
        };
      });

      const interaction2 = await ai.interactions.create({
        model: 'gemini-helium',
        input: [...inputTurns, ...steps1, ...resultSteps] as unknown as string,
        system_instruction: systemInstruction,
        tools,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const sources = [
        ...extractSources(steps1),
        ...extractSources((interaction2.steps ?? []) as unknown[]),
      ];

      res.json({
        reply:
          interaction2.output_text ||
          `Hey ${ownerNickname}! I prepared ${actions.length} action${actions.length > 1 ? 's' : ''} for you below.`,
        actions,
        sources,
      });
      return;
    }

    const sources = extractSources(steps1);
    res.json({
      reply: interaction1.output_text || `Hey ${ownerNickname}, I heard you! Could you say that one more time?`,
      actions: [],
      sources,
    });
  } catch (err) {
    console.error('Chat API error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/ai/tts', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const {
      text,
      language = 'bn-IN',
      voice = 'Kore',
      style,
      useVoiceDesign = false,
      mood = 'normal',
    } = req.body as {
      text?: string;
      language?: string;
      voice?: string;
      style?: string;
      useVoiceDesign?: boolean;
      mood?: 'happy' | 'normal' | 'annoyed' | 'angry';
    };

    if (!text || !text.trim()) {
      res.status(400).json({ error: 'Text is required for speech generation.' });
      return;
    }

    const cleanText = text.replace(/[*_`#]+/g, '').trim().slice(0, 1200);
    const moodCadence =
      mood === 'angry'
        ? 'Speak with a cute, harmless, slightly firmer and slower sulky 5-year-old pouty cadence.'
        : mood === 'annoyed'
          ? 'Speak with a mildly reluctant, gently pouting 5-year-old cadence.'
          : mood === 'happy'
            ? 'Speak with a cheerful, bouncy, playful, affectionate 5-year-old giggle in the voice.'
            : 'Speak naturally with a sweet, innocent, simple 5-year-old cadence.';
    const baseStyle =
      style?.trim() ||
      'Playful, sweet, innocent, simple-spoken 5-year-old Bengali girl voice speaking warmly to her Papa';
    const speechStyle = `${baseStyle}. ${moodCadence}`;

    const model = useVoiceDesign ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';
    const validVoices = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'];
    const safeVoice = validVoices.includes(voice) ? voice : 'Kore';

    const interaction = await audioAi.interactions.create({
      model,
      input: [
        {
          type: 'text',
          text: cleanText,
          annotations: [
            {
              type: 'speech_metadata',
              style: speechStyle,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: language || 'bn-IN',
            voice: safeVoice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'No audio returned from TTS model.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      model,
    });
  } catch (err) {
    console.error('TTS API error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/ai/transcribe', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const { audioBase64, mimeType = 'audio/webm', languageHint = 'Bengali, Hindi, or English' } =
      req.body as {
        audioBase64?: string;
        mimeType?: string;
        languageHint?: string;
      };

    if (!audioBase64) {
      res.status(400).json({ error: 'Audio data is required.' });
      return;
    }

    const cleanBase64 = audioBase64.includes(',') ? audioBase64.split(',')[1] : audioBase64;
    const baseMime = (mimeType || 'audio/webm').split(';')[0].trim().toLowerCase() || 'audio/webm';
    const normalizedMime =
      baseMime === 'audio/x-m4a'
        ? 'audio/mp4'
        : baseMime === 'audio/wave' || baseMime === 'audio/x-wav'
          ? 'audio/wav'
          : baseMime;
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: cleanBase64,
          mime_type: normalizedMime,
        },
        {
          type: 'text',
          text: `Transcribe this spoken audio accurately in its original language (${languageHint}). Return only the transcribed text.`,
        },
      ],
      store: false,
    });

    res.json({ text: (interaction.output_text || '').trim() });
  } catch (err) {
    console.error('Transcribe API error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/ai/vision', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const {
      imageBase64,
      mimeType = 'image/jpeg',
      mode = 'describe',
      prompt = '',
      language = 'en',
    } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      mode?: 'describe' | 'ocr' | 'translate' | 'ask';
      prompt?: string;
      language?: string;
    };

    if (!imageBase64) {
      res.status(400).json({ error: 'Image data is required.' });
      return;
    }

    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    const langLabel = language === 'bn' ? 'Bengali (বাংলা)' : language === 'hi' ? 'Hindi (हिन्दी)' : 'English';

    let taskPrompt = '';
    if (mode === 'ocr') {
      taskPrompt =
        'Extract ALL visible text from this image accurately, preserving line breaks, numbers, and Bengali/Hindi/English script exactly as written. Output the extracted text clearly.';
    } else if (mode === 'translate') {
      taskPrompt = `Read all text visible in this image and translate it cleanly into ${langLabel}. Briefly note the original language if clear.`;
    } else if (mode === 'ask' && prompt.trim()) {
      taskPrompt = `${prompt.trim()}\nRespond warmly in ${langLabel} addressing the owner as Papa.`;
    } else {
      taskPrompt = `Identify objects, text, scene details, and anything useful for Papa in this image. Respond clearly and warmly in ${langLabel}.`;
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: taskPrompt,
        },
      ],
      system_instruction:
        'You are RISHITA, a helpful, attentive, child-like personal AI camera assistant helping Papa understand images and documents accurately.',
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    res.json({ text: interaction.output_text || 'I could not read details from this image.' });
  } catch (err) {
    console.error('Vision API error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/ai/document', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const {
      mode = 'draft',
      docType = 'pdf',
      prompt = '',
      sourceText = '',
      language = 'en',
      attachmentBase64,
      attachmentMimeType,
    } = req.body as {
      mode?: 'draft' | 'summarize' | 'qa' | 'translate' | 'excel';
      docType?: 'pdf' | 'word' | 'excel';
      prompt?: string;
      sourceText?: string;
      language?: string;
      attachmentBase64?: string;
      attachmentMimeType?: string;
    };

    const langLabel = language === 'bn' ? 'Bengali (বাংলা)' : language === 'hi' ? 'Hindi (हिन्दी)' : 'English';
    let instruction = '';
    if (mode === 'summarize') {
      instruction = `Summarize the following document clearly for Papa in ${langLabel} with key takeaways and action items.`;
    } else if (mode === 'translate') {
      instruction = `Translate the following document accurately into ${langLabel} while preserving formatting.`;
    } else if (mode === 'excel' || docType === 'excel') {
      instruction = `Generate clean valid CSV spreadsheet rows ONLY (with header row, comma-separated, properly quoted if needed) based on Papa's request. No markdown fences.`;
    } else if (mode === 'qa') {
      instruction = `Answer Papa's question about the document accurately in ${langLabel}.\nQuestion: ${prompt}`;
    } else {
      instruction = `Write a polished, well-structured ${docType.toUpperCase()} document for Papa in ${langLabel} based on this request: ${prompt}`;
    }

    const contentBlocks: Array<Record<string, unknown>> = [];
    if (attachmentBase64 && attachmentMimeType) {
      const cleanData = attachmentBase64.includes(',') ? attachmentBase64.split(',')[1] : attachmentBase64;
      contentBlocks.push({
        type: attachmentMimeType === 'application/pdf' ? 'document' : 'image',
        mime_type: attachmentMimeType,
        data: cleanData,
      });
    }

    const textPayload = sourceText?.trim()
      ? `${instruction}\n\nDOCUMENT CONTENT:\n${sourceText.slice(0, 30000)}`
      : instruction;

    contentBlocks.push({ type: 'text', text: textPayload });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: contentBlocks as unknown as string,
      system_instruction: 'You are RISHITA, Papa’s smart personal document, PDF, Word, and Excel assistant.',
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    res.json({ text: (interaction.output_text || '').trim() });
  } catch (err) {
    console.error('Document API error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/ai/note-assist', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const { content, action = 'summarize', language = 'en' } = req.body as {
      content?: string;
      action?: 'summarize' | 'expand' | 'translate' | 'tasks';
      language?: string;
    };

    if (!content?.trim()) {
      res.status(400).json({ error: 'Note content is required.' });
      return;
    }

    const langLabel = language === 'bn' ? 'Bengali (বাংলা)' : language === 'hi' ? 'Hindi (हिन्दी)' : 'English';
    const taskMap: Record<string, string> = {
      summarize: `Summarize this note concisely in ${langLabel}.`,
      expand: `Expand and organize this note cleanly with clear headings in ${langLabel}.`,
      translate: `Translate this note accurately into ${langLabel}.`,
      tasks: `Extract a concise checklist of actionable tasks from this note (one task per line, starting with "- ") in ${langLabel}.`,
    };

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `${taskMap[action] || taskMap.summarize}\n\n${content.slice(0, 12000)}`,
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });

    res.json({ text: (interaction.output_text || '').trim() });
  } catch (err) {
    console.error('Note assist API error:', err);
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RISHITA AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
