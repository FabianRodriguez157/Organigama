import type { CSSProperties } from 'react';
import { initials, readableText } from '../utils';

export default function Avatar({ name, color, size = 40 }: { name: string; color: string; size?: number }) {
  const style = {
    width: size,
    height: size,
    fontSize: size * 0.38,
    background: `linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 70%, #000))`,
    color: readableText(color),
  } as CSSProperties;
  return (
    <span className="avatar" style={style} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
