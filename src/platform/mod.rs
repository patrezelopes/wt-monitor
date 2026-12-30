//! Fronteira com o sistema operacional: processos, CPU, memória, load e PSI.
//! Linux lê `/proc`; macOS usa `libproc`, `sysctl` e APIs Mach. O sampler não conhece essa diferença.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;

#[cfg(target_os = "linux")]
use linux as imp;
#[cfg(target_os = "macos")]
use macos as imp;

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
compile_error!("wt-monitor suporta Linux e macOS");

pub const OS: &str = if cfg!(target_os = "macos") {
    "macos"
} else {
    "linux"
};

/// Um processo que trabalha dentro da raiz observada.
pub struct ProcessInfo {
    pub pid: u32,
    pub cwd: PathBuf,
    pub cmd: String,
    /// Tempo de CPU acumulado (usuário + sistema) em nanossegundos.
    pub cpu_ns: u64,
    pub threads: u32,
    pub rss: u64,
    /// Máscara de CPUs permitidas (`/proc/<pid>/status`). Só existe no Linux.
    pub aff: Option<String>,
    /// (executando, esperando na fila) em ns, somado às threads. Só existe no Linux.
    pub sched: Option<(u64, u64)>,
    /// Último núcleo usado, quando o sistema informa. Só existe no Linux.
    pub cpu_id: Option<usize>,
}

/// Sensores que o sistema pode não oferecer; `false` nunca significa "medido como zero".
#[derive(Clone, Copy, Default)]
pub struct Caps {
    pub placement: bool,
    pub contention: bool,
    pub psi: bool,
}

pub struct Psi {
    pub cpu: Option<f64>,
    pub mem: Option<f64>,
    pub memfull: Option<f64>,
}

impl Psi {
    pub fn json(&self) -> String {
        let num = |v: Option<f64>| v.map_or("null".to_string(), |x| format!("{x:.2}"));
        format!(
            "{{\"cpu\":{},\"mem\":{},\"memfull\":{}}}",
            num(self.cpu),
            num(self.mem),
            num(self.memfull)
        )
    }
}

pub fn processes(root: &Path) -> Vec<ProcessInfo> {
    imp::processes(root)
}

/// (total, idle+iowait) acumulados por núcleo.
pub fn cpu_totals() -> BTreeMap<usize, (u64, u64)> {
    imp::cpu_totals()
}

pub fn memory() -> (u64, u64) {
    imp::memory()
}

pub fn load() -> [f64; 3] {
    imp::load()
}

pub fn psi() -> Option<Psi> {
    imp::psi()
}

pub fn caps() -> Caps {
    imp::caps()
}

pub fn psi_json() -> String {
    psi().map_or_else(|| "null".to_string(), |p| p.json())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unsupported_psi_is_json_null_not_zeros() {
        assert_eq!(
            psi_json(),
            imp::psi().map_or_else(|| "null".into(), |p| p.json())
        );
    }
}
