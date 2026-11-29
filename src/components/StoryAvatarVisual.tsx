import React, { useEffect, useState } from 'react';
import {
  Camera,
  Car,
  Cpu,
  Droplets,
  Flame,
  Gem,
  Hammer,
  HardHat,
  Laptop,
  Layers,
  Paintbrush,
  Ruler,
  Scissors,
  Shield,
  Shirt,
  Smartphone,
  Snowflake,
  Sparkles,
  Sun,
  Trees,
  Truck,
  Utensils,
  Wrench,
  Zap,
} from 'lucide-react';
import { sanitizeMediaUrl } from '../lib/url';

interface StoryAvatarVisualProps {
  name: string;
  avatarUrl?: string;
  variant?: string;
  specialty?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

export const StoryAvatarVisual: React.FC<StoryAvatarVisualProps> = ({
  name,
  avatarUrl,
  variant = 'default',
  specialty,
  size = 'md',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const safeAvatarUrl = sanitizeMediaUrl(avatarUrl);

  useEffect(() => {
    setImgFailed(false);
  }, [safeAvatarUrl]);

  const sizeClasses =
    size === 'xs'
      ? 'w-7 h-7 text-[10px]'
      : size === 'sm'
        ? 'w-11 h-11 text-xs'
        : size === 'lg'
          ? 'w-16 h-16 text-lg'
          : 'w-14 h-14 text-sm';

  if (safeAvatarUrl && !imgFailed) {
    return (
      <img
        src={safeAvatarUrl}
        alt={specialty ? `${name} - ${specialty}` : name}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setImgFailed(true)}
        className={`${sizeClasses} rounded-full object-cover bg-slate-200 border border-slate-200 dark:bg-[#132955] dark:border-white/15 shrink-0`}
      />
    );
  }

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const gradientByVariant: Record<string, string> = {
    solar: 'from-amber-500 to-orange-600',
    plomb: 'from-cyan-500 to-blue-700',
    clim: 'from-sky-400 to-teal-600',
    electric: 'from-blue-500 to-indigo-700',
    masonry: 'from-slate-500 to-slate-800',
    wood: 'from-amber-700 to-stone-800',
    default: 'from-blue-600 to-indigo-800',
  };

  const bg = gradientByVariant[variant] ?? gradientByVariant.default;

  return (
    <div
      className={`${sizeClasses} rounded-full bg-gradient-to-br ${bg} flex items-center justify-center font-display font-bold text-white shadow-inner select-none shrink-0`}
      aria-label={specialty ? `${name} - ${specialty}` : name}
    >
      {initials || 'FJ'}
    </div>
  );
};

export const CategoryIcon: React.FC<{ iconName: string; className?: string }> = ({
  iconName,
  className = 'w-5 h-5 text-[#3B82F6]',
}) => {
  switch (iconName) {
    case 'zap':
      return <Zap className={className} />;
    case 'droplets':
      return <Droplets className={className} />;
    case 'snowflake':
      return <Snowflake className={className} />;
    case 'hardhat':
      return <HardHat className={className} />;
    case 'hammer':
      return <Hammer className={className} />;
    case 'paintbrush':
      return <Paintbrush className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'sun':
      return <Sun className={className} />;
    case 'laptop':
      return <Laptop className={className} />;
    case 'wrench':
      return <Wrench className={className} />;
    case 'car':
      return <Car className={className} />;
    case 'scissors':
      return <Scissors className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'smartphone':
      return <Smartphone className={className} />;
    case 'ruler':
      return <Ruler className={className} />;
    case 'trees':
      return <Trees className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'truck':
      return <Truck className={className} />;
    case 'camera':
      return <Camera className={className} />;
    case 'utensils':
      return <Utensils className={className} />;
    case 'shirt':
      return <Shirt className={className} />;
    case 'gem':
      return <Gem className={className} />;
    case 'layers':
      return <Layers className={className} />;
    case 'cpu':
      return <Cpu className={className} />;
    default:
      return <Wrench className={className} />;
  }
};

interface SegmentedStoryRingProps {
  seenFlags: boolean[];
  children: React.ReactNode;
}

export const SegmentedStoryRing: React.FC<SegmentedStoryRingProps> = ({
  seenFlags,
  children,
}) => {
  const count = Math.max(1, seenFlags.length);
  const radius = 31;
  const circumference = 2 * Math.PI * radius;
  const gap = count === 1 ? 0 : Math.min(6, circumference / (count * 3));
  const segLen = Math.max(2, (circumference - count * gap) / count);

  return (
    <div className="relative w-[68px] h-[68px] flex items-center justify-center shrink-0">
      <svg
        viewBox="0 0 68 68"
        className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="fjStoryRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#22C55E" />
            <stop offset="50%" stopColor="#3B82F6" />
            <stop offset="100%" stopColor="#38BDF8" />
          </linearGradient>
        </defs>
        {Array.from({ length: count }).map((_, idx) => {
          const seen = Boolean(seenFlags[idx]);
          const offset = -(idx * (segLen + gap));
          return (
            <circle
              key={idx}
              cx="34"
              cy="34"
              r={radius}
              fill="none"
              stroke={seen ? '#64748B' : 'url(#fjStoryRingGrad)'}
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeDasharray={`${segLen} ${circumference}`}
              strokeDashoffset={offset}
            />
          );
        })}
      </svg>
      <div className="p-[2px] rounded-full bg-slate-50 dark:bg-[#0B1A36] group-hover:scale-105 transition-transform">
        {children}
      </div>
    </div>
  );
};

