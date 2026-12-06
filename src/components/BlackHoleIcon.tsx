import React from "react";

interface BlackHoleIconProps {
  size?: number;
  className?: string;
}

/**
 * GlassTop signature Black Hole icon: deep event horizon core with a tilted luminous accretion disk.
 */
export const BlackHoleIcon: React.FC<BlackHoleIconProps> = ({
  size = 16,
  className = "",
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <defs>
        <radialGradient id="bh-halo" cx="50%" cy="50%" r="50%">
          <stop offset="40%" stopColor="#000000" stopOpacity="1" />
          <stop offset="68%" stopColor="#93c5fd" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="bh-disk" x1="2" y1="14" x2="22" y2="10" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.1" />
          <stop offset="30%" stopColor="#e0f2fe" stopOpacity="0.95" />
          <stop offset="55%" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="80%" stopColor="#93c5fd" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.1" />
        </linearGradient>
      </defs>
      {/* Gravitational lensing outer photon ring */}
      <circle cx="12" cy="12" r="8.2" fill="url(#bh-halo)" />
      {/* Back half of tilted accretion disk */}
      <ellipse
        cx="12"
        cy="12"
        rx="10.4"
        ry="3.1"
        transform="rotate(-18 12 12)"
        stroke="url(#bh-disk)"
        strokeWidth="1.4"
        opacity="0.7"
      />
      {/* Pure black event horizon singularity */}
      <circle cx="12" cy="12" r="4.8" fill="#030306" stroke="rgba(224,242,254,0.8)" strokeWidth="0.9" />
      {/* Front bright lensing arc */}
      <path
        d="M2.6 15.1C5.4 16.5 9.6 15.8 13.5 14.5C17.4 13.2 20.5 11.2 21.4 8.9"
        stroke="url(#bh-disk)"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
};
