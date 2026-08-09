export interface LumaGenerationResult {
  id: string;
  state: 'queued' | 'generating' | 'completed' | 'failed';
  videoUrl?: string;
  progress?: number;
  message?: string;
}

export const lumaService = {
  /**
   * Triggers the Luma generation of a video from a static image URL.
   * Calls our secure server-side proxy route to keep the Luma API key safe.
   */
  generateLumaVideo: async (imageUrl: string, prompt?: string): Promise<string> => {
    try {
      const response = await fetch('/api/generate-luma-video', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ imageUrl, prompt }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || 'Falha ao solicitar animação do Luma AI.');
      }

      const data = await response.json();
      if (data.success && data.id) {
        return data.id;
      }
      throw new Error(data.error || 'Nenhum identificador de geração retornado.');
    } catch (error: any) {
      console.error('Error generating Luma video:', error);
      throw error;
    }
  },

  /**
   * Checks the status of a Luma video generation.
   * Calls our secure server-side proxy route.
   */
  checkStatus: async (generationId: string): Promise<LumaGenerationResult> => {
    try {
      const response = await fetch(`/api/luma-video-status/${generationId}`);
      if (!response.ok) {
        throw new Error(`Failed to fetch Luma status. HTTP Status: ${response.status}`);
      }

      const data = await response.json();
      return {
        id: data.id || generationId,
        state: data.state || 'failed',
        videoUrl: data.assets?.video,
        progress: data.progress !== undefined ? data.progress : (data.state === 'completed' ? 100 : 0),
        message: data.message
      };
    } catch (error: any) {
      console.error('Error checking Luma status:', error);
      return {
        id: generationId,
        state: 'failed',
        progress: 0,
        message: error.message || 'Falha na conexão de status.'
      };
    }
  }
};
