// Exam profiles for AI question generation (D51). Shared by the admin builder (labels)
// and POST /api/generate (the `pattern` text goes into the prompt). Edit here to tune
// how questions are pitched for each exam.

export type ExamProfile = {
  id: string;
  label: string;
  /** Level, typical topics and question style — injected into the AI prompt. */
  pattern: string;
};

export const EXAM_PROFILES: ExamProfile[] = [
  {
    id: "general",
    label: "General competitive exam",
    pattern:
      "A general Indian government-job competitive exam at 10th–12th standard level: crisp factual and conceptual MCQs, moderate difficulty.",
  },
  {
    id: "railway_group_d",
    label: "Railway Group D (RRB)",
    pattern:
      "RRB Group D (10th level): General Science (NCERT 6–10 physics/chemistry/biology), Mathematics (arithmetic, percentages, ratio, time & work, simple interest), Reasoning and General Awareness/current affairs. Short, direct questions; arithmetic solvable in under a minute.",
  },
  {
    id: "rrb_ntpc",
    label: "Railway NTPC / ALP",
    pattern:
      "RRB NTPC/ALP (12th–graduate level): Mathematics (arithmetic, mensuration, algebra basics), General Intelligence & Reasoning, General Awareness (history, polity, geography, economy, science, current affairs). Slightly tougher than Group D, with two-step reasoning.",
  },
  {
    id: "ssc_gd",
    label: "SSC GD Constable",
    pattern:
      "SSC GD (10th level): General Knowledge & General Awareness, Elementary Mathematics, Reasoning, English/Hindi. Mostly one-step factual or simple arithmetic questions.",
  },
  {
    id: "ssc_cgl_chsl",
    label: "SSC CGL / CHSL / MTS",
    pattern:
      "SSC CGL/CHSL/MTS (12th–graduate level): Quantitative Aptitude (arithmetic, algebra, geometry, trigonometry, data interpretation), Reasoning, General Awareness and English. Exam-pattern traps, close distractors, speed-oriented calculations.",
  },
  {
    id: "bank",
    label: "Bank PO / Clerk (IBPS, SBI)",
    pattern:
      "IBPS/SBI PO & Clerk: Quantitative Aptitude (simplification, approximation, number series, DI, arithmetic), Reasoning (puzzles, syllogism, inequality, coding-decoding), English, Banking & financial awareness. Calculation-heavy, time-pressured.",
  },
  {
    id: "bssc",
    label: "BSSC (Bihar SSC)",
    pattern:
      "BSSC Inter/Graduate level (Bihar): General Studies with strong Bihar-specific GK (history, geography, polity, economy and schemes of Bihar), Science, Mathematics and Reasoning.",
  },
  {
    id: "bihar_police",
    label: "Bihar Police Constable (CSBC)",
    pattern:
      "CSBC Bihar Police Constable (12th level): General Knowledge, Bihar GK, current affairs, NCERT-level science and basic maths. Straightforward factual MCQs.",
  },
  {
    id: "bihar_si",
    label: "Bihar Daroga / SI (BPSSC)",
    pattern:
      "BPSSC Sub-Inspector/Daroga (graduate level): General Studies (Indian & Bihar history, polity, geography, economy, science, current affairs), Mathematics and Mental Ability. Analytical, statement-based and match-the-following styles are common.",
  },
  {
    id: "defence",
    label: "Defence (Agniveer / Army / NDA)",
    pattern:
      "Agniveer/Army GD and NDA-style: General Knowledge, defence awareness, NCERT science, Mathematics and Reasoning. Clear factual questions; maths at 10th–12th level.",
  },
  {
    id: "up_jh_police",
    label: "UP / Jharkhand Police",
    pattern:
      "UP Police / Jharkhand Police Constable & SI: General Knowledge with state-specific GK (UP or Jharkhand), General Hindi, Numerical ability, Mental aptitude and Reasoning.",
  },
];

export const DEFAULT_EXAM_ID = "general";

export function examProfile(id: string | null | undefined): ExamProfile {
  return EXAM_PROFILES.find((e) => e.id === id) ?? EXAM_PROFILES[0];
}

export type GenMode = "concept" | "extract";
export type GenDifficulty = "easy" | "mixed" | "hard";
export type GenLanguage = "en" | "hi" | "as_photo";
