"use client";

import { useSyncExternalStore } from "react";

/**
 * Floor chat. Messages ride along with the presence polling (no sockets, no third-party service):
 * what you type is sent with your next pose update, and what others said comes back in the same response.
 * This module is an external store because the 3D canvas and the HUD are separate React trees.
 */
export const SAY_MAX = 80;
export const BUBBLE_MS = 7000;
const MIN_GAP_MS = 1200;

export interface ChatLine {
  id: number;
  name: string;
  text: string;
  at: number;
  mine: boolean;
}
export interface Bubble {
  text: string;
  at: number;
}

let lines: ChatLine[] = [];
let isOpen = false;
let pending: string | null = null;
let myBubble: Bubble | null = null;
let lastSend = 0;
let nextId = 1;
let seeded = false;
const seen = new Map<number, number>();
const bubbles = new Map<number, Bubble>();
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());
const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => subs.delete(cb);
};

export const useChatLines = () => useSyncExternalStore(subscribe, () => lines, () => lines);
export const useChatOpen = () => useSyncExternalStore(subscribe, () => isOpen, () => false);
export const useMyBubble = () => useSyncExternalStore(subscribe, () => myBubble, () => null);
export const bubbleFor = (id: number): Bubble | null => bubbles.get(id) ?? null;

export function openChat() {
  if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
  isOpen = true;
  emit();
}
export function closeChat() {
  isOpen = false;
  emit();
}

/** Queue a message for the next presence update. Returns false when it was empty or sent too fast. */
export function sendSay(raw: string): boolean {
  const text = raw.replace(/\s+/g, " ").trim().slice(0, SAY_MAX);
  const now = Date.now();
  if (!text || now - lastSend < MIN_GAP_MS) return false;
  lastSend = now;
  pending = text;
  myBubble = { text, at: now };
  push({ id: nextId++, name: "You", text, at: now, mine: true });
  return true;
}

function push(line: ChatLine) {
  lines = [...lines.slice(-29), line];
  emit();
}

export const takePending = () => pending;
export const clearPending = (sent: string) => {
  if (pending === sent) pending = null;
};

interface Incoming {
  id: number;
  name: string;
  say?: string | null;
  sayAt?: number;
}

/** Called with every presence response. The first response only records what is already there so old messages don't replay. */
export function ingest(players: Incoming[]) {
  const now = Date.now();
  let changed = false;
  for (const p of players) {
    if (!p.say || !p.sayAt) continue;
    const prev = seen.get(p.id);
    seen.set(p.id, p.sayAt);
    if (!seeded || prev === p.sayAt) continue;
    bubbles.set(p.id, { text: p.say, at: now });
    lines = [...lines.slice(-29), { id: nextId++, name: p.name, text: p.say, at: now, mine: false }];
    changed = true;
  }
  seeded = true;
  if (changed) emit();
}

export function resetChat() {
  lines = [];
  isOpen = false;
  pending = null;
  myBubble = null;
  seeded = false;
  seen.clear();
  bubbles.clear();
  emit();
}
