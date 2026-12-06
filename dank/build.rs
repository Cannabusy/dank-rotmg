use std::path::Path;

fn parse_semver(raw: &str) -> (u32, u32, u32) {
    let clean = raw.trim().trim_start_matches('v');
    let mut parts = clean.split('.');
    let major = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|s| s.parse().ok()).unwrap_or(1);
    let patch = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    (major, minor, patch)
}

fn bump_patch_with_rollover(major: u32, minor: u32, patch: u32) -> (u32, u32, u32) {
    if patch + 1 >= 100 {
        if minor + 1 >= 100 {
            (major + 1, 0, 0)
        } else {
            (major, minor + 1, 0)
        }
    } else {
        (major, minor, patch + 1)
    }
}

fn main() {
    println!("cargo:rerun-if-changed=ui/dist");
    println!("cargo:rerun-if-changed=VERSION");
    println!("cargo:rerun-if-env-changed=DANK_DIST_BUILD");

    let version_path = Path::new("VERSION");
    let raw = std::fs::read_to_string(version_path).unwrap_or_else(|_| "0.1.0".to_string());
    let (mut major, mut minor, mut patch) = parse_semver(&raw);

    let is_release = std::env::var("PROFILE").as_deref() == Ok("release");
    let is_dist_build = std::env::var("DANK_DIST_BUILD").as_deref() == Ok("1");

    // Only increment VERSION during full dist release builds (`build.bat`), so raw `cargo build --release`
    // never bumps VERSION ahead of `dist/DankRealm.exe` and triggers an auto-update loop.
    if is_release && is_dist_build {
        (major, minor, patch) = bump_patch_with_rollover(major, minor, patch);
        let next = format!("{major}.{minor}.{patch}\n");
        let _ = std::fs::write(version_path, next);
    } else if is_release {
        println!(
            "cargo:warning=Raw cargo release build does not bump VERSION or update dist\\DankRealm.exe; run build.bat (or build.bat --skip-dll) to publish to dist."
        );
    }

    let version = format!("{major}.{minor}.{patch}");
    println!("cargo:rustc-env=DANK_VERSION={version}");

    tauri_build::build();
}
