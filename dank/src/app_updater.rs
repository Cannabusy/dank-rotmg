use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const GITHUB_REPO: &str = "Cannabusy/dank-rotmg";
const GITHUB_BRANCH: &str = "main";
pub const CURRENT_VERSION: &str = env!("DANK_VERSION");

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

/// Remove any leftover `.old` executable from a previous self-update.
pub fn cleanup_old_exe() {
    if let Ok(cur) = std::env::current_exe() {
        let old = old_exe_path(&cur);
        if old.exists() {
            let _ = std::fs::remove_file(&old);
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

fn check_main_branch_fallback() -> AppUpdateCheck {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let ver_url = format!(
        "https://raw.githubusercontent.com/{GITHUB_REPO}/{GITHUB_BRANCH}/dank/VERSION?t={ts}"
    );
    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-fsSL",
        "--max-time",
        "6",
        "-H",
        "User-Agent: DankRealm-Updater",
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

    let candidate_url = format!(
        "https://github.com/{GITHUB_REPO}/raw/{GITHUB_BRANCH}/dist/DankRealm.exe"
    );
    let mut has_exe = false;
    if newer {
        let mut head = Command::new("curl.exe");
        head.args([
            "-fsSIL",
            "--max-time",
            "6",
            "-H",
            "User-Agent: DankRealm-Updater",
            &candidate_url,
        ]);
        #[cfg(windows)]
        head.creation_flags(CREATE_NO_WINDOW);
        has_exe = head.status().map(|s| s.success()).unwrap_or(false);
    }

    AppUpdateCheck {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: if latest_clean.is_empty() { None } else { Some(latest_clean) },
        update_available: newer && has_exe,
        download_url: if has_exe { Some(candidate_url) } else { None },
        asset_name: if has_exe { Some("DankRealm.exe".to_string()) } else { None },
        error: None,
    }
}

/// Query GitHub Releases (`latest`) for `Cannabusy/dank-rotmg`, falling back to `main` branch `dank/VERSION` + `dist/DankRealm.exe`.
pub fn check_latest_release() -> AppUpdateCheck {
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
        &api_url,
    ]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let output = cmd.output();

    let out = match output {
        Ok(o) if o.status.success() => o,
        _ => return check_main_branch_fallback(),
    };

    let json: serde_json::Value = match serde_json::from_slice(&out.stdout) {
        Ok(v) => v,
        Err(e) => {
            return AppUpdateCheck {
                current_version: CURRENT_VERSION.to_string(),
                latest_version: None,
                update_available: false,
                download_url: None,
                asset_name: None,
                error: Some(format!("Invalid GitHub JSON: {e}")),
            };
        }
    };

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

    let (asset_name, download_url) = match picked {
        Some((n, u)) => (Some(n), Some(u)),
        None => return check_main_branch_fallback(),
    };

    AppUpdateCheck {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: if latest_clean.is_empty() { None } else { Some(latest_clean) },
        update_available: update_available && download_url.is_some(),
        download_url,
        asset_name,
        error: None,
    }
}

/// Download the updated executable, swap it into place, launch it, and exit the current process.
pub fn download_and_restart(download_url: &str) -> Result<(), String> {
    let cur_exe = std::env::current_exe().map_err(|e| format!("current_exe failed: {e}"))?;
    let new_exe = new_exe_path(&cur_exe);
    let old_exe = old_exe_path(&cur_exe);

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
        "-o",
        &new_exe.to_string_lossy(),
        download_url,
    ]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let status = cmd
        .status()
        .map_err(|e| format!("Download failed to start: {e}"))?;

    if !status.success() {
        let _ = std::fs::remove_file(&new_exe);
        return Err(format!("Download failed with exit status {status}"));
    }

    // Basic PE sanity check ("MZ" header + non-trivial size)
    let meta = std::fs::metadata(&new_exe).map_err(|e| format!("Downloaded file missing: {e}"))?;
    if meta.len() < 100_000 {
        let _ = std::fs::remove_file(&new_exe);
        return Err("Downloaded executable is unexpectedly small".into());
    }
    let mut header = [0u8; 2];
    {
        use std::io::Read;
        let mut f = std::fs::File::open(&new_exe).map_err(|e| format!("Failed opening download: {e}"))?;
        f.read_exact(&mut header).map_err(|e| format!("Failed reading download header: {e}"))?;
    }
    if &header != b"MZ" {
        let _ = std::fs::remove_file(&new_exe);
        return Err("Downloaded file is not a valid Windows executable".into());
    }

    if old_exe.exists() {
        let _ = std::fs::remove_file(&old_exe);
    }
    std::fs::rename(&cur_exe, &old_exe)
        .map_err(|e| format!("Could not move current exe aside (check folder permissions): {e}"))?;

    if let Err(e) = std::fs::rename(&new_exe, &cur_exe) {
        let _ = std::fs::rename(&old_exe, &cur_exe);
        return Err(format!("Could not activate new exe: {e}"));
    }

    Command::new(&cur_exe)
        .spawn()
        .map_err(|e| format!("Updated exe installed, but relaunch failed: {e}"))?;

    std::process::exit(0);
}
