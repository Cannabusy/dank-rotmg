//! Asynchronous non-blocking file logger writing to `%APPDATA%/DankRealm/dankrealm.log`.
//!
//! Uses an unbounded MPSC channel drained by a dedicated background thread so
//! proxy, IPC, and UI threads never block on disk I/O.

use std::collections::VecDeque;
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::PathBuf;
use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

static LOG_TX: OnceLock<Sender<String>> = OnceLock::new();
static LOG_RING: OnceLock<Mutex<VecDeque<String>>> = OnceLock::new();
static UNKNOWN_PKT_LOCK: Mutex<()> = Mutex::new(());
const MAX_RING_LINES: usize = 600;

/// Return `%USERPROFILE%\Documents\dankrealm` (creating it if needed).
pub fn dankrealm_dir() -> Option<PathBuf> {
    let base = std::env::var_os("USERPROFILE")
        .map(|p| PathBuf::from(p).join("Documents"))
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))?;
    let dir = base.join("dankrealm");
    let _ = fs::create_dir_all(&dir);
    Some(dir)
}

fn log_file_path() -> Option<PathBuf> {
    Some(dankrealm_dir()?.join("dankrealm.log"))
}

fn unknown_packets_path() -> Option<PathBuf> {
    Some(dankrealm_dir()?.join("unknown_packets.log"))
}

/// Clean up old session log files and diagnostic dumps on startup so each session starts fresh.
fn cleanup_old_logs() {
    let clean_dir = |dir: &std::path::Path| {
        if let Ok(entries) = fs::read_dir(dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if !p.is_file() {
                    continue;
                }
                let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
                let is_log = name.ends_with(".log");
                let is_diag = name.starts_with("dankrealm_diag_") && name.ends_with(".txt");
                if is_log || is_diag {
                    let _ = fs::remove_file(&p);
                }
            }
        }
    };

    if let Some(dir) = dankrealm_dir() {
        clean_dir(&dir);
        let corpus_dir = dir.join("behavior_corpus");
        if let Ok(entries) = fs::read_dir(&corpus_dir) {
            let mut files: Vec<_> = entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.is_file() && p.extension().and_then(|s| s.to_str()) == Some("jsonl"))
                .collect();
            files.sort();
            // Keep at most the 3 most recent corpus files, delete older ones
            if files.len() > 3 {
                for old in &files[..files.len() - 3] {
                    let _ = fs::remove_file(old);
                }
            }
        }
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        let local_dir = PathBuf::from(local).join("DankRealm");
        if local_dir.is_dir() {
            clean_dir(&local_dir);
        }
    }
}

/// Initialize the background log writer thread (cleans old session logs on startup).
pub fn init() {
    cleanup_old_logs();
    if let Some(upath) = unknown_packets_path() {
        let _ = fs::write(&upath, "=== DankRealm Unknown Packets (R&D Session Log) ===\n");
    }
    let (tx, rx) = mpsc::channel::<String>();
    if LOG_TX.set(tx).is_err() {
        return;
    }

    std::thread::spawn(move || {
        let Some(path) = log_file_path() else { return };
        let Ok(file) = File::create(&path) else { return };
        let mut writer = BufWriter::new(file);
        let mut bytes_written: usize = 0;
        const MAX_LOG_BYTES: usize = 15 * 1024 * 1024;
        let _ = writeln!(writer, "=== DankRealm diagnostic log started ===");
        let _ = writer.flush();

        while let Ok(line) = rx.recv() {
            bytes_written += line.len() + 1;
            let _ = writeln!(writer, "{line}");
            // Drain any additional queued lines before flushing.
            while let Ok(more) = rx.try_recv() {
                bytes_written += more.len() + 1;
                let _ = writeln!(writer, "{more}");
            }
            let _ = writer.flush();
            if bytes_written >= MAX_LOG_BYTES {
                drop(writer);
                let prev = path.with_file_name("dankrealm.prev.log");
                let _ = fs::remove_file(&prev);
                let _ = fs::rename(&path, &prev);
                let Ok(next_file) = File::create(&path) else { return };
                writer = BufWriter::new(next_file);
                bytes_written = 0;
                let _ = writeln!(writer, "=== DankRealm diagnostic log rotated (previous -> dankrealm.prev.log) ===");
                let _ = writer.flush();
            }
        }
    });
}

/// Queue a line for asynchronous write to `dankrealm.log` and in-memory ring buffer.
pub fn write_line(msg: String) {
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let secs = ms / 1000;
    let frac = ms % 1000;
    let formatted = format!("[{secs}.{frac:03}] {msg}");

    let ring = LOG_RING.get_or_init(|| Mutex::new(VecDeque::with_capacity(MAX_RING_LINES)));
    if let Ok(mut guard) = ring.lock() {
        if guard.len() >= MAX_RING_LINES {
            guard.pop_front();
        }
        guard.push_back(formatted.clone());
    }

    if let Some(tx) = LOG_TX.get() {
        let _ = tx.send(formatted);
    }
}

/// Append a newly-discovered unknown packet to `unknown_packets.log` for R&D inspection.
pub fn record_unknown_packet(dir: &str, id: u8, len: usize, hex: &str, ascii: &str) {
    let Some(path) = unknown_packets_path() else { return };
    let line = format!("[NEW-PKT] {dir} id={id} (0x{id:02X}) len={len} hex=[{hex}] ascii=\"{ascii}\"\n");
    let _g = UNKNOWN_PKT_LOCK.lock().unwrap();
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = f.write_all(line.as_bytes());
    }
}

/// Return recent log lines from the in-memory ring buffer (or disk log fallback).
pub fn read_recent_logs() -> String {
    if let Some(ring) = LOG_RING.get() {
        if let Ok(guard) = ring.lock() {
            if !guard.is_empty() {
                return guard.iter().cloned().collect::<Vec<_>>().join("\n");
            }
        }
    }
    log_file_path()
        .and_then(|p| fs::read_to_string(p).ok())
        .unwrap_or_default()
}

#[macro_export]
macro_rules! dlog {
    ($($arg:tt)*) => {
        $crate::logger::write_line(format!($($arg)*))
    };
}
