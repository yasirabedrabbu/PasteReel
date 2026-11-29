import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';

const LINES = ['PASTE YOUR', 'VIDEO CODE', 'GET AN MP4'];

export default function Video() {
  const frame = useCurrentFrame();
  const {fps, durationInFrames} = useVideoConfig();
  const t = frame / fps;

  // slow drifting glow
  const gx = 50 + Math.sin(t * 0.8) * 18;
  const gy = 40 + Math.cos(t * 0.6) * 14;

  return (
    <AbsoluteFill style={{background: '#080B0A', fontFamily: 'Inter, system-ui, sans-serif'}}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(45% 45% at ${gx}% ${gy}%, rgba(93,242,190,0.22), transparent 70%),
                       radial-gradient(40% 40% at ${100 - gx}% ${100 - gy}%, rgba(120,90,255,0.20), transparent 70%)`,
        }}
      />

      {/* grid */}
      <AbsoluteFill
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px)',
          backgroundSize: '80px 80px',
          maskImage: 'radial-gradient(70% 70% at 50% 50%, black, transparent)',
        }}
      />

      <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center'}}>
        {LINES.map((line, i) => {
          const s = spring({frame: frame - 8 - i * 7, fps, config: {damping: 16, stiffness: 120, mass: 0.8}});
          const out = interpolate(frame, [durationInFrames - 18, durationInFrames - 4], [1, 0], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          });
          return (
            <div
              key={line}
              style={{
                fontSize: 128,
                fontWeight: 900,
                letterSpacing: -3,
                lineHeight: 1.04,
                color: i === 2 ? '#5DF2BE' : '#F4F7F5',
                transform: `translateY(${(1 - s) * 46}px) scale(${0.94 + 0.06 * s})`,
                opacity: s * out,
              }}
            >
              {line}
            </div>
          );
        })}
      </AbsoluteFill>

      <AbsoluteFill style={{justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 56}}>
        <div
          style={{
            fontFamily: 'ui-monospace, monospace',
            fontSize: 26,
            letterSpacing: 6,
            color: '#7E8A86',
            opacity: interpolate(frame, [40, 60], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}),
          }}
        >
          1920 × 1080 · 30FPS · H.264
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
