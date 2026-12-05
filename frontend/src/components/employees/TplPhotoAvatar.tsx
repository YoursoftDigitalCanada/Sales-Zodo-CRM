import React from 'react';
import { Avatar } from '@/components/planora/tpl/ui';
import { hueFrom } from '@/components/planora/utils';

// Template `.avatar` circle that shows the employee's uploaded photo when
// there is one, and the template initials avatar otherwise.
export const TplPhotoAvatar: React.FC<{ name: string; src?: string; size?: number }> = ({ name, src, size = 36 }) =>
  src ? (
    <span className="avatar" style={{ width: size, height: size, overflow: 'hidden' }} title={name}>
      <img src={src} alt={name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
    </span>
  ) : (
    <Avatar name={name} hue={hueFrom(name)} size={size} />
  );
