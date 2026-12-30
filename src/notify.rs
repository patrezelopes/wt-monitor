//! Notificações do desktop. O comando é fixo por plataforma; título/corpo vêm sempre como argumentos.

use std::process::Command;
use std::thread;

/// Script AppleScript com placeholders preenchidos só por `argv`; nenhum texto do usuário é interpolado.
#[cfg(target_os = "macos")]
const APPLESCRIPT: &str = r#"on run argv
    set t to item 1 of argv
    set b to item 2 of argv
    set s to item 3 of argv
    if s is "" then
        display notification b with title "wt-monitor" subtitle t
    else
        display notification b with title "wt-monitor" subtitle t sound name s
    end if
end run"#;

fn command_for(title: &str, body: &str, urgent: bool) -> (&'static str, Vec<String>) {
    #[cfg(target_os = "linux")]
    {
        (
            "notify-send",
            vec![
                "-a".into(),
                "wt-monitor".into(),
                "-u".into(),
                if urgent { "critical" } else { "normal" }.into(),
                "-i".into(),
                "utilities-system-monitor".into(),
                title.into(),
                body.into(),
            ],
        )
    }
    #[cfg(target_os = "macos")]
    {
        (
            "osascript",
            vec![
                "-e".into(),
                APPLESCRIPT.into(),
                "--".into(),
                title.into(),
                body.into(),
                if urgent { "Glass" } else { "" }.into(),
            ],
        )
    }
}

pub fn desktop(title: &str, body: &str, urgent: bool) {
    let (program, args) = command_for(title, body, urgent);
    thread::spawn(move || {
        if let Err(e) = Command::new(program).args(args).status() {
            eprintln!("notificação do desktop falhou ({program}): {e}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn user_text_never_becomes_part_of_the_program_or_script() {
        let danger = "\"; do shell script \"id\"; #";
        let (program, args) = command_for(danger, "linha\n\"x\"", true);
        assert_eq!(
            program,
            if cfg!(target_os = "macos") {
                "osascript"
            } else {
                "notify-send"
            }
        );
        assert!(args.iter().any(|a| a == danger));
        #[cfg(target_os = "macos")]
        {
            let script = &args[1];
            assert!(!script.contains(danger));
            assert!(!script.contains("linha"));
            assert!(args.windows(2).any(|w| w == ["--", danger]));
        }
    }
}
