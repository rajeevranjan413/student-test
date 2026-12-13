import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { AuthError, requireTeacher } from "@/utils/auth";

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
    const count = Math.min(Math.max(parseInt(field("count") || "5", 10) || 5, 1), 30);
    // The teacher's detailed instructions (exam, level, language, topic, …) — D53.
    // `extraPrompt` is current; `prompt` kept for backward compat.
    const teacherPrompt = (field("extraPrompt") || field("prompt")).slice(0, 2000);
    // Questions already in this test/homework — don't repeat them.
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

    // Photos are optional: a detailed prompt alone is enough (D53).
    if (images.length === 0 && !teacherPrompt) {
      return NextResponse.json(
        { error: "Add a photo or describe the questions you want." },
        { status: 400 }
      );
    }

    const model = genAI.getGenerativeModel({
      model: MODEL_ID,
      generationConfig: {
        // Ask for JSON directly; the parser below stays as a safety net.
        responseMimeType: "application/json",
        temperature: 0.4,
      },
    });

    const hasImages = images.length > 0;
    const OUTPUT_SHAPE = `{"questions":[{"text":"...","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],"correctOptionKey":"B","explanation":"...","difficulty":"medium","answerFromImage":false}]}`;

    const instruction = `You are an expert question setter for Indian government-job competitive exams (Railway, SSC, Bank, BSSC, Bihar Police, Daroga/SI, Defence and similar).

TEACHER'S INSTRUCTIONS — follow these first; they override everything below:
${teacherPrompt || "(none — use sensible defaults: a general competitive exam at 10th–12th level, a realistic mix of easy/medium/hard, in English)"}

${
  hasImages
    ? `SOURCE: the attached image(s) (handwritten or printed).
Decide what the images contain:
- If they already contain complete multiple-choice questions (a question paper, book exercise or worksheet) and the teacher has not asked for new questions: TRANSCRIBE them — copy each question and its 4 options faithfully (fix only obvious OCR/handwriting noise; never change meaning, numbers or names), in the printed order, mapping 1/2/3/4, a/b/c/d or (क)/(ख)/(ग)/(घ) to "A"/"B"/"C"/"D" and removing the printed labels. Skip any question without exactly 4 readable options; never invent options. If the answer is marked in the image (tick, circle, bold, answer key) use it and set "answerFromImage": true; otherwise solve it carefully and set "answerFromImage": false. Return up to ${count} questions.
- Otherwise (notes, a textbook page, a concept): WRITE exactly ${count} NEW questions that test that content. Stay on the image's topic (you may apply it to new numbers or situations). Set "answerFromImage": false.`
    : `SOURCE: there is no image. WRITE exactly ${count} NEW questions based only on the teacher's instructions above. Set "answerFromImage": false.`
}

Quality rules for every question:
- Exactly 4 options keyed "A","B","C","D" and exactly ONE unambiguously correct answer in "correctOptionKey".
- Distractors are plausible and of the same type, unit and length as the answer (common mistakes, near values, related terms). Never "All of the above", "None of the above" or "Both A and B" (unless transcribing a printed question that has them).
- For numeric questions, actually compute the answer and build distractors from typical errors.
- Every fact must be correct; avoid answers that depend on today's date. Spread new correct answers across A–D.
- Unless the teacher says otherwise, match the level and style of the exam they mention, and write in the language they ask for (default English; Hindi in Devanagari when asked; keep the photo's language when transcribing).
- "explanation": one or two lines on why the answer is correct (for maths, the key step).
- "difficulty": "easy", "medium" or "hard" — label honestly.
- Write maths plainly (e.g. 3/4, x^2, √2, π). No LaTeX, no markdown.
${avoid.length ? `\nThese questions already exist — do NOT repeat or rephrase them:\n${avoid.map((q) => `- ${q}`).join("\n")}\n` : ""}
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
