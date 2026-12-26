"use client";

// dashild:generated 0.1.0-alpha.15

import type { ElementType } from "react";
import {
  CalendarClock,
  Check,
  CheckCheck,
  GitMerge,
  Link2,
  Shield,
  Lock,
  LockOpen,
  Play,
  Plus,
  Send,
  Unlink,
  UserPlus,
  UserX,
  X,
} from "lucide-react";

import { IconProvider } from "@dashild/admin";

/**
 * App icon registry.
 *
 * Add any React icon component here under the name used by
 * `navigation.icon` or `action.icon`.
 */
export const icons: Record<string, ElementType> = {
  check: Check,
  "check-check": CheckCheck,
  play: Play,
  "user-x": UserX,
  x: X,
  "calendar-clock": CalendarClock,
  plus: Plus,
  "user-plus": UserPlus,
  link: Link2,
  unlink: Unlink,
  lock: Lock,
  unlock: LockOpen,
  send: Send,
  merge: GitMerge,
  shield: Shield,
};

export function AppIconProvider({ children }: { children: React.ReactNode }) {
  return <IconProvider icons={icons}>{children}</IconProvider>;
}
