//! Contenção de CPU e prioridade por worktree. A fila é medida no Linux; o controle por cgroups
//! também é exclusivo do Linux. O macOS mantém a API e responde que o controle não está disponível.

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;

#[cfg(target_os = "linux")]
pub use linux::*;
#[cfg(target_os = "macos")]
pub use macos::*;

/// Abaixo disto de tempo pronto-para-rodar por amostra, o percentual de espera não significa nada.
const MIN_READY_NS: u64 = 20_000_000;

pub struct Wait {
    /// Parte do tempo pronto-para-rodar que foi gasta esperando por um core.
    pub pct: f64,
    /// Quantos cores de trabalho ficaram esperando, em média.
    pub waiting: f64,
    /// Quantos cores de trabalho estavam prontos (rodando + esperando), em média.
    pub ready: f64,
}

pub fn wait_stats(d_run: u64, d_wait: u64, dt: f64) -> Wait {
    let ready_ns = d_run + d_wait;
    let per = |ns: u64| if dt > 0.0 { ns as f64 / 1e9 / dt } else { 0.0 };
    Wait {
        pct: if ready_ns >= MIN_READY_NS {
            100.0 * d_wait as f64 / ready_ns as f64
        } else {
            0.0
        },
        waiting: per(d_wait),
        ready: per(ready_ns),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wait_share_ignores_noise() {
        // 0,6 s rodando e 0,4 s esperando numa janela de 1 s
        let w = wait_stats(600_000_000, 400_000_000, 1.0);
        assert!((w.pct - 40.0).abs() < 1e-9 && (w.waiting - 0.4).abs() < 1e-9);
        assert!((w.ready - 1.0).abs() < 1e-9);
        // quase nada pronto para rodar: não vale alarmar
        assert_eq!(wait_stats(1_000_000, 5_000_000, 1.0).pct, 0.0);
        assert_eq!(wait_stats(0, 0, 0.0).waiting, 0.0);
    }
}
