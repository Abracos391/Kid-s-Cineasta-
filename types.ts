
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

export interface StoryChapter {
  title: string;
  text: string;
  visualDescription: string;
  generatedImage?: string; 
  generatedAudio?: string; 
  lumaVideoUrl?: string; 
  livingScene?: LivingSceneConfig;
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
  style?: 'kids' | 'dynamic' | 'musical' | 'youtube';
  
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