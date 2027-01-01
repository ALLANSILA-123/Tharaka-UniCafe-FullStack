import { useState } from 'react';
import {
  Coffee,
  Croissant,
  Flame,
  Salad,
  Sunrise,
  Utensils,
} from 'lucide-react';
import { MenuCategory } from '../types';

interface FoodVisualProps {
  name: string;
  category: MenuCategory;
  imageUrl?: string;
  className?: string;
}

export function resolveFoodImageUrl(imageUrl?: string): string | undefined {
  const value = imageUrl?.trim();
  if (!value) return undefined;
  const uploadsOrigin = import.meta.env.DEV
    ? `http://${window.location.hostname}:3001`
    : window.location.origin;
  try {
    const url = new URL(value, window.location.origin);
    if (!['http:', 'https:'].includes(url.protocol)) return undefined;
    if (url.pathname.startsWith('/uploads/')) {
      if (
        value.startsWith('/')
        || ['localhost', '127.0.0.1', window.location.hostname].includes(url.hostname)
      ) {
        return new URL(`${url.pathname}${url.search}${url.hash}`, uploadsOrigin).href;
      }
    }
    return url.href;
  } catch {
    return undefined;
  }
}

const CATEGORY_VISUALS: Record<
  MenuCategory,
  {
    bg: string;
    iconColor: string;
    Icon: typeof Utensils;
  }
> = {
Breakfast: {
    bg: 'bg-[#EEF5F4] dark:bg-[#132624]',
    iconColor: 'text-[#0F766E] dark:text-[#2DD4BF]',
    Icon: Sunrise,
  },
Lunch: {
  bg: 'bg-[#F7F1EB] dark:bg-[#271F17]',
  iconColor: 'text-[#9A5B25] dark:text-[#E5A970]',
  Icon: Utensils,
  },
Supper: {
  bg: 'bg-[#F4F0F2] dark:bg-[#241E22]',
  iconColor: 'text-[#7C4F60] dark:text-[#D1A2B4]',
  Icon: Utensils,
},
Snacks: {
  bg: 'bg-[#EFF5F0] dark:bg-[#16241B]',
  iconColor: 'text-[#2D6E48] dark:text-[#7AC698]',
  Icon: Salad,
},
Drinks: {
    bg: 'bg-[#EEF3F6] dark:bg-[#16222B]',
    iconColor: 'text-[#2B627E] dark:text-[#7BB8D8]',
    Icon: Coffee,
  },
};

export function FoodVisual({
  name,
  category,
  imageUrl,
  className = '',
}: FoodVisualProps) {
  const resolvedImageUrl = resolveFoodImageUrl(imageUrl);
  const [failedImageUrl, setFailedImageUrl] = useState<string>();
  const style = CATEGORY_VISUALS[category];
  const IconComponent = style.Icon;

  if (!resolvedImageUrl || failedImageUrl === resolvedImageUrl) {
    return (
      <div
        className={`relative flex flex-col items-center justify-center overflow-hidden ${style.bg} ${className}`}
        aria-label={name}
      >
        <IconComponent className={`h-7 w-7 opacity-85 ${style.iconColor}`} strokeWidth={1.6} />
        <span className="mt-2 px-3 text-center text-[11px] font-medium tracking-wide text-[#525B68] dark:text-[#94A3B8] truncate max-w-full">
          {category}
        </span>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#ECEEF0] dark:bg-[#1A2430] ${className}`}>
      <img
        key={resolvedImageUrl}
        src={resolvedImageUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailedImageUrl(resolvedImageUrl)}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    </div>
  );
}
