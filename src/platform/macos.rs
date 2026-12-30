//! Backend macOS: `libproc` para processos, Mach para CPU/memória e `sysctl` para a linha de comando.

use super::{Caps, ProcessInfo, Psi};
use std::collections::BTreeMap;
use std::ffi::CString;
use std::mem::{size_of, MaybeUninit};
use std::os::raw::{c_char, c_int, c_uint, c_void};
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::ptr::null_mut;

const PROC_PIDTBSDINFO: c_int = 3;
const PROC_PIDTASKINFO: c_int = 4;
const PROC_PIDVNODEPATHINFO: c_int = 9;
const MAXCOMLEN: usize = 16;
const MAXPATHLEN: usize = 1024;
const CTL_KERN: c_uint = 1;
const KERN_ARGMAX: c_uint = 8;
const KERN_PROCARGS2: c_uint = 49;

type Natural = u32;
type Integer = i32;
type KernReturn = i32;

#[repr(C)]
#[allow(dead_code)]
struct ProcBsdInfo {
    pbi_flags: u32,
    pbi_status: u32,
    pbi_xstatus: u32,
    pbi_pid: u32,
    pbi_ppid: u32,
    pbi_uid: u32,
    pbi_gid: u32,
    pbi_ruid: u32,
    pbi_rgid: u32,
    pbi_svuid: u32,
    pbi_svgid: u32,
    rfu_1: u32,
    pbi_comm: [c_char; MAXCOMLEN],
    pbi_name: [c_char; 2 * MAXCOMLEN],
    pbi_nfiles: u32,
    pbi_pgid: u32,
    pbi_pjobc: u32,
    e_tdev: u32,
    e_tpgid: u32,
    pbi_nice: i32,
    pbi_start_tvsec: u64,
    pbi_start_tvusec: u64,
}

#[repr(C)]
#[allow(dead_code)]
struct ProcTaskInfo {
    pti_virtual_size: u64,
    pti_resident_size: u64,
    pti_total_user: u64,
    pti_total_system: u64,
    pti_threads_user: u64,
    pti_threads_system: u64,
    pti_policy: i32,
    pti_faults: i32,
    pti_pageins: i32,
    pti_cow_faults: i32,
    pti_messages_sent: i32,
    pti_messages_received: i32,
    pti_syscalls_mach: i32,
    pti_syscalls_unix: i32,
    pti_csw: i32,
    pti_threadnum: i32,
    pti_numrunning: i32,
    pti_priority: i32,
}

#[repr(C)]
#[allow(dead_code)]
struct VinfoStat {
    vst_dev: u32,
    vst_mode: u16,
    vst_nlink: u16,
    vst_ino: u64,
    vst_uid: u32,
    vst_gid: u32,
    vst_atime: i64,
    vst_atimensec: i64,
    vst_mtime: i64,
    vst_mtimensec: i64,
    vst_ctime: i64,
    vst_ctimensec: i64,
    vst_birthtime: i64,
    vst_birthtimensec: i64,
    vst_size: i64,
    vst_blocks: i64,
    vst_blksize: i32,
    vst_flags: u32,
    vst_gen: u32,
    vst_rdev: u32,
    vst_qspare: [i64; 2],
}

#[repr(C)]
struct Fsid {
    val: [i32; 2],
}

#[repr(C)]
#[allow(dead_code)]
struct VnodeInfo {
    vi_stat: VinfoStat,
    vi_type: c_int,
    vi_pad: c_int,
    vi_fsid: Fsid,
}

#[repr(C)]
struct VnodeInfoPath {
    vip_vi: VnodeInfo,
    vip_path: [c_char; MAXPATHLEN],
}

#[repr(C)]
struct ProcVnodePathInfo {
    pvi_cdir: VnodeInfoPath,
    pvi_rdir: VnodeInfoPath,
}

#[repr(C)]
#[derive(Default)]
struct VmStats {
    free_count: Natural,
    active_count: Natural,
    inactive_count: Natural,
    wire_count: Natural,
    zero_fill_count: Natural,
    reactivations: Natural,
    pageins: Natural,
    pageouts: Natural,
    faults: Natural,
    cow_faults: Natural,
    lookups: Natural,
    hits: Natural,
    purgeable_count: Natural,
    purges: Natural,
    speculative_count: Natural,
}

extern "C" {
    fn proc_listallpids(buffer: *mut c_void, buffersize: c_int) -> c_int;
    fn proc_pidinfo(
        pid: c_int,
        flavor: c_int,
        arg: u64,
        buffer: *mut c_void,
        buffersize: c_int,
    ) -> c_int;
    fn proc_pidpath(pid: c_int, buffer: *mut c_void, buffersize: u32) -> c_int;
    fn getuid() -> u32;
    fn sysctl(
        name: *mut c_int,
        namelen: c_uint,
        oldp: *mut c_void,
        oldlenp: *mut usize,
        newp: *mut c_void,
        newlen: usize,
    ) -> c_int;
    fn sysctlbyname(
        name: *const c_char,
        oldp: *mut c_void,
        oldlenp: *mut usize,
        newp: *mut c_void,
        newlen: usize,
    ) -> c_int;
    fn getloadavg(loadavg: *mut f64, nelem: c_int) -> c_int;
    fn mach_host_self() -> u32;
    fn host_processor_info(
        host: u32,
        flavor: c_int,
        out_processor_count: *mut Natural,
        out_processor_info: *mut *mut Integer,
        out_processor_info_cnt: *mut u32,
    ) -> KernReturn;
    fn host_statistics(
        host_priv: u32,
        flavor: c_int,
        host_info_out: *mut Integer,
        host_info_out_cnt: *mut u32,
    ) -> KernReturn;
    fn vm_deallocate(target_task: u32, address: usize, size: usize) -> KernReturn;
    static mach_task_self_: u32;
}

/// Lê uma estrutura fixa de `proc_pidinfo`; só aceita a chamada que preencheu a estrutura inteira.
fn pid_info<T>(pid: u32, flavor: c_int) -> Option<T> {
    // SAFETY: as estruturas usadas aqui são preenchidas pelo kernel e contêm apenas inteiros/bytes.
    let mut out = MaybeUninit::<T>::zeroed();
    let n = unsafe {
        proc_pidinfo(
            pid as c_int,
            flavor,
            0,
            out.as_mut_ptr().cast::<c_void>(),
            size_of::<T>() as c_int,
        )
    };
    (n == size_of::<T>() as c_int).then(|| unsafe { out.assume_init() })
}

/// Bytes até o primeiro NUL (ou o fim do buffer), sem assumir que o kernel gravou um NUL.
fn c_bytes(buf: &[c_char]) -> &[u8] {
    let raw = unsafe { std::slice::from_raw_parts(buf.as_ptr().cast::<u8>(), buf.len()) };
    let n = raw.iter().position(|b| *b == 0).unwrap_or(raw.len());
    &raw[..n]
}

fn all_pids() -> Vec<u32> {
    let mut cap = 4096usize;
    loop {
        let mut pids = vec![0i32; cap];
        let n = unsafe {
            proc_listallpids(
                pids.as_mut_ptr().cast::<c_void>(),
                (cap * size_of::<i32>()) as c_int,
            )
        };
        if n <= 0 {
            return Vec::new();
        }
        let n = n as usize;
        if n <= cap {
            pids.truncate(n);
            return pids
                .into_iter()
                .filter_map(|p| u32::try_from(p).ok())
                .filter(|p| *p > 0)
                .collect();
        }
        if cap >= 131_072 {
            return Vec::new();
        }
        cap *= 2;
    }
}

fn arg_buffer() -> Vec<u8> {
    let mut max: c_int = 0;
    let mut mib = [CTL_KERN as c_int, KERN_ARGMAX as c_int];
    let mut len = size_of::<c_int>();
    let r = unsafe {
        sysctl(
            mib.as_mut_ptr(),
            mib.len() as c_uint,
            (&mut max as *mut c_int).cast::<c_void>(),
            &mut len,
            null_mut(),
            0,
        )
    };
    let size = if r == 0 {
        usize::try_from(max).unwrap_or(0)
    } else {
        0
    };
    vec![0u8; size.clamp(64 * 1024, 4 * 1024 * 1024)]
}

/// Extrai os argumentos de `KERN_PROCARGS2` (argc, caminho do executável, argv, ambiente).
fn parse_procargs(data: &[u8]) -> Option<String> {
    let argc = i32::from_ne_bytes(data.get(..4)?.try_into().ok()?) as usize;
    if argc == 0 || argc > 4096 {
        return None;
    }
    let mut i = 4;
    while i < data.len() && data[i] != 0 {
        i += 1;
    }
    while i < data.len() && data[i] == 0 {
        i += 1;
    }
    let mut args = Vec::with_capacity(argc.min(32));
    for _ in 0..argc {
        if i >= data.len() {
            break;
        }
        let start = i;
        while i < data.len() && data[i] != 0 {
            i += 1;
        }
        if i >= data.len() {
            break;
        }
        args.push(String::from_utf8_lossy(&data[start..i]).into_owned());
        i += 1;
    }
    if args.is_empty() {
        return None;
    }
    Some(args.join(" ").chars().take(160).collect::<String>())
}

fn executable_path(pid: u32) -> Option<String> {
    let mut buf = [0i32; MAXPATHLEN];
    let raw =
        unsafe { std::slice::from_raw_parts_mut(buf.as_mut_ptr().cast::<u8>(), MAXPATHLEN * 4) };
    let n = unsafe {
        proc_pidpath(
            pid as c_int,
            raw.as_mut_ptr().cast::<c_void>(),
            raw.len() as u32,
        )
    };
    if n <= 0 {
        return None;
    }
    let n = (n as usize).min(raw.len());
    let end = raw[..n].iter().position(|b| *b == 0).unwrap_or(n);
    Some(String::from_utf8_lossy(&raw[..end]).into_owned())
}

fn cmdline(pid: u32, buf: &mut [u8]) -> Option<String> {
    let mut mib = [CTL_KERN as c_int, KERN_PROCARGS2 as c_int, pid as c_int];
    let mut len = buf.len();
    let r = unsafe {
        sysctl(
            mib.as_mut_ptr(),
            mib.len() as c_uint,
            buf.as_mut_ptr().cast::<c_void>(),
            &mut len,
            null_mut(),
            0,
        )
    };
    if r != 0 || len < 4 || len > buf.len() {
        return None;
    }
    parse_procargs(&buf[..len])
}

fn cwd_of(paths: &ProcVnodePathInfo) -> PathBuf {
    let bytes = c_bytes(&paths.pvi_cdir.vip_path);
    PathBuf::from(std::ffi::OsStr::from_bytes(bytes))
}

pub fn processes(root: &Path) -> Vec<ProcessInfo> {
    let uid = unsafe { getuid() };
    let mut args = arg_buffer();
    let mut out = Vec::new();
    for pid in all_pids() {
        let Some(bsd) = pid_info::<ProcBsdInfo>(pid, PROC_PIDTBSDINFO) else {
            continue;
        };
        if bsd.pbi_uid != uid {
            continue;
        }
        let Some(paths) = pid_info::<ProcVnodePathInfo>(pid, PROC_PIDVNODEPATHINFO) else {
            continue;
        };
        let cwd = cwd_of(&paths);
        if cwd.as_os_str().is_empty() || !cwd.starts_with(root) {
            continue;
        }
        let Some(task) = pid_info::<ProcTaskInfo>(pid, PROC_PIDTASKINFO) else {
            continue;
        };
        let cmd = cmdline(pid, &mut args)
            .or_else(|| executable_path(pid))
            .unwrap_or_default();
        out.push(ProcessInfo {
            pid,
            cwd,
            cmd,
            cpu_ns: task.pti_total_user.saturating_add(task.pti_total_system),
            threads: u32::try_from(task.pti_threadnum).unwrap_or(0),
            rss: task.pti_resident_size,
            aff: None,
            sched: None,
            cpu_id: None,
        });
    }
    out
}

pub fn cpu_totals() -> BTreeMap<usize, (u64, u64)> {
    let mut ncpu: Natural = 0;
    let mut info: *mut Integer = null_mut();
    let mut count: u32 = 0;
    let host = unsafe { mach_host_self() };
    let kr = unsafe {
        host_processor_info(
            host,
            PROCESSOR_CPU_LOAD_INFO,
            &mut ncpu,
            &mut info,
            &mut count,
        )
    };
    if kr != 0 || info.is_null() {
        return BTreeMap::new();
    }
    let mut out = BTreeMap::new();
    let states = (count as usize / (ncpu.max(1) as usize)).min(4);
    if states >= 3 {
        for cpu in 0..ncpu as usize {
            // SAFETY: o kernel devolveu `count` inteiros em `info`, e o laço fica dentro desse limite.
            let ticks = unsafe { std::slice::from_raw_parts(info, count as usize) };
            let Some(v) = ticks.get(cpu * states..cpu * states + 4) else {
                break;
            };
            let total: u64 = v.iter().take(4).map(|x| *x as u32 as u64).sum();
            let idle = v[CPU_STATE_IDLE] as u32 as u64;
            out.insert(cpu, (total, idle));
        }
    }
    unsafe {
        vm_deallocate(
            mach_task_self_,
            info.cast::<Integer>() as usize,
            count as usize * size_of::<Integer>(),
        );
    }
    out
}

fn sysctl_value<T: Copy + Default>(name: &str) -> Option<T> {
    let name = CString::new(name).ok()?;
    let mut value = T::default();
    let mut len = size_of::<T>();
    let r = unsafe {
        sysctlbyname(
            name.as_ptr(),
            (&mut value as *mut T).cast::<c_void>(),
            &mut len,
            null_mut(),
            0,
        )
    };
    (r == 0 && len == size_of::<T>()).then_some(value)
}

pub fn memory() -> (u64, u64) {
    let total: u64 = sysctl_value("hw.memsize").unwrap_or(0);
    let page: u32 = sysctl_value("hw.pagesize").unwrap_or(4096);
    let mut stats = VmStats::default();
    let mut count = (size_of::<VmStats>() / size_of::<Integer>()) as u32;
    let kr = unsafe {
        host_statistics(
            mach_host_self(),
            HOST_VM_INFO,
            (&mut stats as *mut VmStats).cast::<Integer>(),
            &mut count,
        )
    };
    // No macOS `free_count` já inclui as páginas especulativas; somar as duas contaria em dobro.
    let avail = if kr == 0 && count >= 3 {
        (stats.free_count as u64)
            .saturating_add(stats.inactive_count as u64)
            .saturating_mul(page as u64)
            .min(total)
    } else {
        0
    };
    (total, avail)
}

pub fn load() -> [f64; 3] {
    let mut out = [0.0; 3];
    let n = unsafe { getloadavg(out.as_mut_ptr(), 3) };
    if n == 3 {
        out
    } else {
        [0.0; 3]
    }
}

pub fn psi() -> Option<Psi> {
    None
}

pub fn caps() -> Caps {
    Caps::default()
}

const PROCESSOR_CPU_LOAD_INFO: c_int = 2;
const HOST_VM_INFO: c_int = 2;
const CPU_STATE_IDLE: usize = 2;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn procargs_stop_after_argv_not_environment() {
        let mut b = 2i32.to_ne_bytes().to_vec();
        b.extend_from_slice(b"/bin/zsh\0\0");
        b.extend_from_slice(b"-lc\0echo oi\0SEGREDO=nao-mostrar\0");
        assert_eq!(parse_procargs(&b).as_deref(), Some("-lc echo oi"));
    }

    #[test]
    fn procargs_reject_truncated_and_absurd_input() {
        assert_eq!(parse_procargs(&[]), None);
        assert_eq!(parse_procargs(&[1, 0, 0, 0]), None);
        assert_eq!(parse_procargs(&i32::MAX.to_ne_bytes()), None);
        let mut b = 1i32.to_ne_bytes().to_vec();
        b.extend_from_slice(b"/bin/sh\0/bin/sh");
        assert_eq!(parse_procargs(&b), None);
    }

    #[test]
    fn current_process_is_visible_with_metrics() {
        let cwd = std::env::current_dir().unwrap();
        let me = std::process::id();
        let procs = processes(&cwd);
        let p = procs.iter().find(|p| p.pid == me).expect("processo atual");
        assert!(p.cpu_ns > 0);
        assert!(p.threads > 0);
        assert!(p.rss > 0);
        assert!(p.aff.is_none() && p.sched.is_none());
    }

    #[test]
    fn system_metrics_are_available_and_consistent() {
        let (total, avail) = memory();
        assert!(total > 0 && avail <= total);
        let cpus = cpu_totals();
        assert!(!cpus.is_empty());
        assert!(cpus.values().all(|(total, idle)| total >= idle));
        assert!(!caps().placement);
        assert!(psi().is_none());
    }

    #[test]
    fn ffi_struct_sizes_match_the_sdk() {
        assert_eq!(size_of::<ProcBsdInfo>(), 136);
        assert_eq!(size_of::<ProcTaskInfo>(), 96);
        assert_eq!(size_of::<VmStats>(), 60);
    }
}
