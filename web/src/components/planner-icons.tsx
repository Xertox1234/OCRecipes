// The planner's icons: the app's Feather set, drawn inline so nothing loads
// from another host. All are decoration; the control beside them has the words.
import type { ReactNode } from "react";

function Icon(props: { size?: number; children: ReactNode }) {
  const size = props.size ?? 20;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {props.children}
    </svg>
  );
}

export const ChevronLeft = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <polyline points="15 18 9 12 15 6" />
  </Icon>
);

export const ChevronRight = () => (
  <Icon>
    <polyline points="9 18 15 12 9 6" />
  </Icon>
);

/** "For everyone" on a grid cell. */
export const UsersIcon = () => (
  <Icon size={11}>
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </Icon>
);

/** A meal already confirmed as eaten. */
export const CheckCircle = () => (
  <Icon size={18}>
    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
    <polyline points="22 4 12 14.01 9 11.01" />
  </Icon>
);

/** A meal not yet confirmed: the button that confirms it. */
export const Circle = () => (
  <Icon size={18}>
    <circle cx="12" cy="12" r="10" />
  </Icon>
);

export const Plus = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </Icon>
);
