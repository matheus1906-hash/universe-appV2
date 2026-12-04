import {
  Download,
  FileStack,
  FileText,
  Film,
  Image,
  Sparkles,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

const ICON_MAP: Record<string, LucideIcon> = {
  FileText,
  FileStack,
  Image,
  Download,
  Film,
  Wrench,
  Sparkles,
};

export function CategoryIcon({
  name,
  size = 16,
  color,
}: {
  name: string;
  size?: number;
  color?: string;
}) {
  const Icon = ICON_MAP[name] ?? Sparkles;
  return <Icon size={size} strokeWidth={1.75} color={color} />;
}
