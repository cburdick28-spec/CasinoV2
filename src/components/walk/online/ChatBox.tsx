"use client";

import { useEffect, useState } from "react";
import { SAY_MAX, closeChat, sendSay, useChatLines, useChatOpen } from "./chat";

const SHOW_MS = 12000;

/** Recent floor chat (fades out) plus the text box that opens with T. DOM-only; the 3D bubbles live in SpeechBubble. */
export default function ChatBox({ compact }: { compact: boolean }) {
  const lines = useChatLines();
  const open = useChatOpen();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const visible = lines.filter((l) => open || now - l.at < SHOW_MS).slice(-5);

  return (
    <>
      <div className="pointer-events-none absolute z-20 flex flex-col gap-1" style={{ left: 12, top: compact ? 96 : 58, maxWidth: "min(380px, 60%)" }} aria-live="polite">
        {visible.map((l) => (
          <div
            key={l.id}
            style={{
              fontSize: 12,
              lineHeight: 1.25,
              padding: "3px 9px",
              borderRadius: 10,
              color: "#f5ecd8",
              background: "rgba(20,12,26,0.72)",
              opacity: open ? 1 : Math.max(0.15, 1 - Math.max(0, now - l.at - (SHOW_MS - 3000)) / 3000),
              wordBreak: "break-word",
            }}
          >
            <b style={{ color: l.mine ? "#f2c14e" : "#8fd3ff" }}>{l.name}</b> {l.text}
          </div>
        ))}
      </div>
      {open && <ChatInput />}
    </>
  );
}

/** Mounted only while chat is open, so it focuses synchronously the moment T is pressed (no typed letters are lost). */
function ChatInput() {
  const [text, setText] = useState("");
  const submit = () => {
    sendSay(text);
    closeChat();
  };
  return (
    <form
      className="absolute z-30"
      style={{ left: "50%", bottom: 72, transform: "translateX(-50%)", width: "min(440px, 80%)", display: "flex", gap: 8 }}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <input
        autoFocus
        value={text}
        maxLength={SAY_MAX}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") closeChat();
        }}
        placeholder="Say something (Enter to send, Esc to cancel)"
        autoComplete="off"
        style={{ flex: 1, padding: "9px 14px", borderRadius: 18, border: "1px solid #f2c14e", background: "rgba(20,12,26,0.92)", color: "#f5ecd8", fontSize: 14, outline: "none" }}
      />
      <button type="submit" style={{ padding: "0 16px", borderRadius: 18, border: "none", background: "#f2c14e", color: "#1a1230", fontWeight: 800 }}>
        Send
      </button>
    </form>
  );
}
