import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { AuthError, requireTeacher } from "@/utils/auth";
import {
  examProfile,
  type GenDifficulty,
  type GenLanguage,
  type GenMode,
} from "@/utils/examProfiles";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
// `gemini-3.8-flash` (previous value) is not a real model id. Use a valid
// multimodal Flash model; override via env if a newer one is preferred.
const MODEL_ID = process.env.GEMINI_MODEL || "gemini-3.8-flash";

type Option = { key: string; text: string };
export type GeneratedQuestion = {
  text: string;
  options: Option[];
  correctOptionKey: string;
  explanation: string;
  difficulty: "easy" | "medium" | "hard";
  /** Extract mode only: true when the answer was marked in the photo (D51). */
  answerFromImage?: boolean;
};

const VALID_KEYS = ["A", "B", "C", "D"];

/** Strip markdown fences / prose and parse the first JSON object/array found. */
function parseModelJson(raw: string): unknown {
  const cleaned = raw
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // Fall back to extracting the outermost {...} or [...] block.
    const match = cleaned.match(/[[{][\s\S]*[\]}]/);
    if (match) return JSON.parse(match[0]);
    throw new Error("Model did not return valid JSON");
  }
}

/** Keep only well-formed questions; silently drop malformed candidates. */
function validateQuestions(parsed: unknown): GeneratedQuestion[] {
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { questions?: unknown[] })?.questions)
      ? (parsed as { questions: unknown[] }).questions
      : [];

  const out: GeneratedQuestion[] = [];
  for (const raw of list) {
    const q = raw as Record<string, unknown>;
    const text = typeof q.text === "string" ? q.text.trim() : "";

    // Normalise options: accept [{key,text}] or a bare string[] and re-key A–D.
    let options: Option[] = [];
    if (Array.isArray(q.options)) {
      options = q.options.map((o, i) => {
        if (o && typeof o === "object" && "text" in o) {
          const oo = o as Record<string, unknown>;
          return {
            key: typeof oo.key === "string" ? oo.key.toUpperCase() : VALID_KEYS[i],
            text: String(oo.text ?? "").trim(),
          };
        }
        return { key: VALID_KEYS[i], text: String(o).trim() };
      });
    }

    const correctOptionKey =
      typeof q.correctOptionKey === "string"
        ? q.correctOptionKey.toUpperCase()
        : typeof q.correct_answer === "string"
          ? q.correct_answer.toUpperCase()
          : "";

    const difficultyRaw = String(q.difficulty ?? "medium").toLowerCase();
    const difficulty = (["easy", "medium", "hard"].includes(difficultyRaw)
      ? difficultyRaw
      : "medium") as GeneratedQuestion["difficulty"];

    // Drop anything without a question, exactly 4 options, and a valid key.
    const keys = options.map((o) => o.key);
    if (
      text &&
      options.length === 4 &&
      options.every((o) => o.text) &&
      keys.includes(correctOptionKey)
    ) {
      out.push({
        text,
        options,
        correctOptionKey,
        explanation:
          typeof q.explanation === "string" ? q.explanation.trim() : "",
        difficulty,
        ...(typeof q.answerFromImage === "boolean" ? { answerFromImage: q.answerFromImage } : {}),
      });
    }
  }
  return out;
}

export async function POST(req: NextRequest) {
  try {
    await requireTeacher(); // Admin-only: keeps AI usage and the API key server-side.

    const formData = await req.formData();

    // Accept multiple images ("images") or a single legacy "image".
    const images = [
      ...formData.getAll("images"),
      ...formData.getAll("image"),
    ].filter((v): v is File => v instanceof File && v.size > 0);

    const field = (k: string) => String(formData.get(k) ?? "").trim();
    const mode: GenMode = field("mode") === "extract" ? "extract" : "concept";
    const difficulty: GenDifficulty = (["easy", "mixed", "hard"] as const).includes(
      field("difficulty") as GenDifficulty
    )
      ? (field("difficulty") as GenDifficulty)
      : "mixed";
    const language: GenLanguage = (["en", "hi", "as_photo"] as const).includes(field("language") as GenLanguage)
      ? (field("language") as GenLanguage)
      : mode === "extract"
        ? "as_photo"
        : "en";
    const exam = examProfile(field("exam"));
    const count = Math.min(
      Math.max(parseInt(field("count") || "5", 10) || 5, 1),
      mode === "extract" ? 30 : 20
    );
    // `extraPrompt` is the admin's free-text; `prompt` kept for backward compat.
    const extraPrompt = (field("extraPrompt") || field("prompt")).slice(0, 500);
    // Questions already in this test/homework — don't repeat them (D51).
    let avoid: string[] = [];
    try {
      const raw = JSON.parse(field("avoid") || "[]");
      if (Array.isArray(raw))
        avoid = raw
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .slice(0, 40)
          .map((x) => x.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160));
    } catch {
      /* ignore a malformed avoid list */
    }

    if (images.length === 0) {
      return NextResponse.json(
        { error: "Please upload at least one image." },
        { status: 400 }
      );
    }

    const model = genAI.getGenerativeModel({
      model: MODEL_ID,
      generationConfig: {
        // Ask for JSON directly; the parser below stays as a safety net.
        responseMimeType: "application/json",
        // Faithful transcription vs. varied writing.
        temperature: mode === "extract" ? 0.1 : 0.6,
      },
    });

    const LANGUAGE_RULE: Record<GenLanguage, string> = {
      en: "Write every question, option and explanation in clear, simple English.",
      hi: "Write every question, option and explanation in simple, standard Hindi (Devanagari), as used in Hindi-medium competitive exams. Keep technical terms, formulas, units and proper nouns accurate.",
      as_photo:
        "Keep the language of the photo (Hindi stays Hindi, English stays English; a bilingual paper keeps its main language).",
    };
    const DIFFICULTY_RULE: Record<GenDifficulty, string> = {
      easy: 'All questions "easy": direct recall or one-step application.',
      mixed: 'A realistic exam mix: about 30% "easy", 50% "medium", 20% "hard".',
      hard: 'Exam-level tough: mostly "medium" and "hard" — multi-step reasoning, close distractors, common traps.',
    };
    const OUTPUT_SHAPE = `{"questions":[{"text":"...","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],"correctOptionKey":"B","explanation":"...","difficulty":"medium"${mode === "extract" ? ',"answerFromImage":true' : ""}}]}`;
    const avoidBlock = avoid.length
      ? `\nThese questions already exist — do NOT repeat or rephrase them:\n${avoid.map((q) => `- ${q}`).join("\n")}\n`
      : "";
    const teacherBlock = extraPrompt ? `\nTeacher's instructions (follow them): ${extraPrompt}\n` : "";

    const instruction =
      mode === "extract"
        ? `You are digitising a printed or handwritten MCQ question paper for an Indian competitive exam.
The attached image(s) already contain multiple-choice questions. Your job is to TRANSCRIBE them, not to write new ones.

Rules:
- Return every complete MCQ visible in the image(s), in the order they appear (at most ${count}).
- Copy each question and its options faithfully. Only fix obvious OCR/handwriting noise; never change the meaning, numbers or names.
- Map the printed options to keys "A","B","C","D" in their printed order (1/2/3/4, a/b/c/d, (क)/(ख)/(ग)/(घ) → A/B/C/D). Remove the printed numbering/labels from the text.
- Skip any question that does not have exactly 4 readable options. Never invent a missing option or question.
- If the correct answer is marked in the image (tick, circle, bold, answer key), use it and set "answerFromImage": true.
- Otherwise solve the question carefully yourself, set "answerFromImage": false, and make sure the answer is correct.
- "explanation": one or two lines showing why the answer is correct (for maths, the key step).
- "difficulty": your judgement — "easy", "medium" or "hard".
- ${LANGUAGE_RULE[language]}
- Write maths plainly (e.g. 3/4, x^2, √2, π). No LaTeX, no markdown.
${teacherBlock}
Respond with JSON only, exactly in this shape:
${OUTPUT_SHAPE}`
        : `You are an expert question setter for Indian government-job competitive exams.

Target exam: ${exam.label}.
Exam pattern: ${exam.pattern}

Read the notes / concept shown in the attached image(s) (handwritten or printed) and write exactly ${count} NEW multiple-choice questions that test that content the way this exam would.

Rules:
- Stay grounded in the photo's topic. You may apply the concept to new numbers or situations, but do not drift to unrelated topics.
- Each question has exactly 4 options keyed "A","B","C","D" and exactly ONE unambiguously correct answer in "correctOptionKey".
- Distractors must be plausible and of the same type, unit and length as the answer (common mistakes, near values, related terms). Never use "All of the above", "None of the above" or "Both A and B".
- For numeric questions, actually compute the answer and build distractors from typical errors.
- Vary the style the way this exam does (direct fact, concept application, numerical, statement-based, match/odd-one-out where natural). Spread the correct answers across A–D.
- Every fact must be correct. Avoid questions whose answer depends on the current date.
- "explanation": one or two lines on why the answer is right (for maths, the key step).
- Difficulty: ${DIFFICULTY_RULE[difficulty]} Label each question's "difficulty" honestly.
- ${LANGUAGE_RULE[language]}
- Write maths plainly (e.g. 3/4, x^2, √2, π). No LaTeX, no markdown.
${avoidBlock}${teacherBlock}
Respond with JSON only, exactly in this shape:
${OUTPUT_SHAPE}`;

    const imageParts = await Promise.all(
      images.map(async (img) => ({
        inlineData: {
          data: Buffer.from(await img.arrayBuffer()).toString("base64"),
          mimeType: img.type || "image/png",
        },
      }))
    );

    const result = await model.generateContent([instruction, ...imageParts]);
    const responseText = result.response.text();

    let questions: GeneratedQuestion[];
    try {
      questions = validateQuestions(parseModelJson(responseText));
    } catch {
      return NextResponse.json(
        { error: "The AI returned an unreadable response. Please retry." },
        { status: 502 }
      );
    }

    if (questions.length === 0) {
      return NextResponse.json(
        { error: "No valid questions were generated. Try again or adjust the prompt." },
        { status: 502 }
      );
    }

    return NextResponse.json({ questions });
  } catch (error) {
    if (error instanceof AuthError)
      return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Gemini API Error:", error);
    return NextResponse.json(
      { error: "Failed to generate questions. Please retry." },
      { status: 500 }
    );
  }
}
