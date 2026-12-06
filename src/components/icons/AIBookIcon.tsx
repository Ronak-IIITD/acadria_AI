import React from 'react';

type Props = {
  className?: string;
  title?: string;
  style?: React.CSSProperties;
};

const AIBookIcon: React.FC<Props> = ({ className, title = 'Acadira AI', style }) => (
  <img
    src="/brand/acadira-glass-icon.svg"
    width="256"
    height="256"
    className={className}
    style={style}
    alt={title}
  />
);

export default AIBookIcon;
