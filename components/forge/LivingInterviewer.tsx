'use client';
/**
 * The interviewer as a living anvil. Speaking: orange glow, sparks thrown in time with the AI's voice.
 * Listening: blue pulse that follows the candidate's microphone. Otherwise: a slow breathing glow.
 */
import { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';

export type Mood = 'speaking' | 'listening' | 'idle';
type Spark = { x: number; y: number; vx: number; vy: number; life: number; max: number; hot: boolean };

const GLOW: Record<Mood, string> = { speaking: 'rgba(249,115,22,0.6)', listening: 'rgba(56,189,248,0.5)', idle: 'rgba(249,115,22,0.22)' };
const PULSE: Record<Mood, { scale: number[]; opacity: number[]; duration: number }> = {
  speaking: { scale: [1, 1.12, 1], opacity: [0.85, 1, 0.85], duration: 0.9 },
  listening: { scale: [0.94, 1.1, 0.94], opacity: [0.6, 1, 0.6], duration: 1.8 },
  idle: { scale: [0.92, 1.02, 0.92], opacity: [0.5, 0.8, 0.5], duration: 4.5 },
};

export function LivingInterviewer({ mood, voiceLevel, micLevel }: { mood: Mood; voiceLevel: () => number; micLevel: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bar = useRef<SVGRectElement>(null);
  const still = useReducedMotion();
  const read = useRef(voiceLevel);
  useEffect(() => {
    read.current = voiceLevel;
  }, [voiceLevel]);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || still || mood !== 'speaking') return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = (c.width = c.clientWidth * dpr);
    const h = (c.height = c.clientHeight * dpr);
    const sparks: Spark[] = [];
    let last = performance.now();
    let owed = 0;
    let raf = 0;
    const frame = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const level = read.current();
      // Loud syllables throw many fast sparks; silence throws none.
      owed += level > 0.03 ? level * 130 * dt : 0;
      for (; owed >= 1 && sparks.length < 160; owed--) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2;
        const v = (110 + Math.random() * 210) * (0.5 + level) * dpr;
        sparks.push({ x: w * (0.5 + (Math.random() - 0.5) * 0.1), y: h * 0.47, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.4 + Math.random() * 0.5, hot: Math.random() < 0.35 });
      }
      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = 'round';
      ctx.lineWidth = 2 * dpr;
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life += dt;
        if (s.life > s.max) {
          sparks.splice(i, 1);
          continue;
        }
        s.vy += 380 * dpr * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        ctx.strokeStyle = s.hot ? `rgba(255,241,194,${1 - s.life / s.max})` : `rgba(249,115,22,${1 - s.life / s.max})`;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03);
        ctx.stroke();
      }
      bar.current?.setAttribute('transform', `translate(68 46.5) scale(${1 + level * 0.5} ${1 + level * 1.4}) translate(-68 -46.5)`);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const barEl = bar.current;
    return () => {
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, w, h);
      barEl?.removeAttribute('transform');
    };
  }, [mood, still]);

  const p = PULSE[mood];
  return (
    <div className="relative mx-auto flex h-44 w-full max-w-[300px] items-center justify-center" aria-hidden="true" data-mood={mood}>
      <motion.div className="absolute size-40" animate={{ scale: mood === 'listening' && !still ? 1 + Math.min(1, micLevel) * 0.35 : 1 }} transition={{ duration: 0.3, ease: 'easeOut' }}>
        <motion.div
          key={mood}
          className="size-full rounded-full"
          style={{ background: `radial-gradient(circle, ${GLOW[mood]}, transparent 68%)` }}
          initial={{ opacity: 0 }}
          animate={still ? { opacity: 0.9 } : { scale: p.scale, opacity: p.opacity }}
          transition={still ? { duration: 0.3 } : { duration: p.duration, repeat: Infinity, ease: 'easeInOut' }}
        />
      </motion.div>
      <svg viewBox="0 0 120 120" className="relative size-24">
        <path d="M30 50 H106 V64 H90 C84 64 80 68 80 74 V82 H92 V96 H28 V82 H40 V74 C40 68 36 64 30 64 C21 64 13 60 6 57 C13 53 21 50 30 50 Z" fill="var(--color-ink)" />
        <motion.rect ref={bar} x="52" y="43" width="32" height="7" rx="3.5" animate={{ fill: mood === 'listening' ? '#38bdf8' : '#f97316' }} transition={{ duration: 0.4, ease: 'easeOut' }} />
      </svg>
      <canvas ref={canvas} className="absolute inset-0 size-full" />
    </div>
  );
}
