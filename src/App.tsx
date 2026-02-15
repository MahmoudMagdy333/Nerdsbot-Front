import { useEffect, useRef, useState } from "react";

type Message = { id: number; role: "user" | "assistant"; text: string };
type Chat = { id: number; title: string; messages: Message[]; created: number };

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

export default function App() {
  // messages = current open conversation
  const [messages, setMessages] = useState<Message[]>([
    { id: 1, role: "assistant", text: "YOHOHOO. I'm Trick! Ask me anything!" },
  ]);
  const [value, setValue] = useState("");

  // saved conversations (sidebar)
  const [chats, setChats] = useState<Chat[]>(() => {
    try {
      const raw = localStorage.getItem("nerd_chats");
      return raw ? (JSON.parse(raw) as Chat[]) : [];
    } catch {
      return [];
    }
  });
  const [activeChatId, setActiveChatId] = useState<number | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  // theme: 'light' or 'dark' (persisted to localStorage)
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const stored = localStorage.getItem("theme");
      if (stored === "light" || stored === "dark") return stored;
    } catch {}
    return window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark";
  });

  useEffect(() => {
    // apply class to :root so CSS variables update
    document.documentElement.classList.toggle("light", theme === "light");
    try {
      localStorage.setItem("theme", theme);
    } catch {}
  }, [theme]);

  // persist chats when they change
  useEffect(() => {
    try {
      localStorage.setItem("nerd_chats", JSON.stringify(chats));
    } catch {}
  }, [chats]);

  // keep the active chat stored in the sidebar up-to-date whenever messages change
  useEffect(() => {
    if (activeChatId !== null) {
      setChats((c) =>
        c.map((ch) => (ch.id === activeChatId ? { ...ch, messages } : ch)),
      );
    }
  }, [messages, activeChatId]);

  const listRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const chatScrollbarTimer = useRef<number | null>(null);
  const textScrollbarTimer = useRef<number | null>(null);

  // behavior: hidden by default (idle); show while user scrolls/inputs, then re-hide after 3s
  const SCROLL_HIDE_AFTER_MS = 3000; // hide after 3s of no scroll activity
  const TEXT_HIDE_AFTER_MS = 3000; // hide textarea scrollbar after 3s of inactivity

  useEffect(() => {
    listRef.current?.scrollTo({
      top: listRef.current?.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  // always keep the idle (hidden) class active except during scroll/typing
  useEffect(() => {
    const chatEl = listRef.current;
    const taEl = textRef.current;

    const clearChatTimer = () => {
      if (chatScrollbarTimer.current) {
        window.clearTimeout(chatScrollbarTimer.current);
        chatScrollbarTimer.current = null;
      }
    };
    const clearTextTimer = () => {
      if (textScrollbarTimer.current) {
        window.clearTimeout(textScrollbarTimer.current);
        textScrollbarTimer.current = null;
      }
    };

    const showChatScrollbar = () => {
      if (!chatEl) return;
      chatEl.classList.add("show-scrollbar");
      chatEl.classList.remove("hide-scrollbar");
      clearChatTimer();
      chatScrollbarTimer.current = window.setTimeout(() => {
        chatEl.classList.remove("show-scrollbar");
        chatEl.classList.add("hide-scrollbar");
      }, SCROLL_HIDE_AFTER_MS);
    };

    const showTextScrollbar = () => {
      if (!taEl) return;
      taEl.classList.add("show-scrollbar");
      taEl.classList.remove("hide-scrollbar");
      clearTextTimer();
      textScrollbarTimer.current = window.setTimeout(() => {
        taEl.classList.remove("show-scrollbar");
        taEl.classList.add("hide-scrollbar");
      }, TEXT_HIDE_AFTER_MS);
    };

    const handleChatLeave = () => {
      clearChatTimer();
      chatScrollbarTimer.current = window.setTimeout(() => chatEl?.classList.add("hide-scrollbar"), SCROLL_HIDE_AFTER_MS);
    };

    const handleTextBlur = () => {
      clearTextTimer();
      taEl?.classList.add("hide-scrollbar");
    };

    // ensure idle state by default
    if (chatEl && !chatEl.classList.contains("hide-scrollbar")) chatEl.classList.add("hide-scrollbar");
    if (taEl && !taEl.classList.contains("hide-scrollbar")) taEl.classList.add("hide-scrollbar");

    if (chatEl) {
      chatEl.addEventListener("scroll", showChatScrollbar, { passive: true });
      chatEl.addEventListener("wheel", showChatScrollbar, { passive: true });
      chatEl.addEventListener("touchstart", showChatScrollbar, { passive: true });
      chatEl.addEventListener("touchmove", showChatScrollbar, { passive: true });
      chatEl.addEventListener("mouseleave", handleChatLeave);
    }

    if (taEl) {
      // only show textarea scrollbar when the user scrolls the textarea (not on focus/input)
      taEl.addEventListener("scroll", showTextScrollbar, { passive: true });
      taEl.addEventListener("wheel", showTextScrollbar, { passive: true });
      taEl.addEventListener("touchstart", showTextScrollbar, { passive: true });
      taEl.addEventListener("touchmove", showTextScrollbar, { passive: true });
      taEl.addEventListener("blur", handleTextBlur);
    }

    return () => {
      if (chatEl) {
        chatEl.removeEventListener("scroll", showChatScrollbar);
        chatEl.removeEventListener("wheel", showChatScrollbar);
        chatEl.removeEventListener("touchstart", showChatScrollbar);
        chatEl.removeEventListener("touchmove", showChatScrollbar);
        chatEl.removeEventListener("mouseleave", handleChatLeave);
        clearChatTimer();
      }
      if (taEl) {
        taEl.removeEventListener("scroll", showTextScrollbar);
        taEl.removeEventListener("wheel", showTextScrollbar);
        taEl.removeEventListener("touchstart", showTextScrollbar);
        taEl.removeEventListener("touchmove", showTextScrollbar);
        taEl.removeEventListener("blur", handleTextBlur);
        clearTextTimer();
      }
    };
  }, []);

  const [isTyping, setTyping] = useState(false);

  // local state to keep the typing bubble mounted briefly for smooth fade-out
  const [showTypingBubble, setShowTypingBubble] = useState(false);
  useEffect(() => {
    if (isTyping) {
      setShowTypingBubble(true);
    } else {
      // allow fade-out to complete before unmount (matches CSS transition 280ms)
      const t = setTimeout(() => setShowTypingBubble(false), 300);
      return () => clearTimeout(t);
    }
  }, [isTyping]);

  // streaming/typed-response state
  const [streamingMessageId, setStreamingMessageId] = useState<number | null>(
    null,
  );
  const typingCancelledRef = useRef(false);

  useEffect(() => {
    return () => {
      typingCancelledRef.current = true;
    };
  }, []);

  async function typeOutText(
    fullText: string,
    messageId: number,
    charDelay = 18,
  ) {
    // type text one character at a time into the message with id=messageId
    typingCancelledRef.current = false;
    setStreamingMessageId(messageId);

    for (let i = 0; i < fullText.length; i++) {
      if (typingCancelledRef.current) break;
      const nextChar = fullText[i];
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, text: m.text + nextChar } : m,
        ),
      );
      // slight pause on punctuation for natural feel
      if (/[.!?]/.test(nextChar)) {
        await new Promise((r) => setTimeout(r, charDelay * 6));
      } else {
        await new Promise((r) => setTimeout(r, charDelay));
      }
    }

    // if cancelled, fill-in remaining text immediately
    if (typingCancelledRef.current) {
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, text: fullText } : m)),
      );
    }

    setStreamingMessageId(null);
  }

  function send() {
    const text = value.trim();
    if (!text) return;
    const userMsg: Message = { id: Date.now(), role: "user", text };

    // update messages locally and persist a chat immediately
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setValue("");

    // capture or create a chat id to use throughout this send() flow
    let currentChatId = activeChatId;

    // If this conversation is not yet saved (no activeChatId), create it now
    if (activeChatId === null) {
      const title = text
        ? text.slice(0, 40)
        : `Chat ${new Date().toLocaleString()}`;
      const chat: Chat = {
        id: Date.now(),
        title,
        messages: newMessages,
        created: Date.now(),
      };
      setChats((c) => [chat, ...c]);
      setActiveChatId(chat.id);
      currentChatId = chat.id;
    } else {
      // update the existing active chat with the new messages so it's persisted immediately
      setChats((c) =>
        c.map((ch) =>
          ch.id === activeChatId ? { ...ch, messages: newMessages } : ch,
        ),
      );
    }

    // show typing indicator
    setTyping(true);

    // Call backend API for real assistant reply (RAG enabled)
    (async () => {
      try {
        const resp = await fetch(`${API_URL}/api/assistant`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text, useRag: true }),
        });

        if (!resp.ok) {
          const err = await resp.json().catch(() => ({}));
          throw new Error(err.error || `API error: ${resp.status}`);
        }

        const data = await resp.json();
        const assistantText =
          data?.reply || "Sorry, I did not receive a reply.";

        // cancel any previous streaming and insert a placeholder assistant message
        typingCancelledRef.current = true;
        const placeholderId = Date.now() + Math.floor(Math.random() * 1000);
        const placeholder: Message = {
          id: placeholderId,
          role: "assistant",
          text: "",
        };
        const withPlaceholder = [...newMessages, placeholder];
        setMessages(withPlaceholder);

        // persist placeholder into the chat we already created (use captured currentChatId)
        if (!currentChatId) {
          // very unlikely, but fallback: create a chat entry
          const title = text
            ? text.slice(0, 40)
            : `Chat ${new Date().toLocaleString()}`;
          const chat: Chat = {
            id: Date.now() + 1,
            title,
            messages: withPlaceholder,
            created: Date.now(),
          };
          setChats((c) => [chat, ...c]);
          currentChatId = chat.id;
          setActiveChatId(chat.id);
        } else {
          setChats((c) =>
            c.map((ch) =>
              ch.id === currentChatId
                ? { ...ch, messages: withPlaceholder }
                : ch,
            ),
          );
        }

        setTyping(true);

        // stream the assistant text into the placeholder message
        await typeOutText(assistantText, placeholderId, 18);
        setTyping(false);
      } catch (err: any) {
        console.error("Assistant API error", err);
        const reply: Message = {
          id: Date.now() + 1,
          role: "assistant",
          text: `Error contacting assistant: ${err?.message ?? String(err)}.`,
        };
        setMessages((s) => [...s, reply]);
      } finally {
        setTyping(false);
      }
    })();
  }

  function saveCurrentChat() {
    if (!messages || messages.length === 0) return;
    // create a title from the first user message or timestamp
    const firstUser = messages.find((m) => m.role === "user")?.text ?? "";
    const title = firstUser
      ? firstUser.slice(0, 40)
      : `Chat ${new Date().toLocaleString()}`;
    const chat: Chat = { id: Date.now(), title, messages, created: Date.now() };
    setChats((c) => [chat, ...c]);
  }

  function createNewChat() {
    // save existing if it has any user messages
    const hasUser = messages.some((m) => m.role === "user");
    if (hasUser) saveCurrentChat();
    // reset messages to default assistant greeting
    setMessages([
      {
        id: Date.now(),
        role: "assistant",
        text: "YOHOHOHO~ I\'m Trick AI! Ask me anything!",
      },
    ]);
    setActiveChatId(null);
  }

  function openChat(id: number) {
    const chat = chats.find((c) => c.id === id);
    if (!chat) return;
    setMessages(chat.messages);
    setActiveChatId(id);
  }

  function deleteChat(id: number) {
    setChats((c) => c.filter((ch) => ch.id !== id));
    if (activeChatId === id) {
      setActiveChatId(null);
      setMessages([
        {
          id: Date.now(),
          role: "assistant",
          text: "Hi — I'm NerdAssistant. Ask me anything!",
        },
      ]);
    }
  }

  function clearAllChats() {
    if (!chats.length) return false;
    const ok = window.confirm(
      "Clear all saved conversations? This cannot be undone.",
    );
    if (!ok) return false;
    setChats([]);
    try {
      localStorage.removeItem("nerd_chats");
    } catch {}
    setActiveChatId(null);
    return true;
  }

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  return (
    <div className="max-w-6xl mx-auto">
      <header className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          {/* hamburger - visible on md and below (hidden on lg+) */}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="lg:hidden p-2 rounded-md hover:bg-white/5 transition focus-ring"
            aria-label="Open menu"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-current"><path d="M3 12h18M3 6h18M3 18h18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button>

          <div className="w-10 h-10 rounded-lg overflow-hidden shadow-lg lg:w-12 lg:h-12">
            <img
              src="/useravatar.jpg"
              alt="You"
              className="w-full h-full object-cover"
            />
          </div>
          <div>
            <h1 className="text-2xl font-semibold">NerdAlert Chatbot</h1>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden lg:flex gap-3">
            <button
              onClick={createNewChat}
              className="px-4 py-2 rounded-md border-0 btn-gradient-primary shadow-lg hover:scale-105 transition-transform btn"
            >
              New chat
            </button>
            <button
              onClick={clearAllChats}
              className="px-4 py-2 rounded-md border-0 btn-gradient-primary shadow-lg hover:scale-105 transition-transform btn"
            >
              Clear all chats
            </button>
          </div>

          {/* Join / Theme toggle (top-right) */}
          <a
            href="https://discord.gg/VFnyGbMx"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden lg:inline-flex h-10 items-center px-4 rounded-md border-0 btn-gradient-primary shadow-lg hover:scale-105 transition-transform btn whitespace-nowrap min-w-[96px]"
            title="Join us on Discord"
            aria-label="Join us on Discord"
          >
            JOIN US!
          </a>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
            title="Toggle color theme"
            aria-label="Toggle color theme"
            className="w-10 h-10 rounded-md bg-panel border-0 flex items-center justify-center text-sm hover:bg-panel-strong hover:scale-105 transition-transform focus-ring btn"
          >
            {theme === "light" ? (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M12 3v2"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 19v2"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M4.22 4.22l1.42 1.42"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M18.36 18.36l1.42 1.42"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M1 12h2"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M21 12h2"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M4.22 19.78l1.42-1.42"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M18.36 5.64l1.42-1.42"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx="12"
                  cy="12"
                  r="3"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
              </svg>
            ) : (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>
        </div>
      </header>

      {/* mobile drawer remains in DOM so open/close can animate */}
      <div className={`fixed inset-0 z-40 lg:hidden ${mobileOpen ? '' : 'pointer-events-none'}`} aria-hidden={!mobileOpen}>
        <div
          className={`absolute inset-0 bg-black/40 transition-opacity duration-300 ${mobileOpen ? 'opacity-100' : 'opacity-0'}`}
          onClick={() => setMobileOpen(false)}
        />

        <nav
          className={`absolute left-0 top-0 h-full w-80 drawer-panel p-4 shadow-xl transform transition-transform duration-300 ease-out ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-4">
            <div className="text-lg font-medium">Conversations</div>
            <button className="p-2 rounded-md hover:bg-white/5" onClick={() => setMobileOpen(false)} aria-label="Close menu">✕</button>
          </div>

          <div className="chat-list">
            {chats.length === 0 ? (
              <div className="rounded-md bg-panel p-3 text-sm text-muted">No conversations yet — your chats will appear here.</div>
            ) : (
              chats.map((c) => (
                <div key={c.id} onClick={() => { openChat(c.id); setMobileOpen(false); }} className={`chat-item ${c.id === activeChatId ? 'active' : ''}`}>
                  <div className="font-medium text-sm truncate">{c.title}</div>
                  <div className="meta">{new Date(c.created).toLocaleString()}</div>

                  <button
                    className="delete-btn absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center text-xs text-muted bg-panel hover:bg-panel-strong"
                    aria-label={`Delete chat ${c.title}`}
                    onClick={(e) => { e.stopPropagation(); deleteChat(c.id); }}
                  >
                    ✕
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="mt-4 space-y-2">
              <button onClick={() => { createNewChat(); setMobileOpen(false); }} className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border-0 bg-panel hover:bg-panel-strong transition btn">+ New chat</button>
              <button onClick={() => { const cleared = clearAllChats(); if (cleared) setMobileOpen(false); }} className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border-0 bg-panel hover:bg-panel-strong transition btn">Clear all chats</button>
              <a
                href="https://discord.gg/VFnyGbMx"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border-0 btn-gradient-primary shadow-lg hover:scale-105 transition-transform btn"
                title="Join us on Discord"
                aria-label="Join us on Discord"
              >
                JOIN US!
              </a>          </div>
        </nav>
      </div>

      <main className="chat-panel overflow-hidden grid grid-cols-1 sm:grid-cols-4 gap-6 p-1">
        {/* sidebar */}
        <aside className="col-span-1 hidden lg:flex flex-col gap-3 p-4">
          <div className="chat-list">
            {chats.length === 0 ? (
              <div className="rounded-md bg-white/2 p-3 text-sm text-muted">
                No conversations yet — your chats will appear here.
              </div>
            ) : (
              chats.map((c) => (
                <div
                  key={c.id}
                  onClick={() => openChat(c.id)}
                  className={`chat-item ${c.id === activeChatId ? "active" : ""}`}
                >
                  <div className="font-medium text-sm truncate">{c.title}</div>
                  <div className="meta">
                    {new Date(c.created).toLocaleString()}
                  </div>

                  <button
                    className="delete-btn absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center text-xs text-muted bg-panel hover:bg-panel-strong"
                    aria-label={`Delete chat ${c.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteChat(c.id);
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="mt-4">
            <button
              onClick={createNewChat}
              className="w-full text-left p-3 rounded-md border-0 bg-panel hover:bg-panel-strong transition btn"
            >
              + New chat
            </button>
          </div>
        </aside>

        {/* chat area */}
        <section className="col-span-1 sm:col-span-3 p-6 flex flex-col h-[70vh]">
          <div ref={listRef} className="flex-1 overflow-auto space-y-4 pr-2 hide-scrollbar">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex gap-4 items-start ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {m.role === "assistant" && (
                  <div className="w-9 h-9 rounded-full overflow-hidden shadow-sm">
                    <img
                      src="/aiavatar.png"
                      alt="assistant"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div
                  className={`max-w-[80%] p-4 rounded-2xl text-sm leading-6 ${m.role === "user" ? "msg-user self-end rounded-br-none" : "msg-assistant text-[rgb(var(--primary-color))] rounded-bl-none"}`}
                >
                  {m.text}
                  {m.role === "assistant" &&
                    m.id === streamingMessageId &&
                    isTyping && <span className="typing-caret" aria-hidden />}
                </div>

                {m.role === "user" && (
                  <div className="w-9 h-9 rounded-full overflow-hidden shadow">
                    <img
                      src="/useravatar.jpg"
                      alt="you"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>
            ))}

            {/* assistant typing indicator */}
            {showTypingBubble && (
              <div className="flex gap-4 items-start typing-container">
                <div className="w-9 h-9 rounded-full overflow-hidden shadow-sm">
                  <img
                    src="/aiavatar.png"
                    alt="assistant"
                    className="w-full h-full object-cover"
                  />
                </div>

                <div
                  className={`max-w-[40%] p-3 rounded-2xl msg-assistant typing-bubble ${isTyping ? "show" : "hide"}`}
                  aria-live="polite"
                >
                  <span className="typing-dots" aria-hidden>
                    <span className="dot" />
                    <span className="dot" />
                    <span className="dot" />
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 pt-4 border-t border-panel">
            <div className="flex gap-3 items-end">
              <textarea
                ref={textRef}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={onKey}
                placeholder="Type a message... (Enter to send, Shift+Enter for newline)"
                rows={1}
                className="flex-1 resize-none rounded-xl p-3 text-sm input-glass focus:outline-none focus-ring hide-scrollbar"
              />
              <button
                onClick={send}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border-0 btn-gradient-primary shadow-md hover:scale-105 transition-transform btn"
              >
                Send
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M22 2L11 13"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M22 2L15 22L11 13L2 9L22 2Z"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="mt-6 text-center text-xs text-muted">
        Made with love for the nerds ❤️
      </footer>
    </div>
  );
}
