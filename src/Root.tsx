import React from 'react';
import {CalculateMetadataFunction, Composition} from 'remotion';
import Video from './Video';

export type PasteReelProps = {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
};

const calc: CalculateMetadataFunction<PasteReelProps> = ({props}) => ({
  durationInFrames: props.durationInFrames,
  fps: props.fps,
  width: props.width,
  height: props.height,
});

const DEFAULT: PasteReelProps = {
  durationInFrames: 240,
  fps: 30,
  width: 1920,
  height: 1080,
};

export const Root: React.FC = () => (
  <Composition
    id="PasteReel"
    component={Video as React.FC}
    defaultProps={DEFAULT}
    calculateMetadata={calc}
    durationInFrames={DEFAULT.durationInFrames}
    fps={DEFAULT.fps}
    width={DEFAULT.width}
    height={DEFAULT.height}
  />
);
