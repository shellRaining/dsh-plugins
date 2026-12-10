// 本插件自带的线性图标，16 单位画布、currentColor 描边，线宽不随尺寸缩放。
import type { ReactNode } from 'react';

export interface IconProps {
  readonly size?: number | undefined;
  readonly className?: string | undefined;
}

function Glyph({ size = 16, className, children }: IconProps & { readonly children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  );
}

const S = { vectorEffect: 'non-scaling-stroke' } as const;

export function ArchiveIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <rect {...S} x="2" y="2.75" width="12" height="3" rx="1" />
      <path {...S} d="M3 5.75v6.25a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5V5.75" />
      <path {...S} d="M6.5 8.75h3" />
    </Glyph>
  );
}

export function UnarchiveIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <rect {...S} x="2" y="2.75" width="12" height="3" rx="1" />
      <path {...S} d="M3 5.75v6.25a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5V5.75" />
      <path {...S} d="M8 11.5V8M6.4 9.4 8 7.8l1.6 1.6" />
    </Glyph>
  );
}

export function LayersIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path {...S} d="M8 2.5 13.5 5.25 8 8 2.5 5.25 8 2.5Z" />
      <path {...S} d="m2.5 8 5.5 2.75L13.5 8" />
      <path {...S} d="m2.5 10.75 5.5 2.75 5.5-2.75" />
    </Glyph>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path {...S} d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.5 1.6h4.9A1.5 1.5 0 0 1 14 6.1v5.4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z" />
    </Glyph>
  );
}

export function FolderDashedIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path
        {...S}
        strokeDasharray="2 1.6"
        d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.5 1.6h4.9A1.5 1.5 0 0 1 14 6.1v5.4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z"
      />
    </Glyph>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <circle {...S} cx="7.25" cy="7.25" r="4.25" />
      <path {...S} d="m10.5 10.5 3 3" />
    </Glyph>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path {...S} d="m4.5 4.5 7 7M11.5 4.5l-7 7" />
    </Glyph>
  );
}

export function BackIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path {...S} d="M10 3.5 5.5 8l4.5 4.5" />
    </Glyph>
  );
}

export function OpenIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path {...S} d="M6.5 3.5h-2a1.5 1.5 0 0 0-1.5 1.5v6.5a1.5 1.5 0 0 0 1.5 1.5H11a1.5 1.5 0 0 0 1.5-1.5v-2" />
      <path {...S} d="M9 3h4v4M13 3 7.5 8.5" />
    </Glyph>
  );
}

export function PinIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path {...S} d="m9.6 2.5 3.9 3.9-1.6.6-2.3 2.3-.3 2.6-1.3 1.3-5.2-5.2 1.3-1.3 2.6-.3 2.3-2.3.6-1.6Z" />
      <path {...S} d="m5.4 10.6-2.9 2.9" />
    </Glyph>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path {...S} d="M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8Z" />
      <circle {...S} cx="8" cy="8" r="2" />
    </Glyph>
  );
}
