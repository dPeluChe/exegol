#![deny(clippy::all)]

mod git;
mod location;
mod proc_memory;
mod processing;
mod search;
mod tasks;

pub use git::*;
pub use location::*;
pub use proc_memory::*;
pub use processing::*;
pub use search::*;
pub use tasks::*;

use napi_derive::napi;

/// Health check function to verify the native module is loaded correctly.
#[napi]
pub fn health_check() -> String {
  "exegol-core-rust is operational".to_string()
}

/// Returns the version of the native module.
#[napi]
pub fn native_version() -> String {
  env!("CARGO_PKG_VERSION").to_string()
}
