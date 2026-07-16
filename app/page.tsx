/**
 * Home page — main RAG chat interface.
 *
 * Protected page that requires authentication. Provides:
 * - Slim glassmorphic sidebar with user info, branding, admin tools, stats
 * - Main chat area with streaming LLM responses and animated messages
 * - ChatGPT-style input bar with inline file attach + URL ingest
 *
 * Redirects unauthenticated users to /login.
 */

"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  generateImage,
  getHealth,
  ingestFile,
  ingestUrl,
  Source,
  streamChat,
} from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

/** Shape of a single chat message */
type Message = {
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  imageUrl?: string;
};

/** Shape of a staged file before sending */
type StagedFile = {
  file: File;
  name: string;
  size: string;
};

export default function Home() {
  const router = useRouter();
  const { token, username, isReady, logout } = useAuth();

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [chunkCount, setChunkCount] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);
  const [stagedFile, setStagedFile] = useState<StagedFile | null>(null);
  const [showUrlPopover, setShowUrlPopover] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [chatMode, setChatMode] = useState<"chat" | "image">("chat");
  const [showTools, setShowTools] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const urlPopoverRef = useRef<HTMLDivElement>(null);

  // Redirect to login if not authenticated, and decode admin status
  useEffect(() => {
    if (isReady && !token) {
      router.replace("/login");
    } else if (token) {
      try {
        const payload = JSON.parse(atob(token.split(".")[1]));
        setIsAdmin(payload.sub === "admin@gmail.com");
      } catch (e) {
        setIsAdmin(false);
      }
    }
  }, [isReady, token, router]);

  /** Show a toast notification */
  const showToast = useCallback((message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  /** Fetch the user's health info */
  const refreshHealth = useCallback(async () => {
    try {
      const h = await getHealth();
      setChunkCount(h.indexed_chunks);
    } catch {
      showToast("Backend offline — start with: uv run python main.py", "error");
    }
  }, [showToast]);

  // Fetch health on mount (only when authenticated)
  useEffect(() => {
    if (token) refreshHealth();
  }, [token, refreshHealth]);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // Auto-resize textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (ta) {
      ta.style.height = "auto";
      ta.style.height = Math.min(ta.scrollHeight, 200) + "px";
    }
  }, [input]);

  // Close URL popover on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (urlPopoverRef.current && !urlPopoverRef.current.contains(e.target as Node)) {
        setShowUrlPopover(false);
      }
    }
    if (showUrlPopover) {
      document.addEventListener("mousedown", handleClick);
      return () => document.removeEventListener("mousedown", handleClick);
    }
  }, [showUrlPopover]);

  /** Format file size to human-readable string */
  function formatSize(bytes: number): string {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1048576).toFixed(1) + " MB";
  }

  /** Stage a file for upload (shown as chip in the input bar) */
  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setStagedFile({
      file,
      name: file.name,
      size: formatSize(file.size),
    });
    e.target.value = "";
  }

  /** Actually upload the staged file */
  async function uploadStagedFile() {
    if (!stagedFile) return;
    setUploading(true);
    try {
      const result = await ingestFile(stagedFile.file);
      showToast(`Indexed ${result.chunks} chunks from ${result.filename}`);
      await refreshHealth();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Upload failed", "error");
    } finally {
      setUploading(false);
      setStagedFile(null);
    }
  }

  /** Handle URL ingestion */
  async function handleUrlIngest(e: FormEvent) {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setUploading(true);
    try {
      const result = await ingestUrl(urlInput.trim());
      showToast(`Indexed ${result.chunks} chunks from URL`);
      setUrlInput("");
      setShowUrlPopover(false);
      await refreshHealth();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "URL ingest failed", "error");
    } finally {
      setUploading(false);
    }
  }

  /** Handle chat submission — streams the RAG response or generates an image */
  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const question = input.trim();

    // If there's a staged file, upload it first
    if (stagedFile) {
      await uploadStagedFile();
      if (!question) return;
    }

    if (!question || loading) return;

    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: question }]);
    setLoading(true);

    // ── Image generation mode ──
    if (chatMode === "image") {
      try {
        const result = await generateImage(question);
        const imageUrl = result.image
          ? `data:image/png;base64,${result.image}`
          : "";
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: imageUrl ? `Generated: "${result.prompt}"` : "Image generation returned no data.",
            imageUrl: imageUrl || undefined,
          },
        ]);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Image generation failed", "error");
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: "Image generation failed. Please try again." },
        ]);
      } finally {
        setLoading(false);
      }
      return;
    }

    // ── RAG chat mode (default) ──
    let answer = "";
    let sources: Source[] = [];

    try {
      for await (const event of streamChat(question)) {
        if (event.type === "sources") {
          sources = event.content;
        } else if (event.type === "token") {
          answer += event.content;
          setMessages((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            if (last?.role === "assistant") {
              next[next.length - 1] = { ...last, content: answer, sources };
            } else {
              next.push({ role: "assistant", content: answer, sources });
            }
            return next;
          });
        } else if (event.type === "error") {
          showToast(event.content, "error");
        }
      }
      if (!answer) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: "No response generated.", sources },
        ]);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Chat failed", "error");
    } finally {
      setLoading(false);
    }
  }

  // Don't render until auth state is loaded
  if (!isReady || !token) return null;

  return (
    <div style={styles.shell}>
      {/* ── Sidebar ── */}
      <aside
        style={{
          ...styles.sidebar,
          width: sidebarOpen ? 280 : 0,
          padding: sidebarOpen ? "1.25rem" : 0,
          opacity: sidebarOpen ? 1 : 0,
          overflow: "hidden",
        }}
      >
        {/* Brand */}
        <div style={styles.brandSection}>
          <div style={styles.logoWrap}>
            <div style={styles.logoIcon}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 2L2 7l10 5 10-5-10-5z" />
                <path d="M2 17l10 5 10-5" />
                <path d="M2 12l10 5 10-5" />
              </svg>
            </div>
            <div>
              <h1 style={styles.logoText}>Infuse</h1>
              <p style={styles.logoSub}>RAG Assistant</p>
            </div>
          </div>
        </div>

        <div style={styles.divider} />

        {/* New Chat button */}
        <button
          onClick={() => setMessages([])}
          style={styles.newChatBtn}
          onMouseEnter={(e) => {
            (e.target as HTMLButtonElement).style.background = "var(--surface-hover)";
          }}
          onMouseLeave={(e) => {
            (e.target as HTMLButtonElement).style.background = "transparent";
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          New chat
        </button>

        {/* Admin Visualizer */}
        {isAdmin && (
          <button
            onClick={() => router.push("/visualize")}
            style={styles.visualizerBtn}
            onMouseEnter={(e) => {
              (e.target as HTMLButtonElement).style.background = "rgba(124, 143, 255, 0.15)";
            }}
            onMouseLeave={(e) => {
              (e.target as HTMLButtonElement).style.background = "rgba(124, 143, 255, 0.06)";
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" />
              <rect x="14" y="3" width="7" height="7" />
              <rect x="14" y="14" width="7" height="7" />
              <rect x="3" y="14" width="7" height="7" />
            </svg>
            DB Visualizer
          </button>
        )}

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {/* Stats */}
        <div style={styles.statsSection}>
          <div style={styles.statBadge}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
            <span>{chunkCount} chunks indexed</span>
          </div>
        </div>

        <div style={styles.divider} />

        {/* User */}
        <div style={styles.userSection}>
          <div style={styles.userInfo}>
            <div style={styles.avatar}>{(username || "U")[0].toUpperCase()}</div>
            <div style={{ minWidth: 0 }}>
              <p style={styles.userName}>{username}</p>
              <p style={styles.userRole}>{isAdmin ? "Admin" : "Member"}</p>
            </div>
          </div>
          <button
            onClick={logout}
            style={styles.logoutBtn}
            title="Sign out"
            onMouseEnter={(e) => {
              (e.target as HTMLButtonElement).style.background = "var(--surface-hover)";
              (e.target as HTMLButtonElement).style.color = "var(--error)";
            }}
            onMouseLeave={(e) => {
              (e.target as HTMLButtonElement).style.background = "transparent";
              (e.target as HTMLButtonElement).style.color = "var(--text-muted)";
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </button>
        </div>
      </aside>

      {/* ── Main Chat Area ── */}
      <main style={styles.main}>
        {/* Top bar */}
        <div style={styles.topBar}>
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            style={styles.toggleSidebarBtn}
            onMouseEnter={(e) => {
              (e.target as HTMLButtonElement).style.background = "var(--surface-hover)";
            }}
            onMouseLeave={(e) => {
              (e.target as HTMLButtonElement).style.background = "transparent";
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <span style={styles.topBarTitle}>Infuse</span>
        </div>

        {/* Messages */}
        <div style={styles.messages}>
          {messages.length === 0 && (
            <div style={styles.emptyState}>
              <div style={styles.emptyIcon}>
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                  <polyline points="10 9 9 9 8 9" />
                </svg>
              </div>
              <h2 style={styles.emptyTitle}>What can I help you with?</h2>
              <p style={styles.emptySubtitle}>
                Click the{" "}
                <span style={{ color: "var(--accent-light)" }}>+ button</span>{" "}
                to upload documents or paste a URL, then ask a question.
              </p>
              <div style={styles.suggestionChips}>
                {["Summarize my document", "Find key insights", "Compare sections"].map(
                  (chip) => (
                    <button
                      key={chip}
                      style={styles.suggestionChip}
                      onClick={() => setInput(chip)}
                      onMouseEnter={(e) => {
                        (e.target as HTMLButtonElement).style.borderColor = "var(--border-hover)";
                        (e.target as HTMLButtonElement).style.background = "var(--surface-hover)";
                      }}
                      onMouseLeave={(e) => {
                        (e.target as HTMLButtonElement).style.borderColor = "var(--border)";
                        (e.target as HTMLButtonElement).style.background = "var(--surface)";
                      }}
                    >
                      {chip}
                    </button>
                  )
                )}
              </div>
            </div>
          )}

          {messages.map((msg, i) => (
            <div
              key={i}
              style={{
                ...styles.messageRow,
                animation: "fadeInUp 0.35s ease-out both",
                animationDelay: `${Math.min(i * 0.05, 0.3)}s`,
              }}
            >
              <div
                style={
                  msg.role === "user"
                    ? styles.messageRowUser
                    : styles.messageRowAssistant
                }
              >
                {/* Avatar */}
                <div
                  style={
                    msg.role === "user" ? styles.msgAvatarUser : styles.msgAvatarBot
                  }
                >
                  {msg.role === "user" ? (
                    (username || "U")[0].toUpperCase()
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 2L2 7l10 5 10-5-10-5z" />
                      <path d="M2 17l10 5 10-5" />
                      <path d="M2 12l10 5 10-5" />
                    </svg>
                  )}
                </div>

                {/* Content */}
                <div style={styles.msgContent}>
                  <span style={styles.msgRole}>
                    {msg.role === "user" ? username || "You" : "Infuse"}
                  </span>
                  <p style={styles.msgText}>{msg.content}</p>
                  {msg.imageUrl && (
                    <div style={styles.imageWrap}>
                      <img
                        src={msg.imageUrl}
                        alt={msg.content}
                        style={styles.generatedImage}
                      />
                    </div>
                  )}
                  {msg.sources && msg.sources.length > 0 && (
                    <details style={styles.sourcesWrap}>
                      <summary style={styles.sourcesSummary}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                          <polyline points="14 2 14 8 20 8" />
                        </svg>
                        {msg.sources.length} source{msg.sources.length !== 1 ? "s" : ""} referenced
                      </summary>
                      <div style={styles.sourcesList}>
                        {msg.sources.map((s, j) => (
                          <div key={j} style={styles.sourceItem}>
                            <span style={styles.sourceLabel}>{s.source}</span>
                            <p style={styles.sourcePreview}>{s.preview}…</p>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              </div>
            </div>
          ))}

          {/* Typing indicator */}
          {loading && messages[messages.length - 1]?.role !== "assistant" && (
            <div
              style={{
                ...styles.messageRow,
                animation: "fadeInUp 0.3s ease-out",
              }}
            >
              <div style={styles.messageRowAssistant}>
                <div style={styles.msgAvatarBot}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2L2 7l10 5 10-5-10-5z" />
                    <path d="M2 17l10 5 10-5" />
                    <path d="M2 12l10 5 10-5" />
                  </svg>
                </div>
                <div style={styles.msgContent}>
                  <span style={styles.msgRole}>Infuse</span>
                  <div style={styles.typingDots}>
                    <span style={{ ...styles.dot, animationDelay: "0ms" }} />
                    <span style={{ ...styles.dot, animationDelay: "160ms" }} />
                    <span style={{ ...styles.dot, animationDelay: "320ms" }} />
                  </div>
                </div>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* ── Input Bar ── */}
        <div style={styles.inputBarWrap}>
          <div style={styles.inputBarContainer}>
            {/* Staged file chip */}
            {stagedFile && (
              <div style={styles.stagedFileChip}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
                <span style={styles.stagedFileName}>{stagedFile.name}</span>
                <span style={styles.stagedFileSize}>{stagedFile.size}</span>
                {uploading ? (
                  <div style={styles.uploadSpinner} />
                ) : (
                  <button
                    onClick={() => setStagedFile(null)}
                    style={styles.removeFileBtn}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                )}
              </div>
            )}

            {/* URL popover */}
            {showUrlPopover && (
              <div ref={urlPopoverRef} style={styles.urlPopover}>
                <form onSubmit={handleUrlIngest} style={styles.urlPopoverForm}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                  </svg>
                  <input
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="Paste a URL to ingest…"
                    disabled={uploading}
                    style={styles.urlPopoverInput}
                    autoFocus
                  />
                  <button
                    type="submit"
                    disabled={uploading || !urlInput.trim()}
                    style={{
                      ...styles.urlPopoverBtn,
                      opacity: uploading || !urlInput.trim() ? 0.4 : 1,
                    }}
                  >
                    {uploading ? "…" : "Add"}
                  </button>
                </form>
              </div>
            )}

            {/* Tools popover */}
            {showTools && (
              <div style={styles.toolsPopover}>
                {/* Image mode toggle */}
                <button
                  type="button"
                  onClick={() => {
                    setChatMode(chatMode === "chat" ? "image" : "chat");
                    setShowTools(false);
                  }}
                  style={{
                    ...styles.toolItem,
                    color: chatMode === "image" ? "var(--accent)" : "var(--text-secondary)",
                    background: chatMode === "image" ? "var(--accent-glow)" : "transparent",
                  }}
                >
                  <div style={styles.toolIcon}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                      <circle cx="8.5" cy="8.5" r="1.5" />
                      <polyline points="21 15 16 10 5 21" />
                    </svg>
                  </div>
                  <div>
                    <span style={styles.toolLabel}>{chatMode === "image" ? "Switch to Chat" : "Generate Image"}</span>
                    <span style={styles.toolDesc}>{chatMode === "image" ? "RAG over your docs" : "NVIDIA Flux AI"}</span>
                  </div>
                </button>

                {/* Upload file */}
                <button
                  type="button"
                  onClick={() => {
                    fileInputRef.current?.click();
                    setShowTools(false);
                  }}
                  style={styles.toolItem}
                >
                  <div style={styles.toolIcon}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                    </svg>
                  </div>
                  <div>
                    <span style={styles.toolLabel}>Upload File</span>
                    <span style={styles.toolDesc}>PDF or HTML document</span>
                  </div>
                </button>

                {/* Ingest URL */}
                <button
                  type="button"
                  onClick={() => {
                    setShowUrlPopover(true);
                    setShowTools(false);
                  }}
                  style={styles.toolItem}
                >
                  <div style={styles.toolIcon}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                    </svg>
                  </div>
                  <div>
                    <span style={styles.toolLabel}>Ingest URL</span>
                    <span style={styles.toolDesc}>Fetch a web page</span>
                  </div>
                </button>
              </div>
            )}

            {/* Input row */}
            <form onSubmit={handleSubmit} style={styles.inputRow}>
              {/* Hidden file input */}
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.html,.htm"
                onChange={handleFileSelect}
                style={{ display: "none" }}
              />

              {/* + Tools toggle button */}
              <button
                type="button"
                onClick={() => setShowTools(!showTools)}
                style={{
                  ...styles.toolsToggleBtn,
                  transform: showTools ? "rotate(45deg)" : "rotate(0deg)",
                  color: showTools ? "var(--accent)" : "var(--text-muted)",
                }}
                title="Tools"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
              </button>

              {/* Active mode indicator */}
              {chatMode === "image" && (
                <div style={styles.modeIndicator}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                    <circle cx="8.5" cy="8.5" r="1.5" />
                    <polyline points="21 15 16 10 5 21" />
                  </svg>
                  <span>Image</span>
                  <button
                    type="button"
                    onClick={() => setChatMode("chat")}
                    style={styles.modeIndicatorClose}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>
              )}

              {/* Textarea */}
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={chatMode === "image" ? "Describe an image to generate…" : "Ask a question…"}
                rows={1}
                disabled={loading}
                style={styles.textarea}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
              />

              {/* Send button */}
              <button
                type="submit"
                disabled={loading || (!input.trim() && !stagedFile)}
                style={{
                  ...styles.sendBtn,
                  opacity: loading || (!input.trim() && !stagedFile) ? 0.3 : 1,
                  transform:
                    loading || (!input.trim() && !stagedFile)
                      ? "scale(0.92)"
                      : "scale(1)",
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="19" x2="12" y2="5" />
                  <polyline points="5 12 12 5 19 12" />
                </svg>
              </button>
            </form>
          </div>
          <p style={styles.disclaimer}>
            Infuse may produce inaccurate information. Verify important facts.
          </p>
        </div>
      </main>

      {/* ── Toast ── */}
      {toast && (
        <div
          style={{
            ...styles.toast,
            background:
              toast.type === "error" ? "var(--error-bg)" : "var(--success-bg)",
            borderColor:
              toast.type === "error"
                ? "rgba(248,113,113,0.2)"
                : "rgba(52,211,153,0.2)",
            color: toast.type === "error" ? "var(--error)" : "var(--success)",
          }}
        >
          {toast.type === "error" ? "✕" : "✓"} {toast.message}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inline styles — premium dark theme
// ---------------------------------------------------------------------------
const styles: Record<string, React.CSSProperties> = {
  shell: {
    display: "flex",
    height: "100vh",
    overflow: "hidden",
    background: "var(--bg)",
  },

  // ── Sidebar ──
  sidebar: {
    flexShrink: 0,
    background: "var(--surface-glass)",
    backdropFilter: "blur(20px)",
    WebkitBackdropFilter: "blur(20px)",
    borderRight: "1px solid var(--border)",
    display: "flex",
    flexDirection: "column",
    gap: "0.5rem",
    transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
    overflowY: "auto",
    overflowX: "hidden",
  },
  brandSection: {
    paddingBottom: "0.25rem",
  },
  logoWrap: {
    display: "flex",
    alignItems: "center",
    gap: "0.75rem",
  },
  logoIcon: {
    width: 36,
    height: 36,
    borderRadius: "var(--radius-sm)",
    background: "var(--accent-gradient)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "#fff",
    flexShrink: 0,
  },
  logoText: {
    fontSize: "1.125rem",
    fontWeight: 700,
    color: "var(--text)",
    letterSpacing: "-0.02em",
    lineHeight: 1.2,
  },
  logoSub: {
    fontSize: "0.6875rem",
    color: "var(--text-muted)",
    letterSpacing: "0.02em",
    fontWeight: 500,
  },
  divider: {
    height: 1,
    background: "var(--border)",
    margin: "0.375rem 0",
  },
  newChatBtn: {
    display: "flex",
    alignItems: "center",
    gap: "0.625rem",
    padding: "0.625rem 0.75rem",
    borderRadius: "var(--radius-sm)",
    border: "1px solid var(--border)",
    background: "transparent",
    color: "var(--text-secondary)",
    cursor: "pointer",
    fontSize: "0.8125rem",
    fontWeight: 500,
    transition: "all 0.2s",
    whiteSpace: "nowrap",
  },
  visualizerBtn: {
    display: "flex",
    alignItems: "center",
    gap: "0.625rem",
    padding: "0.625rem 0.75rem",
    borderRadius: "var(--radius-sm)",
    border: "1px solid rgba(124, 143, 255, 0.15)",
    background: "rgba(124, 143, 255, 0.06)",
    color: "var(--accent)",
    cursor: "pointer",
    fontSize: "0.8125rem",
    fontWeight: 600,
    transition: "all 0.2s",
    whiteSpace: "nowrap",
  },
  statsSection: {
    padding: "0.25rem 0",
  },
  statBadge: {
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
    fontSize: "0.75rem",
    color: "var(--text-muted)",
    fontWeight: 500,
  },
  userSection: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "0.5rem",
  },
  userInfo: {
    display: "flex",
    alignItems: "center",
    gap: "0.625rem",
    minWidth: 0,
    flex: 1,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: "var(--radius-full)",
    background: "var(--user-gradient)",
    color: "#fff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 700,
    fontSize: "0.8125rem",
    flexShrink: 0,
  },
  userName: {
    fontWeight: 600,
    fontSize: "0.8125rem",
    color: "var(--text)",
    lineHeight: 1.2,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  userRole: {
    fontSize: "0.625rem",
    color: "var(--text-muted)",
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    fontWeight: 600,
  },
  logoutBtn: {
    width: 32,
    height: 32,
    borderRadius: "var(--radius-sm)",
    border: "none",
    background: "transparent",
    color: "var(--text-muted)",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.2s",
    flexShrink: 0,
  },

  // ── Main ──
  main: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    position: "relative",
  },
  topBar: {
    display: "flex",
    alignItems: "center",
    gap: "0.75rem",
    padding: "0.75rem 1rem",
    borderBottom: "1px solid var(--border)",
    background: "var(--surface-glass)",
    backdropFilter: "blur(12px)",
    WebkitBackdropFilter: "blur(12px)",
    position: "sticky",
    top: 0,
    zIndex: 10,
  },
  toggleSidebarBtn: {
    width: 36,
    height: 36,
    borderRadius: "var(--radius-sm)",
    border: "none",
    background: "transparent",
    color: "var(--text-secondary)",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.2s",
  },
  topBarTitle: {
    fontSize: "0.875rem",
    fontWeight: 600,
    color: "var(--text-secondary)",
  },

  // ── Messages ──
  messages: {
    flex: 1,
    overflowY: "auto",
    padding: "1.5rem 0",
    display: "flex",
    flexDirection: "column",
    gap: "0",
  },
  emptyState: {
    margin: "auto",
    textAlign: "center",
    padding: "2rem",
    maxWidth: 480,
    animation: "fadeIn 0.5s ease-out",
  },
  emptyIcon: {
    width: 80,
    height: 80,
    borderRadius: "var(--radius-lg)",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    margin: "0 auto 1.5rem",
    color: "var(--text-muted)",
  },
  emptyTitle: {
    fontSize: "1.375rem",
    fontWeight: 700,
    color: "var(--text)",
    marginBottom: "0.5rem",
    letterSpacing: "-0.02em",
  },
  emptySubtitle: {
    fontSize: "0.875rem",
    color: "var(--text-muted)",
    lineHeight: 1.6,
    marginBottom: "1.5rem",
  },
  suggestionChips: {
    display: "flex",
    flexWrap: "wrap",
    gap: "0.5rem",
    justifyContent: "center",
  },
  suggestionChip: {
    padding: "0.5rem 1rem",
    borderRadius: "var(--radius-full)",
    border: "1px solid var(--border)",
    background: "var(--surface)",
    color: "var(--text-secondary)",
    fontSize: "0.8125rem",
    cursor: "pointer",
    transition: "all 0.2s",
    fontWeight: 500,
  },

  // ── Message bubbles ──
  messageRow: {
    padding: "0.25rem 0",
  },
  messageRowUser: {
    display: "flex",
    gap: "0.875rem",
    maxWidth: 768,
    margin: "0 auto",
    width: "100%",
    padding: "1rem 1.5rem",
  },
  messageRowAssistant: {
    display: "flex",
    gap: "0.875rem",
    maxWidth: 768,
    margin: "0 auto",
    width: "100%",
    padding: "1rem 1.5rem",
    background: "var(--bg-elevated)",
    borderRadius: 0,
  },
  msgAvatarUser: {
    width: 28,
    height: 28,
    borderRadius: "var(--radius-full)",
    background: "var(--user-gradient)",
    color: "#fff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 700,
    fontSize: "0.6875rem",
    flexShrink: 0,
    marginTop: 2,
  },
  msgAvatarBot: {
    width: 28,
    height: 28,
    borderRadius: "var(--radius-full)",
    background: "var(--accent-gradient)",
    color: "#fff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    marginTop: 2,
  },
  msgContent: {
    flex: 1,
    minWidth: 0,
  },
  msgRole: {
    display: "block",
    fontSize: "0.8125rem",
    fontWeight: 600,
    color: "var(--text)",
    marginBottom: "0.375rem",
  },
  msgText: {
    whiteSpace: "pre-wrap",
    lineHeight: 1.7,
    fontSize: "0.9375rem",
    color: "var(--text)",
    wordBreak: "break-word",
  },
  sourcesWrap: {
    marginTop: "0.75rem",
    borderRadius: "var(--radius-sm)",
    border: "1px solid var(--border)",
    overflow: "hidden",
  },
  sourcesSummary: {
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
    padding: "0.625rem 0.75rem",
    fontSize: "0.75rem",
    fontWeight: 600,
    color: "var(--text-muted)",
    cursor: "pointer",
    background: "var(--surface)",
    transition: "background 0.2s",
    userSelect: "none",
  },
  sourcesList: {
    display: "flex",
    flexDirection: "column",
    gap: "1px",
    background: "var(--border)",
  },
  sourceItem: {
    padding: "0.625rem 0.75rem",
    background: "var(--surface)",
  },
  sourceLabel: {
    fontSize: "0.6875rem",
    fontWeight: 600,
    color: "var(--accent)",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
  },
  sourcePreview: {
    fontSize: "0.8125rem",
    color: "var(--text-muted)",
    lineHeight: 1.5,
    marginTop: "0.25rem",
  },

  // ── Typing indicator ──
  typingDots: {
    display: "flex",
    gap: "4px",
    alignItems: "center",
    padding: "0.25rem 0",
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: "50%",
    background: "var(--text-muted)",
    display: "inline-block",
    animation: "bounce 1.4s infinite ease-in-out both",
  },

  // ── Input Bar ──
  inputBarWrap: {
    padding: "0 1rem 1rem",
    maxWidth: 800,
    margin: "0 auto",
    width: "100%",
  },
  inputBarContainer: {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-lg)",
    overflow: "hidden",
    transition: "border-color 0.2s, box-shadow 0.2s",
    position: "relative",
  },
  stagedFileChip: {
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
    padding: "0.625rem 0.875rem",
    borderBottom: "1px solid var(--border)",
    color: "var(--text-secondary)",
    fontSize: "0.8125rem",
    animation: "chipEnter 0.25s ease-out",
  },
  stagedFileName: {
    fontWeight: 600,
    fontSize: "0.8125rem",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    flex: 1,
    color: "var(--text)",
  },
  stagedFileSize: {
    fontSize: "0.6875rem",
    color: "var(--text-muted)",
    flexShrink: 0,
  },
  removeFileBtn: {
    width: 24,
    height: 24,
    borderRadius: "var(--radius-full)",
    border: "none",
    background: "transparent",
    color: "var(--text-muted)",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.15s",
    flexShrink: 0,
  },
  uploadSpinner: {
    width: 16,
    height: 16,
    border: "2px solid var(--border)",
    borderTop: "2px solid var(--accent)",
    borderRadius: "50%",
    animation: "spin 0.8s linear infinite",
    flexShrink: 0,
  },

  // ── URL Popover ──
  urlPopover: {
    borderBottom: "1px solid var(--border)",
    animation: "chipEnter 0.2s ease-out",
  },
  urlPopoverForm: {
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
    padding: "0.625rem 0.875rem",
  },
  urlPopoverInput: {
    flex: 1,
    border: "none",
    background: "transparent",
    color: "var(--text)",
    fontSize: "0.8125rem",
    outline: "none",
    padding: "0.25rem 0",
  },
  urlPopoverBtn: {
    padding: "0.375rem 0.875rem",
    borderRadius: "var(--radius-full)",
    border: "none",
    background: "var(--accent)",
    color: "#fff",
    fontSize: "0.75rem",
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 0.15s",
    flexShrink: 0,
  },

  // ── Input row ──
  inputRow: {
    display: "flex",
    alignItems: "flex-end",
    gap: "0.25rem",
    padding: "0.5rem 0.5rem 0.5rem 0.375rem",
  },
  inputAction: {
    width: 36,
    height: 36,
    borderRadius: "var(--radius-sm)",
    border: "none",
    background: "transparent",
    color: "var(--text-muted)",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.15s",
    flexShrink: 0,
  },
  textarea: {
    flex: 1,
    padding: "0.5rem 0.5rem",
    border: "none",
    background: "transparent",
    color: "var(--text)",
    resize: "none",
    outline: "none",
    fontSize: "0.9375rem",
    lineHeight: 1.5,
    maxHeight: 200,
    overflowY: "auto",
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: "var(--radius-full)",
    border: "none",
    background: "var(--accent)",
    color: "#fff",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    flexShrink: 0,
  },
  disclaimer: {
    fontSize: "0.6875rem",
    color: "var(--text-muted)",
    textAlign: "center",
    marginTop: "0.5rem",
    fontWeight: 400,
  },

  // ── Tools + toggle ──
  toolsToggleBtn: {
    width: 36,
    height: 36,
    borderRadius: "var(--radius-sm)",
    border: "none",
    background: "transparent",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.25s cubic-bezier(0.4, 0, 0.2, 1)",
    flexShrink: 0,
  },
  toolsPopover: {
    display: "flex",
    flexDirection: "column" as const,
    padding: "0.375rem",
    borderBottom: "1px solid var(--border)",
    animation: "fadeInUp 0.2s ease-out",
  },
  toolItem: {
    display: "flex",
    alignItems: "center",
    gap: "0.75rem",
    padding: "0.625rem 0.75rem",
    borderRadius: "var(--radius-sm)",
    border: "none",
    background: "transparent",
    color: "var(--text-secondary)",
    cursor: "pointer",
    transition: "all 0.15s",
    textAlign: "left" as const,
    width: "100%",
  },
  toolIcon: {
    width: 32,
    height: 32,
    borderRadius: "var(--radius-sm)",
    background: "var(--surface-hover)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  toolLabel: {
    display: "block",
    fontSize: "0.8125rem",
    fontWeight: 600,
    color: "var(--text)",
    lineHeight: 1.3,
  },
  toolDesc: {
    display: "block",
    fontSize: "0.6875rem",
    color: "var(--text-muted)",
    lineHeight: 1.3,
  },
  modeIndicator: {
    display: "flex",
    alignItems: "center",
    gap: "0.375rem",
    padding: "0.25rem 0.5rem 0.25rem 0.625rem",
    borderRadius: "var(--radius-full)",
    background: "var(--accent-glow)",
    color: "var(--accent)",
    fontSize: "0.6875rem",
    fontWeight: 600,
    flexShrink: 0,
    animation: "fadeIn 0.2s ease-out",
  },
  modeIndicatorClose: {
    width: 18,
    height: 18,
    borderRadius: "var(--radius-full)",
    border: "none",
    background: "transparent",
    color: "var(--accent)",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    opacity: 0.7,
    transition: "opacity 0.15s",
  },

  // ── Generated image ──
  imageWrap: {
    marginTop: "0.75rem",
    borderRadius: "var(--radius-md)",
    overflow: "hidden",
    border: "1px solid var(--border)",
    boxShadow: "var(--shadow-md)",
    maxWidth: 512,
    animation: "fadeIn 0.4s ease-out",
  },
  generatedImage: {
    display: "block",
    width: "100%",
    height: "auto",
    maxHeight: 512,
    objectFit: "cover" as const,
  },

  // ── Toast ──
  toast: {
    position: "fixed",
    bottom: 80,
    left: "50%",
    transform: "translateX(-50%)",
    padding: "0.625rem 1.25rem",
    borderRadius: "var(--radius-full)",
    border: "1px solid",
    fontSize: "0.8125rem",
    fontWeight: 500,
    zIndex: 100,
    animation: "toastSlideIn 0.3s ease-out",
    backdropFilter: "blur(12px)",
    WebkitBackdropFilter: "blur(12px)",
    boxShadow: "var(--shadow-lg)",
    whiteSpace: "nowrap",
  },
};
