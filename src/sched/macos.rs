//! No macOS não há cgroups v2: o controle existe na interface, mas nunca altera o sistema.

use crate::{respond, terms, Ctx};
use std::net::TcpStream;
use std::path::{Path, PathBuf};

const REASON: &str =
    "o controle de prioridade exige cgroups v2 do Linux e não está disponível no macOS";

pub struct Control {
    pub enabled: bool,
    reason: String,
}

impl Control {
    pub fn new(enabled: bool) -> Self {
        Control {
            enabled,
            reason: if enabled {
                REASON.to_string()
            } else {
                String::new()
            },
        }
    }

    pub fn supported(&self) -> bool {
        false
    }

    pub fn enforce(&self, _groups: &[(PathBuf, Vec<u32>)]) {}

    pub fn on_spawn(&self, _wt: &Path, _pid: u32) {}

    pub fn group_json(&self, _wt: &Path) -> String {
        "null".into()
    }

    pub fn head_json(&self) -> String {
        format!(
            "{{\"enabled\":{},\"supported\":false,\"reason\":\"{}\",\"mem_low\":false,\"focus\":null}}",
            self.enabled,
            crate::esc(&self.reason)
        )
    }
}

/// Mesmas respostas de autorização do Linux; só depois de autenticar o pedido é que diz que não há suporte.
pub fn route(
    mut s: TcpStream,
    ctx: &Ctx,
    method: &str,
    route: &str,
    hdr: &dyn Fn(&str) -> Option<String>,
    _body: &str,
) {
    let ctl = &ctx.control;
    if !ctl.enabled {
        return respond(
            &mut s,
            "404 Not Found",
            "text/plain",
            "control is disabled (start with --control)",
        );
    }
    let authed = terms::authed(&ctx.token, hdr);
    if method == "GET" && route == "/api/control" {
        let json = format!("{{\"enabled\":true,\"auth\":{authed},\"supported\":false}}");
        return respond(&mut s, "200 OK", "application/json", &json);
    }
    if !authed {
        return respond(&mut s, "403 Forbidden", "text/plain", "forbidden");
    }
    respond(&mut s, "503 Service Unavailable", "text/plain", &ctl.reason);
}
