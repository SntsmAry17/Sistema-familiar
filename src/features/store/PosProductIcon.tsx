interface PosProductIconProps {
  icon?: string | null;
  color?: string | null;
  shape?: string | null;
  size?: number;
}

const PATHS: Record<string, string> = {
  box: 'M5 8h14l-1.2 12H6.2L5 8Zm4 0V6a3 3 0 0 1 6 0v2',
  bottle: 'M10 3h4v3l1.5 3v12h-7V9L10 6V3Z',
  food: 'M5 11a7 7 0 0 1 14 0H5Zm1 3h12M8 17h8',
  service: 'M13 3 5 13h5l-1 8 8-10h-5l1-8Z',
  tag: 'M4 5h7l9 9-7 7-9-9V5Zm4 4h.01',
  scale: 'M12 4v16M7 8h10M6 20h12M7 8l-3 6h6L7 8Zm10 0-3 6h6l-3-6Z',
};

export function PosProductIcon({ icon = 'box', color = 'teal', shape = 'rounded', size = 44 }: PosProductIconProps) {
  const path = PATHS[icon ?? 'box'] ?? PATHS.box;
  return (
    <span
      className={`pos-icon pos-color-${color ?? 'teal'} pos-shape-${shape ?? 'rounded'}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg width={Math.max(18, size * 0.56)} height={Math.max(18, size * 0.56)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </span>
  );
}
