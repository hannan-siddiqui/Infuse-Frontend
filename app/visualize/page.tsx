/**
 * Database Visualizer Dashboard.
 *
 * Provides real-time developer statistics and database table-grid inspection for:
 * 1. SQLite Database: `users` table rows & details.
 * 2. ChromaDB: `collections` table rows, vector text chunks, and raw metadata.
 * 3. Live Vector Queries: Cosine-similarity searches with matching score tables.
 * 4. Chunk Management: Chunks table explorer and inline deletions.
 */

"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import {
  getSystemInfo,
  getDebugUsers,
  getCollectionChunks,
  deleteCollectionChunk,
  testSimilaritySearch,
  SystemInfo,
  DebugUser,
  ChunkItem,
  SimilarityResult,
} from "@/lib/api";

export default function Visualize() {
  const router = useRouter();
  const { token, isReady } = useAuth();

  // Core navigation tab: "sqlite" | "chromadb" | "similarity"
  const [activeExploreTab, setActiveExploreTab] = useState<"sqlite" | "chromadb" | "similarity">("sqlite");

  // Stats and list states
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [users, setUsers] = useState<DebugUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<DebugUser | null>(null);
  const [chunks, setChunks] = useState<ChunkItem[]>([]);
  const [totalChunks, setTotalChunks] = useState(0);

  // Search/Inspection states
  const [searchQuery, setSearchQuery] = useState("");
  const [similarityQuery, setSimilarityQuery] = useState("");
  const [similarityResults, setSimilarityResults] = useState<SimilarityResult[]>([]);

  // Loading states
  const [loadingSystem, setLoadingSystem] = useState(false);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingChunks, setLoadingChunks] = useState(false);
  const [loadingSimilarity, setLoadingSimilarity] = useState(false);

  // Notifications
  const [status, setStatus] = useState({ message: "", type: "" });

  // Redirect to login if not authenticated
  useEffect(() => {
    if (isReady && !token) router.replace("/login");
  }, [isReady, token, router]);

  const showStatus = (msg: string, type: "success" | "error" | "info" = "info") => {
    setStatus({ message: msg, type });
    setTimeout(() => {
      setStatus({ message: "", type: "" });
    }, 5000);
  };

  /** Fetch global system & SQLite / Chroma stats */
  const fetchSystemData = useCallback(async () => {
    setLoadingSystem(true);
    try {
      const data = await getSystemInfo();
      setSystemInfo(data);
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Failed to load system info", "error");
    } finally {
      setLoadingSystem(false);
    }
  }, []);

  /** Fetch all registered users and chunk sizes */
  const fetchUsersData = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const data = await getDebugUsers();
      setUsers(data);
      
      // Auto-select the first user if none is selected, using functional state updates to avoid dependency loops
      setSelectedUser((prev) => {
        if (data.length === 0) return null;
        if (!prev) return data[0];
        
        // Keep selected user reference updated if metadata changes
        const updated = data.find((u) => u.id === prev.id);
        return updated || data[0];
      });
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Failed to load users database", "error");
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  /** Fetch collection chunks for selected user */
  const fetchChunksData = useCallback(async (userId: string, search = "") => {
    setLoadingChunks(true);
    try {
      const response = await getCollectionChunks(userId, search, 100, 0);
      setChunks(response.chunks);
      setTotalChunks(response.total_chunks);
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Failed to load collection chunks", "error");
    } finally {
      setLoadingChunks(false);
    }
  }, []);

  // Fetch initial data on authenticated mount
  useEffect(() => {
    if (token) {
      // Decode JWT payload to verify admin authorization
      try {
        const payload = JSON.parse(atob(token.split(".")[1]));
        if (payload.sub !== "admin@gmail.com") {
          alert("Access Denied: Only admin@gmail.com is authorized to view this page.");
          router.replace("/");
          return;
        }
      } catch (e) {
        router.replace("/");
        return;
      }

      fetchSystemData();
      fetchUsersData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, router]);

  // Refetch chunks whenever user is selected, or search input changes
  useEffect(() => {
    if (selectedUser && activeExploreTab === "chromadb") {
      const delayDebounce = setTimeout(() => {
        fetchChunksData(selectedUser.id, searchQuery);
      }, 300); // debounce text search
      return () => clearTimeout(delayDebounce);
    }
  }, [selectedUser, searchQuery, activeExploreTab, fetchChunksData]);

  /** Handle manual page refresh */
  const handleRefresh = async () => {
    showStatus("Refreshing database tables...", "info");
    await Promise.all([fetchSystemData(), fetchUsersData()]);
    if (selectedUser) {
      await fetchChunksData(selectedUser.id, searchQuery);
      if (similarityQuery) {
        runVectorSearch();
      }
    }
    showStatus("Database tables synced", "success");
  };

  /** Run a test similarity vector search */
  const runVectorSearch = async () => {
    if (!selectedUser || !similarityQuery.trim()) return;
    setLoadingSimilarity(true);
    try {
      const response = await testSimilaritySearch(selectedUser.id, similarityQuery.trim(), 5);
      setSimilarityResults(response.results);
      showStatus("Vector similarity search completed", "success");
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Similarity search failed", "error");
    } finally {
      setLoadingSimilarity(false);
    }
  };

  /** Delete a single document chunk from collection */
  const handleDeleteChunk = async (chunkId: string) => {
    if (!selectedUser) return;
    if (!confirm("Are you sure you want to delete this row from the vector database?")) return;

    try {
      const res = await deleteCollectionChunk(selectedUser.id, chunkId);
      if (res.ok) {
        showStatus("Vector chunk deleted successfully", "success");
        // Reload local chunks and user list (to update statistics)
        fetchChunksData(selectedUser.id, searchQuery);
        fetchUsersData();
        fetchSystemData();
      }
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Failed to delete chunk", "error");
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
  };

  const formatDate = (isoString: string | null) => {
    if (!isoString) return "-";
    try {
      return new Date(isoString).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoString;
    }
  };

  if (!isReady || !token) return null;

  return (
    <div style={styles.container}>
      <style>{`
        .db-tr:hover {
          background-color: rgba(255, 255, 255, 0.015) !important;
        }
      `}</style>
      {/* HEADER SECTION */}
      <header style={styles.header}>
        <div>
          <h1 style={styles.title}>
            <span style={styles.pulseDot}></span> Database Visualizer
          </h1>
          <p style={styles.subtitle}>Real-time SQLite Tables & ChromaDB Collection Viewer</p>
        </div>
        <div style={styles.actionGroup}>
          <button onClick={handleRefresh} style={styles.refreshBtn} title="Force refresh database tables">
            🔄 Sync Tables
          </button>
          <button onClick={() => router.push("/")} style={styles.backBtn}>
            💬 Back to Chat
          </button>
        </div>
      </header>

      {/* STATS OVERVIEW CARDS */}
      <section style={styles.statsGrid}>
        {/* SQLite File Size */}
        <div style={styles.statCard}>
          <div style={styles.statIcon}>📁</div>
          <div style={styles.statInfo}>
            <span style={styles.statLabel}>SQLite Database Size</span>
            <span style={styles.statValue}>
              {loadingSystem ? "Calculating..." : formatBytes(systemInfo?.sqlite_size_bytes ?? 0)}
            </span>
            <span style={styles.statPath} title={systemInfo?.sqlite_path}>
              {systemInfo ? systemInfo.sqlite_path.split(/[\\/]/).pop() : "infuse.db"}
            </span>
          </div>
        </div>

        {/* ChromaDB Directory Size */}
        <div style={styles.statCard}>
          <div style={styles.statIcon}>🤖</div>
          <div style={styles.statInfo}>
            <span style={styles.statLabel}>ChromaDB Directory Size</span>
            <span style={styles.statValue}>
              {loadingSystem ? "Calculating..." : formatBytes(systemInfo?.chroma_size_bytes ?? 0)}
            </span>
            <span style={styles.statPath} title={systemInfo?.chroma_path}>
              chroma_db/
            </span>
          </div>
        </div>

        {/* Global Statistics */}
        <div style={styles.statCard}>
          <div style={styles.statIcon}>📊</div>
          <div style={styles.statInfo}>
            <span style={styles.statLabel}>SQLite Users Count</span>
            <span style={styles.statValue}>{loadingUsers ? "..." : users.length} Rows</span>
            <span style={styles.statPath}>Total active collections: {users.filter((u) => u.chunk_count > 0).length}</span>
          </div>
        </div>

        {/* Total Collections Size */}
        <div style={styles.statCard}>
          <div style={styles.statIcon}>🧬</div>
          <div style={styles.statInfo}>
            <span style={styles.statLabel}>Total Vector Chunks</span>
            <span style={styles.statValue}>
              {users.reduce((acc, u) => acc + u.chunk_count, 0)} Vectors
            </span>
            <span style={styles.statPath}>Across all user spaces</span>
          </div>
        </div>
      </section>

      {/* NOTIFICATION TOAST */}
      {status.message && (
        <div
          style={{
            ...styles.toast,
            backgroundColor:
              status.type === "success"
                ? "rgba(52, 211, 153, 0.15)"
                : status.type === "error"
                ? "rgba(248, 113, 113, 0.15)"
                : "rgba(108, 140, 255, 0.15)",
            borderColor:
              status.type === "success"
                ? "var(--success)"
                : status.type === "error"
                ? "var(--error)"
                : "var(--accent)",
            color:
              status.type === "success"
                ? "var(--success)"
                : status.type === "error"
                ? "var(--error)"
                : "var(--text)",
          }}
        >
          {status.message}
        </div>
      )}

      {/* TABS EXPLORER SELECTOR */}
      <div style={styles.mainTabsContainer}>
        <button
          onClick={() => setActiveExploreTab("sqlite")}
          style={{
            ...styles.mainTabBtn,
            backgroundColor: activeExploreTab === "sqlite" ? "rgba(108, 140, 255, 0.1)" : "transparent",
            borderColor: activeExploreTab === "sqlite" ? "var(--accent)" : "var(--border)",
            color: activeExploreTab === "sqlite" ? "#fff" : "var(--muted)",
          }}
        >
          🗄️ SQLite: `users` Table
        </button>
        <button
          onClick={() => {
            setActiveExploreTab("chromadb");
          }}
          style={{
            ...styles.mainTabBtn,
            backgroundColor: activeExploreTab === "chromadb" ? "rgba(108, 140, 255, 0.1)" : "transparent",
            borderColor: activeExploreTab === "chromadb" ? "var(--accent)" : "var(--border)",
            color: activeExploreTab === "chromadb" ? "#fff" : "var(--muted)",
          }}
        >
          🧬 ChromaDB: `embeddings` Table
        </button>
        <button
          onClick={() => setActiveExploreTab("similarity")}
          style={{
            ...styles.mainTabBtn,
            backgroundColor: activeExploreTab === "similarity" ? "rgba(108, 140, 255, 0.1)" : "transparent",
            borderColor: activeExploreTab === "similarity" ? "var(--accent)" : "var(--border)",
            color: activeExploreTab === "similarity" ? "#fff" : "var(--muted)",
          }}
        >
          ⚡ Similarity Search Query Tester
        </button>
      </div>

      {/* TABLE WORKSPACE VIEW */}
      <div style={styles.workspaceWrapper}>
        
        {/* SQLITE USERS TABLE */}
        {activeExploreTab === "sqlite" && (
          <div style={styles.tablePanel}>
            <div style={styles.tablePanelHeader}>
              <h2 style={styles.panelTitle}>Table Grid: <code>users</code></h2>
              <span style={styles.panelLabel}>Location: {systemInfo ? systemInfo.sqlite_path : "infuse.db"}</span>
            </div>
            
            <div style={styles.tableContainer}>
              {loadingUsers ? (
                <div style={styles.tableLoading}>Querying SQLite database rows...</div>
              ) : users.length === 0 ? (
                <div style={styles.tableLoading}>No rows found in the `users` table. Register a user in the UI first.</div>
              ) : (
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>Row ID (UUID)</th>
                      <th style={styles.th}>Username</th>
                      <th style={styles.th}>Email Address</th>
                      <th style={styles.th}>Created Timestamp</th>
                      <th style={styles.th}>ChromaDB Collection Scoped</th>
                      <th style={styles.th}>Vectors Indexed</th>
                      <th style={{ ...styles.th, textAlign: "right" }}>Inspect</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id} className="db-tr" style={styles.tr}>
                        <td style={{ ...styles.td, fontFamily: "monospace", color: "var(--accent)" }}>{u.id}</td>
                        <td style={{ ...styles.td, fontWeight: 600, color: "#fff" }}>{u.username}</td>
                        <td style={styles.td}>{u.email}</td>
                        <td style={styles.td}>{formatDate(u.created_at)}</td>
                        <td style={{ ...styles.td, fontFamily: "monospace", fontSize: "0.75rem" }}>
                          <code>{u.collection_name}</code>
                        </td>
                        <td style={styles.td}>
                          <span
                            style={{
                              ...styles.countBadge,
                              backgroundColor: u.chunk_count > 0 ? "rgba(52, 211, 153, 0.1)" : "rgba(154, 160, 166, 0.1)",
                              color: u.chunk_count > 0 ? "var(--success)" : "var(--muted)",
                            }}
                          >
                            {u.chunk_count} rows
                          </span>
                        </td>
                        <td style={{ ...styles.td, textAlign: "right" }}>
                          <button
                            onClick={() => {
                              setSelectedUser(u);
                              setSearchQuery("");
                              setActiveExploreTab("chromadb");
                            }}
                            style={styles.tableActionBtn}
                          >
                            Browse Vectors 🔍
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* CHROMADB VECTOR STORE TABLE */}
        {activeExploreTab === "chromadb" && (
          <div style={styles.tablePanel}>
            <div style={styles.tablePanelHeader}>
              <div>
                <h2 style={styles.panelTitle}>
                  Vector Grid: <code>collections</code> (owner: <strong>{selectedUser?.username}</strong>)
                </h2>
                <p style={styles.panelLabel}>
                  Collection: <code>infuse_docs_{selectedUser?.id}</code> ({totalChunks} total vectors)
                </p>
              </div>

              {/* Owner Select Dropdown */}
              <div style={styles.dropdownWrapper}>
                <label style={styles.dropdownLabel}>Target Collection Owner:</label>
                <select
                  value={selectedUser?.id || ""}
                  onChange={(e) => {
                    const match = users.find((u) => u.id === e.target.value);
                    if (match) {
                      setSelectedUser(match);
                      setSearchQuery("");
                      fetchChunksData(match.id, "");
                    }
                  }}
                  style={styles.dropdown}
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.username} ({u.email})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Sub-header Filter Search bar */}
            <div style={styles.searchBar}>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="🔍 Search and filter by document text content in ChromaDB..."
                style={styles.searchInput}
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery("")} style={styles.clearSearchBtn}>
                  ✕
                </button>
              )}
            </div>

            <div style={styles.tableContainer}>
              {loadingChunks ? (
                <div style={styles.tableLoading}>Querying ChromaDB vector storage records...</div>
              ) : chunks.length === 0 ? (
                <div style={styles.tableLoading}>
                  {searchQuery
                    ? "No database rows match your text search query."
                    : "No vector rows found for this collection. Ingest documents in the chat window first."}
                </div>
              ) : (
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={{ ...styles.th, width: "180px" }}>Vector ID (Hash)</th>
                      <th style={{ ...styles.th, width: "200px" }}>Metadata Source</th>
                      <th style={styles.th}>Document Content (Text Chunk)</th>
                      <th style={{ ...styles.th, width: "150px" }}>Raw Metadata JSON</th>
                      <th style={{ ...styles.th, textAlign: "right", width: "100px" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chunks.map((c) => (
                      <tr key={c.id} className="db-tr" style={styles.tr}>
                        <td style={{ ...styles.td, fontFamily: "monospace", fontSize: "0.75rem", color: "var(--accent)" }}>
                          {c.id}
                        </td>
                        <td style={styles.td}>
                          {c.metadata?.source ? (
                            <span style={styles.sourceBadge} title={c.metadata.source}>
                              {c.metadata.source.split(/[\\/]/).pop()}
                            </span>
                          ) : (
                            <span style={styles.noneLabel}>none</span>
                          )}
                        </td>
                        <td style={{ ...styles.td, whiteSpace: "normal", wordBreak: "break-word", lineHeight: 1.4 }}>
                          <div style={styles.chunkTextCell}>{c.text}</div>
                        </td>
                        <td style={styles.td}>
                          <details style={styles.rawMetaDetails}>
                            <summary style={styles.rawMetaSummary}>Inspect Attributes</summary>
                            <pre style={styles.rawMetaPre}>
                              {JSON.stringify(c.metadata, null, 2)}
                            </pre>
                          </details>
                        </td>
                        <td style={{ ...styles.td, textAlign: "right" }}>
                          <button
                            onClick={() => handleDeleteChunk(c.id)}
                            style={styles.deleteActionBtn}
                          >
                            🗑️ Delete Row
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* SIMILARITY QUERY PLAYGROUND */}
        {activeExploreTab === "similarity" && (
          <div style={styles.tablePanel}>
            <div style={styles.tablePanelHeader}>
              <div>
                <h2 style={styles.panelTitle}>Live Vector Search Matching Grid</h2>
                <p style={styles.panelLabel}>
                  Testing similarity queries for: <strong>{selectedUser?.username}</strong>'s collection
                </p>
              </div>

              {/* Owner Select Dropdown */}
              <div style={styles.dropdownWrapper}>
                <label style={styles.dropdownLabel}>Target Collection:</label>
                <select
                  value={selectedUser?.id || ""}
                  onChange={(e) => {
                    const match = users.find((u) => u.id === e.target.value);
                    if (match) setSelectedUser(match);
                  }}
                  style={styles.dropdown}
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.username} ({u.email})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Similarity Form Input */}
            <div style={styles.similarityQueryForm}>
              <p style={styles.instructionText}>
                Input a question or query phrase. The backend will call the embedding provider model to vectorize your query, and retrieve the top 5 most similar database rows using cosine-similarity.
              </p>
              <div style={styles.searchBar}>
                <input
                  type="text"
                  value={similarityQuery}
                  onChange={(e) => setSimilarityQuery(e.target.value)}
                  placeholder="Type vector test query (e.g. 'What is the server port?') and press Enter..."
                  style={styles.searchInput}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") runVectorSearch();
                  }}
                />
                <button
                  onClick={runVectorSearch}
                  disabled={loadingSimilarity || !similarityQuery.trim()}
                  style={styles.runQueryBtn}
                >
                  {loadingSimilarity ? "Querying Model..." : "Retrieve Matching Rows"}
                </button>
              </div>
            </div>

            {/* RESULTS GRID TABLE */}
            <div style={styles.tableContainer}>
              {loadingSimilarity ? (
                <div style={styles.tableLoading}>Generating vectors and retrieving top matching rows...</div>
              ) : similarityResults.length === 0 ? (
                <div style={styles.tableLoading}>
                  Enter a test query above to see top matching database rows and similarity scores.
                </div>
              ) : (
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={{ ...styles.th, width: "80px" }}>Match Rank</th>
                      <th style={{ ...styles.th, width: "150px" }}>Similarity Distance</th>
                      <th style={{ ...styles.th, width: "180px" }}>Metadata Source</th>
                      <th style={styles.th}>Matching Document Content (Text)</th>
                      <th style={{ ...styles.th, width: "200px" }}>Document Metadata</th>
                    </tr>
                  </thead>
                  <tbody>
                    {similarityResults.map((r, index) => (
                      <tr key={index} className="db-tr" style={styles.tr}>
                        <td style={styles.td}>
                          <span style={styles.rankBadge}>#{index + 1}</span>
                        </td>
                        <td style={styles.td}>
                          <span style={styles.scoreBadge}>
                            {r.score.toFixed(6)}
                          </span>
                        </td>
                        <td style={styles.td}>
                          {r.metadata?.source ? (
                            <span style={styles.sourceBadge} title={r.metadata.source}>
                              {r.metadata.source.split(/[\\/]/).pop()}
                            </span>
                          ) : (
                            <span style={styles.noneLabel}>none</span>
                          )}
                        </td>
                        <td style={{ ...styles.td, whiteSpace: "normal", wordBreak: "break-word", lineHeight: 1.4 }}>
                          <div style={styles.chunkTextCell}>{r.page_content}</div>
                        </td>
                        <td style={styles.td}>
                          <details style={styles.rawMetaDetails}>
                            <summary style={styles.rawMetaSummary}>View Attributes</summary>
                            <pre style={styles.rawMetaPre}>
                              {JSON.stringify(r.metadata, null, 2)}
                            </pre>
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// CSS styling dictionary for high-fidelity database dashboard visualization
// ---------------------------------------------------------------------------
const styles: Record<string, React.CSSProperties> = {
  container: {
    display: "flex",
    flexDirection: "column",
    height: "100vh",
    background: "var(--bg)",
    color: "var(--text)",
    fontFamily: '"Segoe UI", system-ui, -apple-system, sans-serif',
    overflow: "hidden",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "1rem 2rem",
    borderBottom: "1px solid var(--border)",
    background: "var(--surface)",
  },
  title: {
    fontSize: "1.375rem",
    fontWeight: 700,
    color: "#fff",
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
  },
  pulseDot: {
    display: "inline-block",
    width: 10,
    height: 10,
    borderRadius: "50%",
    backgroundColor: "var(--success)",
    boxShadow: "0 0 8px var(--success)",
  },
  subtitle: {
    fontSize: "0.8125rem",
    color: "var(--muted)",
    marginTop: "0.25rem",
  },
  actionGroup: {
    display: "flex",
    gap: "0.75rem",
  },
  refreshBtn: {
    padding: "0.5rem 1rem",
    borderRadius: 6,
    border: "1px solid var(--border)",
    background: "var(--surface)",
    color: "var(--text)",
    fontSize: "0.875rem",
    fontWeight: 500,
    cursor: "pointer",
    transition: "all 0.2s",
  },
  backBtn: {
    padding: "0.5rem 1rem",
    borderRadius: 6,
    border: "none",
    background: "var(--accent)",
    color: "#fff",
    fontSize: "0.875rem",
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 0.2s",
  },
  statsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: "1rem",
    padding: "1.25rem 2rem 0.5rem 2rem",
  },
  statCard: {
    display: "flex",
    alignItems: "center",
    gap: "1rem",
    padding: "0.875rem 1.25rem",
    borderRadius: 8,
    background: "var(--surface)",
    border: "1px solid var(--border)",
  },
  statIcon: {
    fontSize: "1.5rem",
  },
  statInfo: {
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
  },
  statLabel: {
    fontSize: "0.725rem",
    color: "var(--muted)",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
  },
  statValue: {
    fontSize: "1.0625rem",
    fontWeight: 700,
    color: "#fff",
    margin: "0.125rem 0",
  },
  statPath: {
    fontSize: "0.6875rem",
    color: "var(--muted)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  mainTabsContainer: {
    display: "flex",
    padding: "0.75rem 2rem 0.25rem 2rem",
    gap: "1rem",
  },
  mainTabBtn: {
    padding: "0.625rem 1.25rem",
    borderRadius: 8,
    border: "1px solid",
    fontSize: "0.875rem",
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 0.2s ease",
  },
  workspaceWrapper: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    padding: "0.5rem 2rem 1.5rem 2rem",
    minHeight: 0,
  },
  tablePanel: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: 10,
    padding: "1.25rem",
    minHeight: 0,
  },
  tablePanelHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "1rem",
    flexWrap: "wrap",
    gap: "0.75rem",
  },
  panelTitle: {
    fontSize: "1.125rem",
    fontWeight: 700,
    color: "#fff",
  },
  panelLabel: {
    fontSize: "0.75rem",
    color: "var(--muted)",
    marginTop: "0.125rem",
  },
  dropdownWrapper: {
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
  },
  dropdownLabel: {
    fontSize: "0.8125rem",
    color: "var(--muted)",
    fontWeight: 500,
  },
  dropdown: {
    padding: "0.375rem 0.75rem",
    background: "var(--bg)",
    border: "1px solid var(--border)",
    borderRadius: 6,
    color: "var(--text)",
    fontSize: "0.875rem",
    outline: "none",
  },
  searchBar: {
    display: "flex",
    gap: "0.5rem",
    position: "relative",
    marginBottom: "1rem",
  },
  searchInput: {
    flex: 1,
    padding: "0.625rem 2.5rem 0.625rem 0.875rem",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg)",
    color: "var(--text)",
    fontSize: "0.875rem",
  },
  clearSearchBtn: {
    position: "absolute",
    right: 12,
    top: "50%",
    transform: "translateY(-50%)",
    background: "transparent",
    border: "none",
    color: "var(--muted)",
    cursor: "pointer",
    fontSize: "0.875rem",
  },
  tableContainer: {
    overflowX: "auto",
    overflowY: "auto",
    flex: 1,
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "rgba(0, 0, 0, 0.1)",
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    textAlign: "left",
    fontSize: "0.8125rem",
  },
  th: {
    position: "sticky",
    top: 0,
    background: "var(--surface)",
    zIndex: 10,
    padding: "0.75rem 1rem",
    borderBottom: "2px solid var(--border)",
    color: "var(--muted)",
    fontWeight: 600,
    fontSize: "0.75rem",
    textTransform: "uppercase",
    letterSpacing: "0.05em",
  },
  tr: {
    borderBottom: "1px solid var(--border)",
    transition: "background-color 0.15s ease",
  },
  td: {
    padding: "0.875rem 1rem",
    color: "var(--text)",
    verticalAlign: "top",
    whiteSpace: "nowrap",
  },
  tableLoading: {
    textAlign: "center",
    padding: "3rem",
    color: "var(--muted)",
    fontSize: "0.875rem",
  },
  countBadge: {
    fontSize: "0.6875rem",
    padding: "0.125rem 0.5rem",
    borderRadius: 12,
    fontWeight: 600,
    whiteSpace: "nowrap",
  },
  sourceBadge: {
    fontSize: "0.6875rem",
    color: "var(--muted)",
    background: "var(--border)",
    padding: "0.125rem 0.5rem",
    borderRadius: 12,
    display: "inline-block",
    maxWidth: "180px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  noneLabel: {
    fontSize: "0.75rem",
    color: "var(--muted)",
    fontStyle: "italic",
  },
  tableActionBtn: {
    padding: "0.375rem 0.75rem",
    borderRadius: 6,
    border: "1px solid var(--border)",
    background: "var(--surface)",
    color: "var(--accent)",
    fontWeight: 600,
    fontSize: "0.75rem",
    cursor: "pointer",
    transition: "all 0.15s ease",
  },
  deleteActionBtn: {
    padding: "0.375rem 0.75rem",
    borderRadius: 6,
    border: "1px solid rgba(248, 113, 113, 0.3)",
    background: "rgba(248, 113, 113, 0.05)",
    color: "var(--error)",
    fontWeight: 600,
    fontSize: "0.75rem",
    cursor: "pointer",
    transition: "all 0.15s ease",
  },
  chunkTextCell: {
    maxHeight: "120px",
    overflowY: "auto",
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    color: "var(--text)",
    fontFamily: "inherit",
    paddingRight: "0.5rem",
  },
  rawMetaDetails: {
    fontSize: "0.75rem",
    color: "var(--muted)",
    cursor: "pointer",
  },
  rawMetaSummary: {
    outline: "none",
    fontWeight: 500,
    color: "var(--accent)",
  },
  rawMetaPre: {
    marginTop: "0.375rem",
    padding: "0.5rem",
    background: "var(--bg)",
    border: "1px solid var(--border)",
    borderRadius: 4,
    overflowX: "auto",
    fontFamily: "monospace",
    fontSize: "0.6875rem",
    color: "#a9b2c3",
  },
  similarityQueryForm: {
    background: "rgba(108, 140, 255, 0.03)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: "1rem",
    marginBottom: "1rem",
  },
  instructionText: {
    fontSize: "0.75rem",
    color: "var(--muted)",
    marginBottom: "0.75rem",
  },
  runQueryBtn: {
    padding: "0.625rem 1.25rem",
    borderRadius: 8,
    border: "none",
    background: "var(--accent)",
    color: "#fff",
    fontSize: "0.875rem",
    fontWeight: 600,
    cursor: "pointer",
  },
  rankBadge: {
    fontSize: "0.75rem",
    fontWeight: 700,
    color: "var(--success)",
    background: "rgba(52, 211, 153, 0.1)",
    padding: "0.125rem 0.375rem",
    borderRadius: 4,
    display: "inline-block",
  },
  scoreBadge: {
    fontSize: "0.725rem",
    fontWeight: 600,
    padding: "0.25rem 0.5rem",
    borderRadius: 4,
    border: "1px solid var(--success)",
    color: "var(--success)",
    fontFamily: "monospace",
    display: "inline-block",
  },
  toast: {
    position: "fixed",
    bottom: 24,
    right: 24,
    padding: "0.75rem 1.25rem",
    borderRadius: 8,
    border: "1px solid",
    fontSize: "0.875rem",
    fontWeight: 500,
    zIndex: 1000,
    boxShadow: "0 4px 12px rgba(0, 0, 0, 0.15)",
    transition: "all 0.3s ease-in-out",
  },
};
