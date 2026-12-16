"use client";

import { motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import type { ReactNode } from "react";

export function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  // Keep the content visible in the server render and when JavaScript or motion
  // is unavailable. The former animated wrapper could leave primary content at
  // opacity: 0 for people who request reduced motion.
  void delay;
  return <div className={className}>{children}</div>;
}

export function IslamicPattern({ className = "", tone = "gold" }: { className?: string; tone?: "gold" | "green" | "light" }) {
  return <span aria-hidden="true" className={`islamic-pattern islamic-pattern--${tone} ${className}`} />;
}

export function MadinahScene() {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      className="madinah-scene"
      aria-hidden="true"
      animate={reduceMotion ? undefined : { y: [0, -8, 0], rotate: [0, 0.35, 0] }}
      transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
    >
      <div className="madinah-scene__halo" />
      <div className="madinah-scene__moon" />
      <div className="madinah-scene__minaret madinah-scene__minaret--one"><i /></div>
      <div className="madinah-scene__minaret madinah-scene__minaret--two"><i /></div>
      <div className="madinah-scene__dome"><span /></div>
      <div className="madinah-scene__base" />
      <div className="madinah-scene__arch madinah-scene__arch--one" />
      <div className="madinah-scene__arch madinah-scene__arch--two" />
      <div className="madinah-scene__glow" />
    </motion.div>
  );
}

export function MadinahPhoto() {
  return (
    <div className="madinah-photo">
      <span className="madinah-photo__frame">
        <Image src="/madinah-hero.jpg" alt="A sunlit mosque in Madinah" fill priority sizes="(max-width: 520px) 88vw, (max-width: 800px) 82vw, 47vw" />
        <span className="madinah-photo__veil" />
        <span className="madinah-photo__caption"><strong>Al-Madinah Al-Munawwarah</strong>A city of remembrance, love, and peace.</span>
      </span>
    </div>
  );
}
