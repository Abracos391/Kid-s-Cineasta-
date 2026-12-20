import {
  Avatar,
  CharacterDirection,
  CharacterRole,
  NarrativeFormat,
  StoryGenre,
  StoryUsageMetrics,
} from '../types';

export interface RoleOption {
  value: CharacterRole;
  label: string;
  emoji: string;
  shortDesc: string;
  weightHint: string;
}

export const ROLE_OPTIONS: RoleOption[] = [
  {
    value: 'protagonist',
    label: 'Protagonista',
    emoji: '⭐',
    shortDesc: 'Conduz a jornada e vive a grande transformação.',
    weightHint: 'Principal',
  },
  {
    value: 'coprotagonist',
    label: 'Coprotagonista',
    emoji: '🤝',
    shortDesc: 'Divide o centro da aventura com o protagonista.',
    weightHint: 'Co-principal',
  },
  {
    value: 'ally',
    label: 'Aliado',
    emoji: '🛡️',
    shortDesc: 'Acompanha, reage e ajuda sem assumir o protagonismo.',
    weightHint: 'Frequente / Apoio',
  },
  {
    value: 'mentor',
    label: 'Mentor',
    emoji: '🦉',
    shortDesc: 'Pode aparecer pouco, mas dá o conselho decisivo.',
    weightHint: 'Decisivo',
  },
  {
    value: 'antagonist',
    label: 'Antagonista ou desafio',
    emoji: '⚡',
    shortDesc: 'Cria um obstáculo ou tensão lúdica para ser superada.',
    weightHint: 'Opcional',
  },
  {
    value: 'cameo',
    label: 'Participação especial',
    emoji: '✨',
    shortDesc: 'Aparição breve e marcante em um momento-chave.',
    weightHint: 'Breve',
  },
];

export const ROLE_LABEL_MAP: Record<CharacterRole, string> = ROLE_OPTIONS.reduce(
  (acc, item) => {
    acc[item.value] = item.label;
    return acc;
  },
  {} as Record<CharacterRole, string>
);

export const ROLE_EMOJI_MAP: Record<CharacterRole, string> = ROLE_OPTIONS.reduce(
  (acc, item) => {
    acc[item.value] = item.emoji;
    return acc;
  },
  {} as Record<CharacterRole, string>
);

export interface AgeOption {
  value: string;
  label: string;
  badge: string;
  guidance: string;
}

export const AGE_OPTIONS: AgeOption[] = [
  {
    value: '2-3',
    label: '2 a 3 anos',
    badge: 'Bebês & Pequenos',
    guidance: 'Frases bem curtas, repetições carinhosas, onomatopeias simples e conflitos super leves.',
  },
  {
    value: '4-5',
    label: '4 a 5 anos',
    badge: 'Pré-escola',
    guidance: 'Vocabulário acessível, humor leve, descobertas claras e ritmo alegre.',
  },
  {
    value: '6-7',
    label: '6 a 7 anos',
    badge: 'Alfabetização',
    guidance: 'Diálogos divertidos, pequenas pistas e jogos de palavras, conflitos lúdicos com cooperação.',
  },
  {
    value: '8-10',
    label: '8 a 10 anos',
    badge: 'Aventureiros',
    guidance: 'Vocabulário rico, humor inteligente, mistérios coerentes e desenvolvimento de personagens.',
  },
];

export const GOAL_PRESETS = [
  { id: 'fun', label: 'Diversão e aventura', emoji: '🎈' },
  { id: 'friendship', label: 'Amizade e companheirismo', emoji: '💛' },
  { id: 'courage', label: 'Coragem e superação', emoji: '🦁' },
  { id: 'learning', label: 'Aprendizado', emoji: '📚' },
  { id: 'creativity', label: 'Criatividade e imaginação', emoji: '🎨' },
  { id: 'curiosity', label: 'Descoberta e curiosidade', emoji: '🔍' },
  { id: 'problem_solving', label: 'Resolução de problemas', emoji: '🧩' },
  { id: 'respect', label: 'Respeito e cooperação', emoji: '🤝' },
];

export interface GenreOption {
  value: StoryGenre;
  label: string;
  emoji: string;
  desc: string;
}

export const GENRE_OPTIONS: GenreOption[] = [
  { value: 'adventure', label: 'Aventura', emoji: '🗺️', desc: 'Jornada empolgante com descobertas e movimento.' },
  { value: 'comedy', label: 'Comédia', emoji: '😄', desc: 'Situações engraçadas, trapalhadas e humor leve.' },
  { value: 'fantasy', label: 'Fantasia', emoji: '🪄', desc: 'Mundos mágicos, criaturas e encantamento.' },
  { value: 'mystery', label: 'Mistério', emoji: '🕵️', desc: 'Pistas curiosas, perguntas e revelação surpreendente.' },
  { value: 'scifi', label: 'Ficção científica', emoji: '🚀', desc: 'Invenções, robôs, espaço e ciência lúdica.' },
  { value: 'educational', label: 'Conto educativo', emoji: '🌱', desc: 'Aprender um valor ou hábito dentro da história.' },
  { value: 'adventure_comedy', label: 'Aventura com humor', emoji: '🎭', desc: 'Ação divertida com piadas leves e ritmo dinâmico.' },
];

export interface NarrativeFormatOption {
  value: NarrativeFormat;
  label: string;
  subtitle: string;
  badge: string;
  emoji: string;
  description: string;
}

export const NARRATIVE_FORMAT_OPTIONS: NarrativeFormatOption[] = [
  {
    value: 'dialogue',
    label: 'Opção A — Diálogos',
    subtitle: 'Sem narrador',
    badge: 'Cinema / Desenho',
    emoji: '💬',
    description:
      'Os personagens conduzem tudo pelas próprias falas e conversas contínuas. As ações aparecem visualmente nas cenas.',
  },
  {
    value: 'narration_with_dialogue',
    label: 'Opção B — Narração com diálogos',
    subtitle: 'Narrador guia + falas-chave',
    badge: 'Equilibrado',
    emoji: '📖',
    description:
      'Um narrador apresenta o contexto essencial, enquanto os personagens ganham personalidade em diálogos importantes.',
  },
  {
    value: 'mixed',
    label: 'Opção C — Narrativa mista',
    subtitle: 'Alternância dinâmica',
    badge: 'Dinâmico',
    emoji: '🎬',
    description:
      'Alterna entre narração para conectar cenas e diálogos expressivos dos personagens conduzindo os acontecimentos.',
  },
];

export interface VoiceOption {
  value: string;
  label: string;
  profile: string;
  suggestedFor: string;
}

export const CHARACTER_VOICES: VoiceOption[] = [
  { value: 'Kore', label: 'Kore', profile: 'Feminina suave e clara', suggestedFor: 'Protagonista / Jovem' },
  { value: 'Puck', label: 'Puck', profile: 'Masculina jovem e alegre', suggestedFor: 'Aventureiro / Aliado' },
  { value: 'Aoede', label: 'Aoede', profile: 'Feminina doce e acolhedora', suggestedFor: 'Mentora / Amiga' },
  { value: 'Charon', label: 'Charon', profile: 'Masculina serena e firme', suggestedFor: 'Mentor / Narrador' },
  { value: 'Fenrir', label: 'Fenrir', profile: 'Masculina grave e marcante', suggestedFor: 'Desafio / Criatura' },
  { value: 'Zephyr', label: 'Zephyr', profile: 'Brilhante e expressiva', suggestedFor: 'Energia / Comédia' },
  { value: 'Leda', label: 'Leda', profile: 'Delicada e curiosa', suggestedFor: 'Infantil / Fantasia' },
  { value: 'Orus', label: 'Orus', profile: 'Segura e narrativa', suggestedFor: 'Narrador / Guardião' },
];

export const getVoiceLabel = (voiceName?: string): string => {
  const found = CHARACTER_VOICES.find((v) => v.value === voiceName);
  return found ? `${found.label} (${found.profile})` : voiceName || 'Kore';
};

/**
 * Picks distinct prebuilt voices for each avatar so two characters never share
 * the same voice unless there are more characters than available voices.
 */
export function assignDistinctVoices(
  avatars: Avatar[],
  existingDirections: CharacterDirection[] = [],
  narratorVoice: string = 'Orus'
): CharacterDirection[] {
  const used = new Set<string>([narratorVoice]);
  const pool = CHARACTER_VOICES.map((v) => v.value);

  return avatars.map((avatar, index) => {
    const existing = existingDirections.find((d) => d.avatarId === avatar.id);
    if (existing && existing.voiceName && !used.has(existing.voiceName)) {
      used.add(existing.voiceName);
      return existing;
    }

    // Simple heuristic using description/name hints for more natural initial cast
    const hint = `${avatar.name} ${avatar.description}`.toLowerCase();
    const preferredOrder =
      hint.includes('robô') || hint.includes('robot') || hint.includes('menino') || hint.includes('boy') || hint.includes('leão') || hint.includes('dog')
        ? ['Puck', 'Charon', 'Fenrir', 'Zephyr', 'Kore', 'Aoede', 'Leda', 'Orus']
        : hint.includes('menina') || hint.includes('girl') || hint.includes('fada') || hint.includes('princesa') || hint.includes('cat')
        ? ['Kore', 'Aoede', 'Leda', 'Zephyr', 'Puck', 'Charon', 'Orus', 'Fenrir']
        : pool;

    const chosen =
      preferredOrder.find((v) => !used.has(v)) ||
      pool[index % pool.length];
    used.add(chosen);

    return {
      avatarId: avatar.id,
      role: existing?.role || (index === 0 ? 'protagonist' : index === 1 ? 'ally' : 'mentor'),
      voiceName: chosen,
      personalityNote: existing?.personalityNote,
    };
  });
}

/**
 * Suggests balanced narrative roles for the selected avatars without forcing an antagonist.
 */
export function suggestCharacterRoles(avatars: Avatar[], current: CharacterDirection[] = []): CharacterDirection[] {
  const byId = new Map(current.map((d) => [d.avatarId, d]));
  const total = avatars.length;

  const baseRoles: CharacterRole[] =
    total === 1
      ? ['protagonist']
      : total === 2
      ? ['protagonist', 'ally']
      : total === 3
      ? ['protagonist', 'coprotagonist', 'mentor']
      : ['protagonist', 'coprotagonist', 'ally', 'mentor', 'cameo'];

  const drafted = avatars.map((avatar, idx) => {
    const prev = byId.get(avatar.id);
    const desc = `${avatar.name} ${avatar.description}`.toLowerCase();
    let role = baseRoles[idx] || 'cameo';
    if (idx >= 2 && (desc.includes('coruja') || desc.includes('sábio') || desc.includes('mestre') || desc.includes('avô') || desc.includes('professor'))) {
      role = 'mentor';
    }
    return {
      avatarId: avatar.id,
      role,
      voiceName: prev?.voiceName || CHARACTER_VOICES[idx % CHARACTER_VOICES.length].value,
      personalityNote: prev?.personalityNote,
    };
  });

  return assignDistinctVoices(avatars, drafted);
}

/**
 * Ensures there is always a single clear protagonist among selected characters.
 */
export function ensureValidProtagonist(directions: CharacterDirection[]): CharacterDirection[] {
  if (directions.length === 0) return directions;
  const protagonistCount = directions.filter((d) => d.role === 'protagonist').length;
  if (protagonistCount === 1) return directions;
  if (protagonistCount === 0) {
    return directions.map((d, idx) => (idx === 0 ? { ...d, role: 'protagonist' } : d));
  }
  let keptFirst = false;
  return directions.map((d) => {
    if (d.role === 'protagonist') {
      if (!keptFirst) {
        keptFirst = true;
        return d;
      }
      return { ...d, role: 'coprotagonist' };
    }
    return d;
  });
}

// Reference rate notes (USD) — clearly tagged as ESTIMATED for internal app budgeting
// (Documented Google AI Studio public pricing varies by model tier; preview/internal aliases use conservative reference rates.)
export const REFERENCE_RATES_USD = {
  textInputPer1M: 0.30, // Estimated reference
  textOutputPer1M: 2.50, // Estimated reference
  imagePerGenerated: 0.039, // Standard ~1290 image output tokens @ $30/1M (Google docs reference for Flash Lite Image)
  ttsInputPer1M: 0.50, // Estimated reference
  ttsOutputPer1M: 10.00, // Estimated reference (audio output tokens)
};

export function createEmptyUsageMetrics(mode: 'legacy' | 'cinematic'): StoryUsageMetrics {
  return {
    mode,
    textModel: 'gemini-3.6-flash',
    imageModel: 'gemini-3.1-flash-lite-image',
    ttsModel: 'gemini-3.1-flash-tts-preview',
    textCalls: 0,
    textInputTokens: 0,
    textOutputTokens: 0,
    imageCalls: 0,
    ttsCalls: 0,
    ttsChars: 0,
    ttsInputTokens: 0,
    ttsOutputTokens: 0,
    estimatedCostUsd: 0,
    measuredAt: Date.now(),
  };
}

export function calculateEstimatedStoryCost(metrics: Partial<StoryUsageMetrics>): number {
  const textIn = (metrics.textInputTokens || 0) / 1_000_000;
  const textOut = (metrics.textOutputTokens || 0) / 1_000_000;
  const images = metrics.imageCalls || 0;
  const ttsIn = (metrics.ttsInputTokens || 0) / 1_000_000;
  const ttsOut = (metrics.ttsOutputTokens || 0) / 1_000_000;

  // If audio token counts weren't returned, estimate ~1 token per 0.04s / ~60 tokens per 20 chars as rough fallback
  const fallbackTtsOutTokens =
    metrics.ttsOutputTokens && metrics.ttsOutputTokens > 0
      ? 0
      : ((metrics.ttsChars || 0) * 2.5) / 1_000_000;

  const cost =
    textIn * REFERENCE_RATES_USD.textInputPer1M +
    textOut * REFERENCE_RATES_USD.textOutputPer1M +
    images * REFERENCE_RATES_USD.imagePerGenerated +
    ttsIn * REFERENCE_RATES_USD.ttsInputPer1M +
    (ttsOut + fallbackTtsOutTokens) * REFERENCE_RATES_USD.ttsOutputPer1M;

  return Number(cost.toFixed(5));
}

export function accumulateUsage(
  current: StoryUsageMetrics | undefined,
  mode: 'legacy' | 'cinematic',
  delta: Partial<StoryUsageMetrics>
): StoryUsageMetrics {
  const base = current || createEmptyUsageMetrics(mode);
  const next: StoryUsageMetrics = {
    ...base,
    mode: base.mode || mode,
    textModel: delta.textModel || base.textModel,
    imageModel: delta.imageModel || base.imageModel,
    ttsModel: delta.ttsModel || base.ttsModel,
    textCalls: base.textCalls + (delta.textCalls || 0),
    textInputTokens: base.textInputTokens + (delta.textInputTokens || 0),
    textOutputTokens: base.textOutputTokens + (delta.textOutputTokens || 0),
    imageCalls: base.imageCalls + (delta.imageCalls || 0),
    ttsCalls: base.ttsCalls + (delta.ttsCalls || 0),
    ttsChars: base.ttsChars + (delta.ttsChars || 0),
    ttsInputTokens: base.ttsInputTokens + (delta.ttsInputTokens || 0),
    ttsOutputTokens: base.ttsOutputTokens + (delta.ttsOutputTokens || 0),
    measuredAt: Date.now(),
    estimatedCostUsd: 0,
  };
  next.estimatedCostUsd = calculateEstimatedStoryCost(next);
  return next;
}
