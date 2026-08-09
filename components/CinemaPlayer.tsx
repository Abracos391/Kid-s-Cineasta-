import React from 'react';
import { Story } from '../types';
import { CineastaPlayer } from './CineastaPlayer';

interface CinemaPlayerProps {
  story: Story;
  onClose: () => void;
  onUpdateStory?: (updatedStory: Story) => void;
  initialMode?: 'selection' | 'playback' | 'record';
}

export const CinemaPlayer: React.FC<CinemaPlayerProps> = (props) => {
  return <CineastaPlayer {...props} />;
};

export default CinemaPlayer;
