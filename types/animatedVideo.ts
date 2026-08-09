export interface AnimatedScene {
  id: string;
  sceneNumber: number;
  durationSeconds: number; // 3 to 10 seconds
  visualAnimationPrompt: string; // 3D Pixar animation prompt in English for AI video tools
  narrationText: string; // Text for narration audio
  suggestedSFX?: string; // E.g., [SFX: Risada engraçada]
  
  // Uploaded / Generated assets
  uploadedVideoUrl?: string; // Data URL or File Blob URL or HTTP link for MP4 clip
  uploadedVideoName?: string;
  generatedAudioUrl?: string; // Data URL or Blob URL or HTTP link for narration MP3/WAV
  isGeneratingAudio?: boolean;
}

export interface AnimatedVideoProject {
  id: string;
  title: string;
  rawScript: string;
  aspectRatio: '9:16' | '16:9'; // Shorts (9:16) or Horizontal (16:9)
  targetSceneDuration: number; // Duration per scene (3s to 10s)
  voiceName?: string;
  createdAt: number;
  updatedAt: number;
  
  scenes: AnimatedScene[];
  
  // Shotstack rendering metadata
  shotstackRenderId?: string;
  shotstackStatus?: 'idle' | 'queued' | 'rendering' | 'done' | 'failed';
  shotstackProgress?: number;
  renderedVideoUrl?: string;
  shotstackPayloadJson?: string;
  
  // YouTube Metadata
  youtubePromo?: {
    titles: string[];
    description: string;
    tags: string[];
    thumbnailPrompt: string;
    thumbnailIdea: string;
    thumbnailText: string;
  };
}
