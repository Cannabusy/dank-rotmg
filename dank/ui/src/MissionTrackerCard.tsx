import { useState, useEffect, useMemo } from "react";
import { listen } from "@tauri-apps/api/event";

export type MissionBranch = "Normal" | "Seasonal" | "Crucible";

export interface MissionEntry {
  id: string;
  title: string;
  branch: MissionBranch;
  repeatable: boolean;
  matchKeyword: string; // dungeon map name or boss name substring
  progress: number;
  target: number;
  reward: string;
  claimedAtMs: number | null; // for repeatable 18h cooldown or one-time claimed state
}

const REPEATABLE_COOLDOWN_MS = 18 * 60 * 60 * 1000;
const STORAGE_KEY = "dank_mission_tracker_v1";

const DEFAULT_MISSIONS: MissionEntry[] = [
  {
    id: "s32-first-snowfall",
    title: "The First Snowfall (Adept Encounters)",
    branch: "Normal",
    repeatable: false,
    matchKeyword: "adept|ent|lich|ghost king|cyclops|oasis|phoenix|red demon|kage|skull shrine|cube god|pentaract|lord of the lost lands|hermit|sphinx|ghost ship|rock dragon|avatar|jotunn|krampus",
    progress: 0,
    target: 3,
    reward: "1500 BXP",
    claimedAtMs: null,
  },
  {
    id: "s32-winters-warnings",
    title: "Winter's Warnings (Veteran Encounters)",
    branch: "Seasonal",
    repeatable: false,
    matchKeyword: "veteran|avatar|killer bee|lost sentry|garnet|jade|crystal|bicentennial|hermit|sphinx|lord of the lost lands|cube god|skull shrine|pentaract|ghost ship|rock dragon",
    progress: 0,
    target: 1,
    reward: "1500 BXP",
    claimedAtMs: null,
  },
  {
    id: "s32-forbidden-snowfall",
    title: "The Forbidden Snowfall (Lost Halls)",
    branch: "Seasonal",
    repeatable: true,
    matchKeyword: "lost halls|marble colossus|malus|cultist",
    progress: 0,
    target: 3,
    reward: "4500 BXP (Repeatable)",
    claimedAtMs: null,
  },
  {
    id: "s32-first-descent",
    title: "The First Descent into Frost (Sprite/Snake)",
    branch: "Crucible",
    repeatable: false,
    matchKeyword: "sprite|snake",
    progress: 0,
    target: 4,
    reward: "Intermediate Ring Chest + 1250 BXP",
    claimedAtMs: null,
  },
  {
    id: "s32-primordial",
    title: "Primordial Cavern Clears",
    branch: "Seasonal",
    repeatable: false,
    matchKeyword: "primordial",
    progress: 0,
    target: 3,
    reward: "BXP + Seasonal Chest",
    claimedAtMs: null,
  },
  {
    id: "s32-jotunn",
    title: "Defeat Jotunn / Oryxmas Encounters",
    branch: "Seasonal",
    repeatable: true,
    matchKeyword: "jotunn|oryxmas|permafrost|snow|frost",
    progress: 0,
    target: 5,
    reward: "BXP + Event Chest (18h CD)",
    claimedAtMs: null,
  },
  {
    id: "s32-realm-heroes",
    title: "Realm Heroes & Event Bosses",
    branch: "Normal",
    repeatable: true,
    matchKeyword: "cube god|skull shrine|pentaract|hermit|sphinx|lord of the lost lands|ghost ship|rock dragon|avatar|statue|sentry|beehemoth|event|oryx",
    progress: 0,
    target: 5,
    reward: "BXP + Realm Event Progress (18h CD)",
    claimedAtMs: null,
  },
  {
    id: "s32-godlands-daily",
    title: "Godlands Dungeon Clears",
    branch: "Normal",
    repeatable: true,
    matchKeyword: "sprite|snake|undead|abyss|sewers|puppet|library|mad lab|magic woods",
    progress: 0,
    target: 5,
    reward: "BXP + Quest Chest (18h CD)",
    claimedAtMs: null,
  },
  {
    id: "s32-midgame-daily",
    title: "Epic & Court Dungeon Clears",
    branch: "Normal",
    repeatable: true,
    matchKeyword: "docks|woodland|crawling|davy|ice cave|ice citadel|parasite|mountain temple|third dimension|thicket|wetlands",
    progress: 0,
    target: 3,
    reward: "BXP + Epic Quest Chest (18h CD)",
    claimedAtMs: null,
  },
  {
    id: "s32-endgame",
    title: "Exaltation / Endgame Bosses",
    branch: "Crucible",
    repeatable: false,
    matchKeyword: "sanctuary|shatters|void|cultist|fungal|crystal|nest|kogbold|moonlight|spectral",
    progress: 0,
    target: 5,
    reward: "BXP + Seasonal Potion Rack",
    claimedAtMs: null,
  },
  {
    id: "s32-oryx",
    title: "Wine Cellar / Oryx 2",
    branch: "Normal",
    repeatable: false,
    matchKeyword: "wine cellar|oryx",
    progress: 0,
    target: 3,
    reward: "BXP + Mystery Chest",
    claimedAtMs: null,
  },
];

function formatCooldownRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  return `${h}h ${m}m`;
}

function matchesKeyword(haystack: string, pattern: string): boolean {
  const h = haystack.trim().toLowerCase();
  const p = pattern.trim().toLowerCase();
  if (!h || !p) return false;
  return p.split("|").some((tok) => tok.trim() && h.includes(tok.trim()));
}

export function MissionTrackerCard({
  playerMap,
  visible,
  autoTrack,
}: {
  playerMap?: string;
  visible: boolean;
  autoTrack: boolean;
}) {
  const [missions, setMissions] = useState<MissionEntry[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Merge any newly added default missions without overwriting saved user progress
          const seen = new Set(parsed.map((m: any) => m?.id));
          const missing = DEFAULT_MISSIONS.filter((d) => !seen.has(d.id));
          return missing.length > 0 ? [...parsed, ...missing] : parsed;
        }
      }
    } catch {}
    return DEFAULT_MISSIONS;
  });
  const [branchFilter, setBranchFilter] = useState<"All" | MissionBranch>("All");
  const [showAdd, setShowAdd] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newBranch, setNewBranch] = useState<MissionBranch>("Seasonal");
  const [newKeyword, setNewKeyword] = useState("");
  const [newTarget, setNewTarget] = useState(3);
  const [newRepeatable, setNewRepeatable] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastMapSeen, setLastMapSeen] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(missions));
    } catch {}
  }, [missions]);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  // Auto-reset repeatable missions once their 18h cooldown expires
  useEffect(() => {
    setMissions((prev) => {
      let changed = false;
      const next = prev.map((m) => {
        if (m.repeatable && m.claimedAtMs && nowMs - m.claimedAtMs >= REPEATABLE_COOLDOWN_MS) {
          changed = true;
          return { ...m, progress: 0, claimedAtMs: null };
        }
        return m;
      });
      return changed ? next : prev;
    });
  }, [nowMs]);

  // Auto-increment matching dungeon missions on map entry (ignoring safe zones)
  useEffect(() => {
    if (!autoTrack || !playerMap) return;
    if (playerMap === lastMapSeen) return;
    setLastMapSeen(playerMap);
    if (/^(nexus|vault|guild hall|pet yard|cloth bazaar|grand bazaar|daily quest room|daily login room)$/i.test(playerMap.trim())) {
      return;
    }
    setMissions((prev) =>
      prev.map((m) => {
        if (m.claimedAtMs != null || m.progress >= m.target) return m;
        if (!matchesKeyword(playerMap, m.matchKeyword)) return m;
        return { ...m, progress: Math.min(m.target, m.progress + 1) };
      }),
    );
  }, [autoTrack, playerMap, lastMapSeen]);

  // Auto-increment matching boss / realm event / encounter missions on kill
  useEffect(() => {
    if (!autoTrack) return;
    let lastKillKey = "";
    let lastKillAt = 0;
    const unlisten = listen<{ targetName?: string; kill?: boolean; isBoss?: boolean }>("damage-sniffer-outgoing", (ev) => {
      if (!ev.payload?.kill || !ev.payload?.targetName) return;
      const targetName = ev.payload.targetName.trim();
      if (!targetName) return;
      const now = Date.now();
      if (targetName === lastKillKey && now - lastKillAt < 1500) return;
      lastKillKey = targetName;
      lastKillAt = now;
      setMissions((prev) =>
        prev.map((m) => {
          if (m.claimedAtMs != null || m.progress >= m.target) return m;
          if (!matchesKeyword(targetName, m.matchKeyword)) return m;
          return { ...m, progress: Math.min(m.target, m.progress + 1) };
        }),
      );
    });
    const unlistenQuest = listen<{ name?: string; isRealm?: boolean }>("quest-entity-defeated", (ev) => {
      const qName = (ev.payload?.name || "").trim();
      if (!qName) return;
      const now = Date.now();
      if (qName === lastKillKey && now - lastKillAt < 1500) return;
      lastKillKey = qName;
      lastKillAt = now;
      setMissions((prev) =>
        prev.map((m) => {
          if (m.claimedAtMs != null || m.progress >= m.target) return m;
          if (!matchesKeyword(qName, m.matchKeyword) && !(ev.payload?.isRealm && matchesKeyword("adept|veteran|event", m.matchKeyword))) return m;
          return { ...m, progress: Math.min(m.target, m.progress + 1) };
        }),
      );
    });
    const unlistenLiveMissions = listen<any>("live-missions-update", (ev) => {
      const arr = Array.isArray(ev.payload?.array) ? ev.payload.array : Array.isArray(ev.payload) ? ev.payload : null;
      if (!arr || arr.length === 0) return;
      setMissions((prev) => {
        const next = [...prev];
        for (const item of arr) {
          const title = String(item?.title || item?.name || "").trim();
          if (!title) continue;
          const id = `live-${String(item?.id || title)}`;
          const rawBranch = String(item?.branch || item?.type || item?.category || "").toLowerCase();
          const branch: MissionBranch = item?.crucible || rawBranch.includes("crucible")
            ? "Crucible"
            : item?.seasonal || rawBranch.includes("season")
              ? "Seasonal"
              : "Normal";
          const progress = Number(item?.progress ?? item?.current ?? item?.completedCount ?? 0);
          const target = Math.max(1, Number(item?.target ?? item?.goal ?? item?.total ?? item?.max ?? 1));
          const claimed = Boolean(item?.claimed) ? Date.now() : null;
          const idx = next.findIndex((m) => m.id === id || m.title.toLowerCase().includes(title.toLowerCase()));
          if (idx >= 0) {
            next[idx] = {
              ...next[idx],
              progress: Number.isFinite(progress) ? Math.max(next[idx].progress, progress) : next[idx].progress,
              target: target > 1 ? target : next[idx].target,
              claimedAtMs: claimed ?? next[idx].claimedAtMs,
            };
          } else {
            next.unshift({
              id,
              title,
              branch,
              repeatable: Boolean(item?.repeatable),
              matchKeyword: title.toLowerCase(),
              progress: Number.isFinite(progress) ? progress : 0,
              target,
              reward: String(item?.reward || "Live Mission"),
              claimedAtMs: claimed,
            });
          }
        }
        return next;
      });
    });
    return () => {
      unlisten.then((fn) => fn());
      unlistenQuest.then((fn) => fn());
      unlistenLiveMissions.then((fn) => fn());
    };
  }, [autoTrack]);

  const filtered = useMemo(
    () => (branchFilter === "All" ? missions : missions.filter((m) => m.branch === branchFilter)),
    [missions, branchFilter],
  );

  if (!visible) return null;

  const branchColor = (b: MissionBranch) =>
    b === "Seasonal" ? "#4ade80" : b === "Crucible" ? "#f97316" : "#60a5fa";

  const handleAdd = () => {
    const title = newTitle.trim();
    if (!title) return;
    setMissions((prev) => [
      {
        id: `custom-${Date.now()}`,
        title,
        branch: newBranch,
        repeatable: newRepeatable,
        matchKeyword: newKeyword.trim() || title.toLowerCase(),
        progress: 0,
        target: Math.max(1, Number(newTarget) || 1),
        reward: newRepeatable ? "Repeatable (18h CD)" : "One-Time",
        claimedAtMs: null,
      },
      ...prev,
    ]);
    setNewTitle("");
    setNewKeyword("");
    setShowAdd(false);
  };

  return (
    <div className="card">
      <div className="card-hdr">
        <span className="card-label">MISSION TREE &amp; EVENT QUESTS (S32)</span>
        <div style={{ display: "flex", gap: 4 }}>
          <button className="btn-ghost-dank btn-xs" onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? "Close" : "+ Task"}
          </button>
          <button
            className="btn-ghost-dank btn-xs"
            onClick={() => setMissions(DEFAULT_MISSIONS)}
            title="Reset to Season 32 preset missions"
          >
            Reset
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
        {(["All", "Normal", "Seasonal", "Crucible"] as const).map((b) => (
          <button
            key={b}
            className={branchFilter === b ? "btn-kush btn-xs" : "btn-ghost-dank btn-xs"}
            onClick={() => setBranchFilter(b)}
          >
            {b}
          </button>
        ))}
      </div>

      {showAdd && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8, padding: 8, borderRadius: 6, background: "rgba(0,0,0,0.22)" }}>
          <input
            type="text"
            className="setting-text"
            style={{ flex: "1 1 160px", fontSize: 11.5 }}
            placeholder="Mission name (e.g. Shatters Clears)"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
          />
          <input
            type="text"
            className="setting-text"
            style={{ flex: "1 1 130px", fontSize: 11.5 }}
            placeholder="Match dungeon/boss (e.g. shatters)"
            value={newKeyword}
            onChange={(e) => setNewKeyword(e.target.value)}
          />
          <select className="sort-select" style={{ fontSize: 11.5 }} value={newBranch} onChange={(e) => setNewBranch(e.target.value as MissionBranch)}>
            <option value="Seasonal">Seasonal</option>
            <option value="Normal">Normal</option>
            <option value="Crucible">Crucible</option>
          </select>
          <input
            type="number"
            className="setting-text"
            style={{ width: 54, fontSize: 11.5 }}
            min={1}
            max={999}
            value={newTarget}
            onChange={(e) => setNewTarget(Number(e.target.value) || 1)}
          />
          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "#cbd5e1" }}>
            <input type="checkbox" checked={newRepeatable} onChange={(e) => setNewRepeatable(e.target.checked)} />
            18h Repeat
          </label>
          <button className="btn-kush btn-xs" onClick={handleAdd}>Add</button>
        </div>
      )}

      <div className="accounts-roster dank-scroll" style={{ maxHeight: 195, display: "flex", flexDirection: "column", gap: 6 }}>
        {filtered.map((m) => {
          const pct = Math.min(100, Math.round((m.progress / Math.max(1, m.target)) * 100));
          const readyToClaim = m.progress >= m.target && m.claimedAtMs == null;
          const cdRem = m.repeatable && m.claimedAtMs ? REPEATABLE_COOLDOWN_MS - (nowMs - m.claimedAtMs) : 0;
          return (
            <div
              key={m.id}
              style={{
                padding: "6px 8px",
                borderRadius: 6,
                border: readyToClaim ? "1px solid rgba(116,255,33,0.45)" : "1px solid rgba(255,255,255,0.08)",
                background: "rgba(0,0,0,0.18)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5 }}>
                <span style={{ color: branchColor(m.branch), fontWeight: 700, fontSize: 10 }}>[{m.branch}]</span>
                <span style={{ color: "var(--frost)", fontWeight: 600, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={`${m.title} — ${m.reward}`}>
                  {m.title}
                </span>
                <span style={{ fontSize: 10.5, color: "#9aa5b5", fontVariantNumeric: "tabular-nums" }}>
                  {m.claimedAtMs != null
                    ? (m.repeatable && cdRem > 0 ? `CD ${formatCooldownRemaining(cdRem)}` : "Claimed")
                    : `${m.progress}/${m.target}`}
                </span>
                <button
                  className="btn-ghost-dank btn-xs"
                  onClick={() => setMissions((prev) => prev.map((x) => (x.id === m.id ? { ...x, progress: Math.max(0, x.progress - 1) } : x)))}
                >
                  -
                </button>
                <button
                  className="btn-ghost-dank btn-xs"
                  onClick={() => setMissions((prev) => prev.map((x) => (x.id === m.id ? { ...x, progress: Math.min(x.target, x.progress + 1), claimedAtMs: null } : x)))}
                >
                  +
                </button>
                {readyToClaim && (
                  <button
                    className="btn-kush btn-xs"
                    onClick={() => setMissions((prev) => prev.map((x) => (x.id === m.id ? { ...x, claimedAtMs: Date.now() } : x)))}
                  >
                    Claim
                  </button>
                )}
                <button
                  className="btn-ghost-dank btn-xs"
                  style={{ color: "#9aa5b5" }}
                  title="Remove mission"
                  onClick={() => setMissions((prev) => prev.filter((x) => x.id !== m.id))}
                >
                  ×
                </button>
              </div>
              <div style={{ marginTop: 4, height: 3, borderRadius: 99, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                <div style={{ width: `${pct}%`, height: "100%", background: readyToClaim ? "var(--kush)" : branchColor(m.branch) }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
