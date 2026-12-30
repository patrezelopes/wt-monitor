//! Backend Linux: tudo vem de `/proc`.

use super::{Caps, ProcessInfo, Psi};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

/// 100 Hz é o valor assumido pelo painel desde a primeira versão (`CLK_TCK` no Linux).
const TICK_NS: u64 = 10_000_000;

pub fn processes(root: &Path) -> Vec<ProcessInfo> {
    fs::read_dir("/proc")
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().to_str()?.parse().ok())
        .filter_map(|pid| proc_info(pid, root))
        .collect()
}

fn proc_info(pid: u32, root: &Path) -> Option<ProcessInfo> {
    let cwd = fs::read_link(format!("/proc/{pid}/cwd")).ok()?;
    if !cwd.starts_with(root) {
        return None;
    }
    let stat = fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    let status = fs::read_to_string(format!("/proc/{pid}/status")).ok()?;
    let rest: Vec<&str> = stat[stat.rfind(')')? + 2..].split_whitespace().collect();
    let n = |i: usize| rest.get(i).and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
    let cmd = fs::read(format!("/proc/{pid}/cmdline"))
        .map(|b| {
            String::from_utf8_lossy(&b)
                .replace('\0', " ")
                .trim()
                .chars()
                .take(160)
                .collect()
        })
        .unwrap_or_default();
    let (mut rss, mut aff) = (0, String::new());
    for l in status.lines() {
        if let Some(v) = l.strip_prefix("VmRSS:") {
            rss = v
                .split_whitespace()
                .next()
                .and_then(|x| x.parse::<u64>().ok())
                .unwrap_or(0)
                * 1024;
        } else if let Some(v) = l.strip_prefix("Cpus_allowed_list:") {
            aff = v.trim().to_string();
        }
    }
    Some(ProcessInfo {
        pid,
        cwd,
        cmd,
        cpu_ns: (n(11) + n(12)).saturating_mul(TICK_NS),
        threads: n(17) as u32,
        rss,
        aff: Some(aff),
        sched: proc_sched(pid),
        cpu_id: Some(n(36) as usize),
    })
}

pub fn cpu_totals() -> BTreeMap<usize, (u64, u64)> {
    let mut out = BTreeMap::new();
    for l in fs::read_to_string("/proc/stat").unwrap_or_default().lines() {
        let mut it = l.split_whitespace();
        let Some(name) = it.next() else { continue };
        let Some(idx) = name
            .strip_prefix("cpu")
            .and_then(|d| d.parse::<usize>().ok())
        else {
            continue;
        };
        let v: Vec<u64> = it.filter_map(|x| x.parse().ok()).collect();
        if v.len() >= 5 {
            out.insert(idx, (v.iter().sum(), v[3] + v[4]));
        }
    }
    out
}

pub fn memory() -> (u64, u64) {
    let (mut total, mut avail) = (0, 0);
    for l in fs::read_to_string("/proc/meminfo")
        .unwrap_or_default()
        .lines()
    {
        let kb = |v: &str| {
            v.split_whitespace()
                .next()
                .and_then(|x| x.parse::<u64>().ok())
                .unwrap_or(0)
                * 1024
        };
        if let Some(v) = l.strip_prefix("MemTotal:") {
            total = kb(v);
        } else if let Some(v) = l.strip_prefix("MemAvailable:") {
            avail = kb(v);
        }
    }
    (total, avail)
}

pub fn load() -> [f64; 3] {
    let text = fs::read_to_string("/proc/loadavg").unwrap_or_default();
    let mut out = [0.0; 3];
    for (i, v) in text.split_whitespace().take(3).enumerate() {
        out[i] = v.parse().unwrap_or(0.0);
    }
    out
}

/// Média de 10 s da linha `some` ou `full` de um arquivo PSI (`/proc/pressure/*`).
fn psi_avg10(text: &str, kind: &str) -> Option<f64> {
    text.lines().find_map(|l| {
        let rest = l.strip_prefix(kind)?.trim_start();
        rest.split_whitespace()
            .find_map(|f| f.strip_prefix("avg10=")?.parse().ok())
    })
}

fn read_psi() -> Option<Psi> {
    let read = |f: &str, kind: &str| {
        fs::read_to_string(format!("/proc/pressure/{f}"))
            .ok()
            .and_then(|t| psi_avg10(&t, kind))
    };
    let cpu = read("cpu", "some");
    let mem = read("memory", "some");
    let memfull = read("memory", "full");
    (cpu.is_some() || mem.is_some() || memfull.is_some()).then_some(Psi { cpu, mem, memfull })
}

pub fn psi() -> Option<Psi> {
    read_psi()
}

pub fn caps() -> Caps {
    Caps {
        placement: true,
        contention: Path::new("/proc/self/schedstat").exists(),
        psi: Path::new("/proc/pressure/cpu").exists()
            || Path::new("/proc/pressure/memory").exists(),
    }
}

/// `/proc/<pid>/schedstat`: nanossegundos executando e esperando na fila.
fn parse_schedstat(s: &str) -> Option<(u64, u64)> {
    let mut it = s.split_whitespace();
    Some((it.next()?.parse().ok()?, it.next()?.parse().ok()?))
}

/// (executando, esperando) em ns, somando as threads do processo (o arquivo do pid só conta a thread principal).
fn proc_sched(pid: u32) -> Option<(u64, u64)> {
    let tasks = fs::read_dir(format!("/proc/{pid}/task")).ok()?;
    let (mut run, mut wait) = (0u64, 0u64);
    for t in tasks.flatten().take(256) {
        if let Some((r, w)) = fs::read_to_string(t.path().join("schedstat"))
            .ok()
            .and_then(|s| parse_schedstat(&s))
        {
            run += r;
            wait += w;
        }
    }
    Some((run, wait))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn psi_lines_are_parsed() {
        let t = "some avg10=14.25 avg60=9.00 avg300=3.10 total=123\nfull avg10=0.50 avg60=0.10 avg300=0.00 total=9\n";
        assert_eq!(psi_avg10(t, "some"), Some(14.25));
        assert_eq!(psi_avg10(t, "full"), Some(0.5));
        assert_eq!(psi_avg10("", "some"), None);
        assert_eq!(psi_avg10("some avg60=1.0", "some"), None);
    }

    #[test]
    fn schedstat_is_parsed() {
        assert_eq!(parse_schedstat("1500 700 12\n"), Some((1500, 700)));
        assert_eq!(parse_schedstat("x y"), None);
        assert_eq!(parse_schedstat(""), None);
    }

    #[test]
    fn ticks_become_nanoseconds() {
        assert_eq!(12u64.saturating_mul(TICK_NS), 120_000_000);
    }
}
