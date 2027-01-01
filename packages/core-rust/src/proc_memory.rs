use napi_derive::napi;

/// Physical footprint in bytes of each pid, -1 where it cannot be read (gone, another user's)
/// or off macOS. What Activity Monitor's Memory column shows: resident size counts shared
/// framework pages once per process, so a sum over many processes reads twice the real use
#[napi]
pub fn phys_footprints(pids: Vec<i32>) -> Vec<i64> {
  pids.into_iter().map(imp::footprint).collect()
}

#[cfg(target_os = "macos")]
mod imp {
  use std::ffi::{c_int, c_void};

  const RUSAGE_INFO_V2: c_int = 2;

  #[repr(C)]
  #[derive(Default)]
  struct RusageInfoV2 {
    uuid: [u8; 16],
    user_time: u64,
    system_time: u64,
    pkg_idle_wkups: u64,
    interrupt_wkups: u64,
    pageins: u64,
    wired_size: u64,
    resident_size: u64,
    phys_footprint: u64,
    proc_start_abstime: u64,
    proc_exit_abstime: u64,
    child_user_time: u64,
    child_system_time: u64,
    child_pkg_idle_wkups: u64,
    child_interrupt_wkups: u64,
    child_pageins: u64,
    child_elapsed_abstime: u64,
    diskio_bytesread: u64,
    diskio_byteswritten: u64,
  }

  extern "C" {
    fn proc_pid_rusage(pid: c_int, flavor: c_int, buffer: *mut c_void) -> c_int;
  }

  pub fn footprint(pid: i32) -> i64 {
    let mut info = RusageInfoV2::default();
    // SAFETY: the buffer is a rusage_info_v2 the kernel fills for that flavor
    let rc = unsafe {
      proc_pid_rusage(
        pid,
        RUSAGE_INFO_V2,
        std::ptr::addr_of_mut!(info).cast::<c_void>(),
      )
    };
    if rc == 0 {
      i64::try_from(info.phys_footprint).unwrap_or(i64::MAX)
    } else {
      -1
    }
  }
}

#[cfg(not(target_os = "macos"))]
mod imp {
  pub fn footprint(_pid: i32) -> i64 {
    -1
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn own_process_has_a_footprint_on_macos_only() {
    let own = i32::try_from(std::process::id()).unwrap_or(0);
    let got = phys_footprints(vec![own, -5]);
    assert_eq!(got.len(), 2);
    assert_eq!(got[1], -1);
    if cfg!(target_os = "macos") {
      assert!(got[0] > 0);
    } else {
      assert_eq!(got[0], -1);
    }
  }
}
