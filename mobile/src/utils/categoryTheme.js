// Centralized Category Theme & Icon Mapping for Kwickly Mobile

import { getServicePhoto } from './serviceImages';

export const ICON_NAME_MAP = {
  wrench: '🔧',
  tool: '🛠️',
  tools: '🛠️',
  hammer: '🔨',
  sun: '☀️',
  solar: '☀️',
  laptop: '💻',
  computer: '💻',
  tech: '💻',
  camera: '📸',
  photo: '📸',
  video: '🎥',
  zap: '⚡',
  sparkles: '✨',
  star: '⭐',
  shield: '🛡️',
  brush: '🖌️',
  paint: '🎨',
  car: '🚗',
  truck: '🚚',
  droplet: '💧',
  water: '💧',
  shower: '🚿',
  fan: '💨',
  plug: '🔌',
  pool: '🏊‍♂️',
  gym: '💪',
  fitness: '🏋️‍♂️',
  home: '🏠',
  lock: '🔒',
  briefcase: '💼',
};

export const CATEGORY_ICON_MAP = {
  'astrology': '🔮',
  'spiritual': '🪔',
  'baby': '👶',
  'childcare': '🍼',
  'nanny': '👶',
  'beauty': '💄',
  'salon': '💇‍♀️',
  'spa': '🧖‍♀️',
  'massage': '💆‍♂️',
  'bike': '🛵',
  'two wheeler': '🏍️',
  'wheeler': '🛵',
  'motorcycle': '🏍️',
  'scooter': '🛵',
  'car repair': '🔧',
  'car': '🚗',
  'vehicle': '🚘',
  'auto': '🚗',
  'carpentry': '🪚',
  'furniture': '🛋️',
  'carpenter': '🪚',
  'cook': '👨‍🍳',
  'food': '🍲',
  'catering': '🍱',
  'chef': '👨‍🍳',
  'digital marketing': '📈',
  'marketing': '📊',
  'business': '💼',
  'electrical': '⚡',
  'electrician': '💡',
  'electric': '⚡',
  'event': '🎉',
  'party': '🎈',
  'dj': '🎧',
  'fitness': '🏋️‍♂️',
  'training': '🧘‍♀️',
  'gym': '💪',
  'yoga': '🧘‍♀️',
  'pool': '🏊‍♂️',
  'swimming': '🏊‍♂️',
  'hr': '👥',
  'staffing': '👔',
  'cleaning': '🧹',
  'deep cleaning': '✨',
  'housekeeping': '🧼',
  'plumbing': '🚿',
  'plumber': '🔧',
  'pipe': '🚰',
  'painting': '🎨',
  'painter': '🖌️',
  'paint': '🎨',
  'home services': '🏠',
  'appliance': '🔌',
  'ac': '❄️',
  'hvac': '💨',
  'pest': '🐜',
  'pest control': '🛡️',
  'pet': '🐾',
  'dog': '🐕',
  'sofa': '🛋️',
  'laundry': '🧺',
  'cctv': '📹',
  'security': '🛡️',
  'packer': '📦',
  'mover': '🚚',
  'packers': '📦',
  'movers': '🚚',
  'ro': '💧',
  'water purifier': '🚰',
  'water': '💧',
  'computer': '💻',
  'laptop': '💻',
  'tech': '💻',
  'tech support': '💻',
  'solar': '☀️',
  'renewable': '☀️',
  'tutor': '📚',
  'education': '🎓',
  'elder': '👵',
  'elder care': '🩺',
  'driver': '🚘',
  'gardening': '🌿',
  'garden': '🌱',
  'interior': '🏡',
  'decor': '🖼️',
  'waterproofing': '☔',
  'waterproof': '☔',
  'photography': '📸',
  'videography': '🎥',
  'creative': '🎨'
};

// Helper to determine if a string is a single emoji/symbol (not an English word like "Wrench")
const isEmojiOrSymbol = (str) => {
  if (!str) return false;
  const trimmed = str.trim();
  if (trimmed.length === 0) return false;
  // If it's 1 or 2 characters and not pure ASCII letters
  if (trimmed.length <= 2) return true;
  // If it contains surrogate pairs or non-ASCII unicode
  return /[^\u0000-\u007F]/.test(trimmed) && !/^[a-zA-Z0-9_\s]+$/.test(trimmed);
};

export const getCategoryIcon = (name, fallbackIcon) => {
  // If fallbackIcon is a known named string like "Wrench", translate it to emoji
  if (fallbackIcon && typeof fallbackIcon === 'string') {
    const trimmed = fallbackIcon.trim();
    const lowerIcon = trimmed.toLowerCase();
    if (ICON_NAME_MAP[lowerIcon]) {
      return ICON_NAME_MAP[lowerIcon];
    }
    // If it's already an emoji/symbol, use it
    if (isEmojiOrSymbol(trimmed) && trimmed !== '⚡' && trimmed !== '✨') {
      return trimmed;
    }
  }

  // Next, match against category name
  if (name && typeof name === 'string') {
    const lower = name.toLowerCase();
    for (const [key, icon] of Object.entries(CATEGORY_ICON_MAP)) {
      if (lower.includes(key)) return icon;
    }
  }

  // If fallbackIcon is an emoji, use it
  if (fallbackIcon && isEmojiOrSymbol(fallbackIcon)) {
    return fallbackIcon;
  }

  return '🛠️';
};

export const getCategoryLocalImage = getServicePhoto;
