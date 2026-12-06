use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};
#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const GITHUB_REPO: &str = "Cannabusy/dank-rotmg";
const GITHUB_BRANCH: &str = "main";
const POST_UPDATE_ENV: &str = "DANK_POST_UPDATE";
const UPDATE_COOLDOWN_MS: u64 = 90_000;
const EMBEDDED_VERSION_MARKER: &str = concat!("DANK_BUILD_VER:", env!("DANK_VERSION"), "\0");
pub const CURRENT_VERSION: &str = env!("DANK_VERSION");

static POST_UPDATE_LAUNCH: OnceLock<bool> = OnceLock::new();
static UPDATE_CANCELLED: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateCheck {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdaterState {
    last_attempt_at_ms: u64,
    last_target_version: String,
    last_download_url: String,
    installed_exe_sha256: String,
    last_remote_exe_sha256: String,
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn request_cancel() {
    UPDATE_CANCELLED.store(true, Ordering::SeqCst);
}

fn is_post_update_launch() -> bool {
    *POST_UPDATE_LAUNCH.get_or_init(|| {
        std::env::var_os(POST_UPDATE_ENV).as_deref() == Some(std::ffi::OsStr::new("1"))
    })
}

fn parse_semver(raw: &str) -> Option<(u32, u32, u32)> {
    let clean = raw.trim().trim_start_matches(['v', 'V']);
    let core = clean.split(['-', '+']).next().unwrap_or(clean);
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u32>().ok()?;
    let minor = parts.next().and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
    Some((major, minor, patch))
}

fn is_newer(remote: &str, local: &str) -> bool {
    match (parse_semver(remote), parse_semver(local)) {
        (Some(r), Some(l)) => r > l,
        _ => false,
    }
}

fn sha256_file(path: &Path) -> Option<String> {
    let mut f = std::fs::File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = f.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Some(hex::encode(hasher.finalize()))
}

fn find_embedded_version_in_bytes(bytes: &[u8]) -> Option<String> {
    let mut prefix = *b"CANK_BUILD_VER:";
    prefix[0] = b'D';
    let mut i = 0usize;
    while let Some(rel) = bytes[i..].windows(prefix.len()).position(|w| w == prefix) {
        let start = i + rel + prefix.len();
        let tail = &bytes[start..];
        if let Some(end) = tail.iter().take(32).position(|&b| b == 0) {
            if let Ok(raw) = std::str::from_utf8(&tail[..end]) {
                let candidate = raw.trim();
                if !candidate.is_empty()
                    && candidate.bytes().all(|b| b.is_ascii_digit() || b == b'.')
                    && parse_semver(candidate).is_some()
                {
                    return Some(candidate.to_string());
                }
            }
        }
        i = start;
    }
    None
}

fn updater_state_path() -> Option<PathBuf> {
    Some(crate::logger::dankrealm_dir()?.join("updater_state.json"))
}

fn load_updater_state() -> UpdaterState {
    updater_state_path()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|raw| serde_json::from_str::<UpdaterState>(&raw).ok())
        .unwrap_or_default()
}

fn save_updater_state(state: &UpdaterState) {
    if let Some(path) = updater_state_path() {
        if let Ok(json) = serde_json::to_vec_pretty(state) {
            let _ = crate::write_atomic(&path, &json);
        }
    }
}

fn apply_anti_loop_guards(
    mut check: AppUpdateCheck,
    state: &UpdaterState,
    cur_hash: Option<&str>,
    now_ms: u64,
) -> AppUpdateCheck {
    if !check.update_available {
        return check;
    }

    if now_ms.saturating_sub(state.last_attempt_at_ms) < UPDATE_COOLDOWN_MS && !state.last_target_version.is_empty() {
        check.update_available = false;
        check.download_url = None;
        check.error = Some("Update check paused briefly after recent update attempt".to_string());
        return check;
    }

    let target_ver = check.latest_version.as_deref().unwrap_or("");
    let url = check.download_url.as_deref().unwrap_or("");
    if let Some(hash) = cur_hash {
        let same_target = !target_ver.is_empty()
            && state.last_target_version == target_ver
            && state.last_download_url == url;
        let matches_seen_binary = !hash.is_empty()
            && (hash == state.installed_exe_sha256 || hash == state.last_remote_exe_sha256);
        if same_target && matches_seen_binary {
            check.update_available = false;
            check.download_url = None;
            check.error = Some(format!(
                "Remote binary for v{target_ver} matches current executable (skipped to prevent loop)"
            ));
        }
    }

    check
}

/// Remove any leftover `.old`/`.new` executables from a previous self-update and capture post-update env flag.
pub fn cleanup_old_exe() {
    // Keep the embedded version marker linked into the final binary even with `strip = true`.
    let _ = std::hint::black_box(EMBEDDED_VERSION_MARKER.as_bytes());
    if is_post_update_launch() {
        // Clear so child processes (e.g. game launcher) never inherit DANK_POST_UPDATE.
        std::env::remove_var(POST_UPDATE_ENV);
    }

    if let Ok(cur) = std::env::current_exe() {
        let old = old_exe_path(&cur);
        if old.exists() {
            for _ in 0..5 {
                if std::fs::remove_file(&old).is_ok() {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(80));
            }
        }
        let staged = new_exe_path(&cur);
        if staged.exists() {
            let _ = std::fs::remove_file(&staged);
        }
    }
}

fn old_exe_path(cur: &Path) -> PathBuf {
    let mut os = cur.as_os_str().to_os_string();
    os.push(".old");
    PathBuf::from(os)
}

fn new_exe_path(cur: &Path) -> PathBuf {
    let mut os = cur.as_os_str().to_os_string();
    os.push(".new");
    PathBuf::from(os)
}

fn resolve_main_commit_sha() -> Option<String> {
    let sha_url = format!("https://api.github.com/repos/{GITHUB_REPO}/commits/{GITHUB_BRANCH}");
    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-fsSL",
        "--max-time",
        "5",
        "-H",
        "User-Agent: DankRealm-Updater",
        "-H",
        "Accept: application/vnd.github.sha",
        "-H",
        "Cache-Control: no-cache",
        &sha_url,
    ]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let sha = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if sha.len() == 40 && sha.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(sha)
    } else {
        None
    }
}

fn check_main_branch_fallback() -> AppUpdateCheck {
    let ver_url = format!(
        "https://api.github.com/repos/{GITHUB_REPO}/contents/dank/VERSION?ref={GITHUB_BRANCH}"
    );
    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-fsSL",
        "--max-time",
        "6",
        "-H",
        "User-Agent: DankRealm-Updater",
        "-H",
        "Accept: application/vnd.github.raw",
        "-H",
        "Cache-Control: no-cache",
        &ver_url,
    ]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = match cmd.output() {
        Ok(o) if o.status.success() => o,
        Ok(o) => {
            let err = String::from_utf8_lossy(&o.stderr).trim().to_string();
            eprintln!("[updater] VERSION check failed: {err}");
            return AppUpdateCheck {
                current_version: CURRENT_VERSION.to_string(),
                latest_version: None,
                update_available: false,
                download_url: None,
                asset_name: None,
                error: Some(if err.is_empty() {
                    format!("GitHub version check exited with {}", o.status)
                } else {
                    err
                }),
            };
        }
        Err(e) => {
            eprintln!("[updater] curl.exe failed: {e}");
            return AppUpdateCheck {
                current_version: CURRENT_VERSION.to_string(),
                latest_version: None,
                update_available: false,
                download_url: None,
                asset_name: None,
                error: Some(format!("Failed to invoke curl.exe: {e}")),
            };
        }
    };

    let remote_raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let latest_clean = remote_raw.trim_start_matches(['v', 'V']).to_string();
    let newer = !latest_clean.is_empty() && is_newer(&latest_clean, CURRENT_VERSION);
    let candidate_url = if newer {
        let git_ref = resolve_main_commit_sha().unwrap_or_else(|| GITHUB_BRANCH.to_string());
        format!("https://github.com/{GITHUB_REPO}/raw/{git_ref}/dist/DankRealm.exe")
    } else {
        format!("https://github.com/{GITHUB_REPO}/raw/{GITHUB_BRANCH}/dist/DankRealm.exe")
    };
    eprintln!(
        "[updater] main check: local={} remote={} newer={}",
        CURRENT_VERSION, latest_clean, newer
    );

    AppUpdateCheck {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: if latest_clean.is_empty() { None } else { Some(latest_clean) },
        update_available: newer,
        download_url: if newer { Some(candidate_url) } else { None },
        asset_name: if newer { Some("DankRealm.exe".to_string()) } else { None },
        error: None,
    }
}

/// Query GitHub Releases (`latest`) for `Cannabusy/dank-rotmg`, falling back to `main` branch `dank/VERSION` + `dist/DankRealm.exe`.
pub fn check_latest_release() -> AppUpdateCheck {
    UPDATE_CANCELLED.store(false, Ordering::SeqCst);

    if is_post_update_launch() {
        eprintln!("[updater] Post-update relaunch detected — skipping auto-update check");
        crate::dlog!("[updater] Post-update relaunch detected (v{CURRENT_VERSION})");
        return AppUpdateCheck {
            current_version: CURRENT_VERSION.to_string(),
            latest_version: Some(CURRENT_VERSION.to_string()),
            update_available: false,
            download_url: None,
            asset_name: None,
            error: None,
        };
    }

    let api_url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases/latest");
    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-fsSL",
        "--max-time",
        "6",
        "-H",
        "User-Agent: DankRealm-Updater",
        "-H",
        "Accept: application/vnd.github+json",
        "-H",
        "Cache-Control: no-cache",
        &api_url,
    ]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let output = cmd.output();

    let raw_check = match output {
        Ok(o) if o.status.success() => match serde_json::from_slice::<serde_json::Value>(&o.stdout) {
            Ok(json) => {
                let tag = json
                    .get("tag_name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let latest_clean = tag.trim_start_matches(['v', 'V']).to_string();
                let update_available = !latest_clean.is_empty() && is_newer(&latest_clean, CURRENT_VERSION);

                // Prefer standalone `DankRealm.exe`, otherwise pick the first `.exe` release asset.
                let mut picked: Option<(String, String)> = None;
                if let Some(assets) = json.get("assets").and_then(|v| v.as_array()) {
                    for a in assets {
                        let name = a.get("name").and_then(|v| v.as_str()).unwrap_or("");
                        let url = a
                            .get("browser_download_url")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        if name.to_ascii_lowercase().ends_with(".exe") && !url.is_empty() {
                            if name.eq_ignore_ascii_case("DankRealm.exe") {
                                picked = Some((name.to_string(), url.to_string()));
                                break;
                            }
                            if picked.is_none() {
                                picked = Some((name.to_string(), url.to_string()));
                            }
                        }
                    }
                }

                match picked {
                    Some((asset_name, download_url)) => AppUpdateCheck {
                        current_version: CURRENT_VERSION.to_string(),
                        latest_version: if latest_clean.is_empty() { None } else { Some(latest_clean) },
                        update_available,
                        download_url: Some(download_url),
                        asset_name: Some(asset_name),
                        error: None,
                    },
                    None => check_main_branch_fallback(),
                }
            }
            Err(e) => AppUpdateCheck {
                current_version: CURRENT_VERSION.to_string(),
                latest_version: None,
                update_available: false,
                download_url: None,
                asset_name: None,
                error: Some(format!("Invalid GitHub JSON: {e}")),
            },
        },
        _ => check_main_branch_fallback(),
    };

    let state = load_updater_state();
    let cur_hash = std::env::current_exe().ok().and_then(|p| sha256_file(&p));
    let guarded = apply_anti_loop_guards(raw_check, &state, cur_hash.as_deref(), now_unix_ms());
    if let Some(ref err) = guarded.error {
        crate::dlog!("[updater] {err}");
    }
    guarded
}

/// Download the updated executable, verify it won't loop, swap it into place, launch it, and exit the current process.
pub fn download_and_restart(download_url: &str, target_version: Option<&str>) -> Result<(), String> {
    if UPDATE_CANCELLED.load(Ordering::SeqCst) {
        return Err("Update skipped by user".into());
    }

    let cur_exe = std::env::current_exe().map_err(|e| format!("current_exe failed: {e}"))?;
    let new_exe = new_exe_path(&cur_exe);
    let old_exe = old_exe_path(&cur_exe);
    let target_ver = target_version.unwrap_or("").trim().to_string();

    if new_exe.exists() {
        let _ = std::fs::remove_file(&new_exe);
    }

    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-fsSL",
        "--max-time",
        "60",
        "-H",
        "User-Agent: DankRealm-Updater",
        "-H",
        "Cache-Control: no-cache",
        "-H",
        "Pragma: no-cache",
        "-o",
        &new_exe.to_string_lossy(),
        download_url,
    ]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd
        .output()
        .map_err(|e| format!("Download failed to start: {e}"))?;

    if !out.status.success() {
        let _ = std::fs::remove_file(&new_exe);
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        eprintln!("[updater] download failed ({download_url}): {stderr}");
        return Err(if stderr.is_empty() {
            format!("Download failed ({}) from {download_url}", out.status)
        } else {
            format!("{stderr} ({download_url})")
        });
    }

    if UPDATE_CANCELLED.load(Ordering::SeqCst) {
        let _ = std::fs::remove_file(&new_exe);
        return Err("Update skipped by user".into());
    }

    // Basic PE sanity check ("MZ" header + non-trivial size)
    let meta = std::fs::metadata(&new_exe).map_err(|e| format!("Downloaded file missing: {e}"))?;
    if meta.len() < 100_000 {
        let _ = std::fs::remove_file(&new_exe);
        return Err("Downloaded executable is unexpectedly small".into());
    }
    let bytes = std::fs::read(&new_exe).map_err(|e| format!("Failed reading download: {e}"))?;
    if bytes.len() < 2 || &bytes[..2] != b"MZ" {
        let _ = std::fs::remove_file(&new_exe);
        return Err("Downloaded file is not a valid Windows executable".into());
    }

    let cur_hash = sha256_file(&cur_exe).unwrap_or_default();
    let new_hash = hex::encode(Sha256::digest(&bytes));
    let now_ms = now_unix_ms();

    // If the downloaded binary embeds its own version marker and it is not newer than ours,
    // abort before swapping to prevent an infinite restart loop when repo VERSION/tag outpaces exe.
    if let Some(embedded_ver) = find_embedded_version_in_bytes(&bytes) {
        if !is_newer(&embedded_ver, CURRENT_VERSION) {
            let _ = std::fs::remove_file(&new_exe);
            save_updater_state(&UpdaterState {
                last_attempt_at_ms: now_ms,
                last_target_version: target_ver,
                last_download_url: download_url.to_string(),
                installed_exe_sha256: cur_hash.clone(),
                last_remote_exe_sha256: new_hash,
            });
            return Err(format!(
                "Remote executable reports v{embedded_ver} (not newer than v{CURRENT_VERSION}) — skipped to prevent loop"
            ));
        }
    }

    // If the downloaded bytes are identical to the running executable, never replace/restart.
    if !cur_hash.is_empty() && cur_hash == new_hash {
        let _ = std::fs::remove_file(&new_exe);
        save_updater_state(&UpdaterState {
            last_attempt_at_ms: now_ms,
            last_target_version: target_ver,
            last_download_url: download_url.to_string(),
            installed_exe_sha256: cur_hash,
            last_remote_exe_sha256: new_hash,
        });
        return Err("Downloaded executable is identical to current build — skipped to prevent loop".into());
    }

    if UPDATE_CANCELLED.load(Ordering::SeqCst) {
        let _ = std::fs::remove_file(&new_exe);
        return Err("Update skipped by user".into());
    }

    // Persist state BEFORE spawning the replacement process so post-restart/future launches see it immediately.
    save_updater_state(&UpdaterState {
        last_attempt_at_ms: now_ms,
        last_target_version: target_ver,
        last_download_url: download_url.to_string(),
        installed_exe_sha256: new_hash.clone(),
        last_remote_exe_sha256: new_hash,
    });

    if old_exe.exists() {
        let _ = std::fs::remove_file(&old_exe);
    }
    let backup_path = if old_exe.exists() {
        let mut os = cur_exe.as_os_str().to_os_string();
        os.push(format!(".{}.old", std::process::id()));
        PathBuf::from(os)
    } else {
        old_exe
    };

    std::fs::rename(&cur_exe, &backup_path)
        .map_err(|e| format!("Could not move current exe aside (check folder permissions): {e}"))?;

    if let Err(e) = std::fs::rename(&new_exe, &cur_exe) {
        let _ = std::fs::rename(&backup_path, &cur_exe);
        return Err(format!("Could not activate new exe: {e}"));
    }

    Command::new(&cur_exe)
        .env(POST_UPDATE_ENV, "1")
        .spawn()
        .map_err(|e| format!("Updated exe installed, but relaunch failed: {e}"))?;

    std::process::exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_handles_prefixes_and_rollovers() {
        assert!(is_newer("0.1.15", "0.1.14"));
        assert!(is_newer("v0.2.0", "0.1.99"));
        assert!(!is_newer("0.1.14", "0.1.14"));
        assert!(!is_newer("0.1.13", "0.1.14"));
    }

    #[test]
    fn embedded_version_marker_parses_cleanly() {
        let mut blob = b"prefix bytes\0\x01\x02DANK_BUILD_VER:0.1.15\0trailing".to_vec();
        assert_eq!(find_embedded_version_in_bytes(&blob).as_deref(), Some("0.1.15"));
        blob.truncate(20);
        assert_eq!(find_embedded_version_in_bytes(&blob), None);
    }

    #[test]
    fn anti_loop_guard_blocks_same_binary_and_allows_newer_release() {
        let url = "https://raw.githubusercontent.com/Cannabusy/dank-rotmg/abc/dist/DankRealm.exe".to_string();
        let base_check = AppUpdateCheck {
            current_version: "0.1.13".into(),
            latest_version: Some("0.1.14".into()),
            update_available: true,
            download_url: Some(url.clone()),
            asset_name: Some("DankRealm.exe".into()),
            error: None,
        };
        let state = UpdaterState {
            last_attempt_at_ms: 1_000_000,
            last_target_version: "0.1.14".into(),
            last_download_url: url.clone(),
            installed_exe_sha256: "deadbeef".into(),
            last_remote_exe_sha256: "deadbeef".into(),
        };

        // Cooldown blocks immediate re-attempt
        let blocked_cd = apply_anti_loop_guards(base_check.clone(), &state, Some("deadbeef"), 1_010_000);
        assert!(!blocked_cd.update_available);

        // Even long after cooldown, same installed hash + same remote version is blocked
        let blocked_hash = apply_anti_loop_guards(base_check, &state, Some("deadbeef"), 5_000_000);
        assert!(!blocked_hash.update_available);

        // Once remote version bumps to 0.1.15 (after cooldown), update is allowed again
        let next_check = AppUpdateCheck {
            current_version: "0.1.13".into(),
            latest_version: Some("0.1.15".into()),
            update_available: true,
            download_url: Some(url),
            asset_name: Some("DankRealm.exe".into()),
            error: None,
        };
        let allowed = apply_anti_loop_guards(next_check, &state, Some("deadbeef"), 5_000_000);
        assert!(allowed.update_available);
    }
}
