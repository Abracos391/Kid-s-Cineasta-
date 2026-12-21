
export interface User {
  id: string;
  name: string;
  whatsapp: string; // Alterado de email para whatsapp
  password?: string; // Adicionado para autenticação
  plan: 'free' | 'premium' | 'enterprise';
  credits: number; 
  
  monthlyFreeUsed: number;
  monthlyPremiumTrialUsed: number;
  
  lastResetDate: number;

  isSchoolUser?: boolean;
  schoolName?: string;
  schoolStoriesUsed?: number;
  maxStudents?: number;
}

export interface Avatar {
  id: string;
  name: string;
  imageUrl: string;
  /** Optional pre-cut transparent full-body PNG sprite for crisp overlays and video thumbnails. */
  spriteUrl?: string;
  description: string;
}

export type ActorMovementType = 'walk_across' | 'enter_and_stay' | 'fly_across' | 'trot_across';
export type ActorDirection = 'left_to_right' | 'right_to_left';
export type ActorAltitude = 'ground' | 'sky';

export interface LivingSceneLayer {
  id: string;
  assetPrompt: string;
  imageUrl?: string;
  justificativaCoerencia?: string;
  animation?: 'pop_bounce' | 'bounce' | 'slide_in' | 'float' | 'sway' | 'walk_across' | 'enter_and_stay' | 'fly_across';
  movementType?: ActorMovementType;
  direction?: ActorDirection;
  altitude?: ActorAltitude;
  enterAtSeconds: number;
  durationSeconds?: number;
  position?: { x: number; y: number; scale: number };
}

export interface StoryAnalysis {
  epoca?: string;
  local?: string;
  temaCentral?: string;
  moodVisual?: string;
}

export interface LivingSceneConfig {
  storyAnalysis?: StoryAnalysis;
  backgroundPrompt?: string;
  backgroundImageUrl?: string;
  layers?: LivingSceneLayer[];
  titleAnimation?: 'cineasta_kids_gold_pop' | 'none' | 'sparkle_fade';
}

export type CharacterRole =
  | 'protagonist'
  | 'coprotagonist'
  | 'ally'
  | 'mentor'
  | 'antagonist'
  | 'cameo';

export type NarrativeFormat =
  | 'dialogue'
  | 'narration_with_dialogue'
  | 'mixed';

export type StoryGenre =
  | 'adventure'
  | 'comedy'
  | 'fantasy'
  | 'mystery'
  | 'scifi'
  | 'educational'
  | 'adventure_comedy';

export interface CharacterDirection {
  avatarId: string;
  role: CharacterRole;
  voiceName: string;
  personalityNote?: string;
}

export interface StoryDirectionConfig {
  ageRange: string;
  goal: string;
  customGoal?: string;
  genre: StoryGenre;
  narrativeFormat: NarrativeFormat;
  characterDirections: CharacterDirection[];
}

export type StoryEffectRegion = 'sky' | 'ground_behind' | 'atmosphere';

export type StoryEffectSfx =
  | 'none'
  | 'bloom'
  | 'rain'
  | 'wind'
  | 'bubbles'
  | 'star'
  | 'sparkle'
  | 'celebrate'
  | 'whoosh'
  | 'soft_step'
  | 'chime_soft';

export interface StoryEffectCue {
  id: string;
  trigger: string;
  startRatio: number;
  durationRatio: number;
  intensity: number;
  density: number;
  region: StoryEffectRegion;
  direction?: 'ltr' | 'rtl' | 'up' | 'down';
  sfx?: StoryEffectSfx;
}

export interface DialogueTurn {
  id: string;
  speakerType: 'narrator' | 'character';
  avatarId?: string;
  speakerName: string;
  role?: CharacterRole;
  emotion?: string;
  text: string;
  visualAction?: string;
  voiceName?: string;
  generatedAudio?: string;
  durationMs?: number;
  fxCues?: StoryEffectCue[];
}

export interface StoryUsageMetrics {
  mode: 'legacy' | 'cinematic';
  textModel: string;
  imageModel: string;
  ttsModel: string;
  textCalls: number;
  textInputTokens: number;
  textOutputTokens: number;
  imageCalls: number;
  ttsCalls: number;
  ttsChars: number;
  ttsInputTokens: number;
  ttsOutputTokens: number;
  estimatedCostUsd: number;
  measuredAt: number;
  notes?: string;
}

export interface StoryChapter {
  title: string;
  text: string;
  visualDescription: string;
  generatedImage?: string; 
  generatedAudio?: string; 
  lumaVideoUrl?: string; 
  livingScene?: LivingSceneConfig;
  dialogueTurns?: DialogueTurn[];
  presentAvatarIds?: string[];
  visualAction?: string;
  fxCues?: StoryEffectCue[];
}

export interface YoutubePromo {
  titles: string[];
  description: string;
  tags: string[];
  thumbnailPrompt: string; // Detalhado para criar capa no gerador
  thumbnailIdea: string;   // Dicas de layout e headlines para o Canva
  thumbnailText?: string;  // Texto curto de alto impacto de 2 a 4 palavras
}

export interface Story {
  id: string;
  title: string;
  theme: string;
  createdAt: number;
  chapters: StoryChapter[];
  characters: Avatar[];
  isPremium?: boolean;
  isEducational?: boolean; 
  voiceName?: string;
  narratorVoiceName?: string;
  style?: 'kids' | 'dynamic' | 'musical' | 'youtube';
  direction?: StoryDirectionConfig;
  usageMetrics?: StoryUsageMetrics;
  
  educationalGoal?: string;
  bnccCode?: string;
  youtubePromo?: YoutubePromo; // Metadados do YouTube exclusivos do administrador
  videoAspectRatio?: '16:9' | '9:16';
  animateDiffConfig?: {
    model: string;
    motionModule: string;
    totalFrames: number;
    fps: number;
    closeLoop: string;
    motionLora: string;
    motionLoraWeight: number;
    controlNetPreprocessor: string;
    controlNetModel: string;
    promptPrefix: string;
    promptSuffix: string;
    keyframes: { frame: number; prompt: string }[];
  };
}

export enum AppStatus {
  IDLE,
  LOADING,
  SUCCESS,
  ERROR
}

export type SchoolRole = 'director' | 'vice_director' | 'teacher' | 'student';

export interface SchoolMember {
  slotId: string;
  avatarId: string;
  role: SchoolRole;
}