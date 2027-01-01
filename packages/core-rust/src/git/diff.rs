use super::open_repo;
use super::types::{DiffHunk, DiffLine, FileDiff};
use git2::{Delta, Diff, DiffOptions, Patch};
use napi::Error;

/// Convert a git2::Delta to a human-readable status string.
fn delta_to_status(delta: Delta) -> &'static str {
  match delta {
    Delta::Added | Delta::Untracked => "added",
    Delta::Deleted => "deleted",
    Delta::Modified => "modified",
    Delta::Renamed => "renamed",
    Delta::Copied => "copied",
    Delta::Typechange => "modified",
    _ => "modified",
  }
}

/// Files over this many bytes come back with no hunks and `too_large`, like binary ones
pub const MAX_DIFF_FILE_BYTES: u64 = 1024 * 1024;

fn path_of(file: &git2::DiffFile) -> Option<String> {
  file.path().and_then(|p| p.to_str()).map(String::from)
}

fn to_diff_line(line: &git2::DiffLine) -> Option<DiffLine> {
  let line_type = match line.origin() {
    '+' => "addition",
    '-' => "deletion",
    ' ' => "context",
    _ => return None,
  };
  let content = std::str::from_utf8(line.content()).unwrap_or("");
  Some(DiffLine {
    content: content.strip_suffix('\n').unwrap_or(content).to_string(),
    line_type: line_type.to_string(),
    old_lineno: line.old_lineno(),
    new_lineno: line.new_lineno(),
  })
}

fn to_hunk(patch: &Patch, idx: usize) -> Result<DiffHunk, git2::Error> {
  let (hh, count) = patch.hunk(idx)?;
  let mut lines = Vec::with_capacity(count);
  for i in 0..count {
    if let Some(line) = to_diff_line(&patch.line_in_hunk(idx, i)?) {
      lines.push(line);
    }
  }
  Ok(DiffHunk {
    old_start: hh.old_start(),
    old_lines: hh.old_lines(),
    new_start: hh.new_start(),
    new_lines: hh.new_lines(),
    header: std::str::from_utf8(hh.header())
      .unwrap_or("")
      .trim()
      .to_string(),
    lines,
  })
}

/// One patch per delta: each file's lines are walked once, never matched back by path.
fn extract_file_diffs(diff: &Diff) -> Result<Vec<FileDiff>, Error> {
  let walk_err = |e: git2::Error| Error::from_reason(format!("Failed to walk diff: {e}"));
  let mut file_diffs = Vec::with_capacity(diff.deltas().len());
  for (idx, delta) in diff.deltas().enumerate() {
    // Loading the patch sets the delta's binary flag and sizes (max_size marks big files binary)
    let patch = Patch::from_diff(diff, idx).map_err(walk_err)?;
    let old_path = path_of(&delta.old_file());
    let path = path_of(&delta.new_file())
      .filter(|p| !p.is_empty())
      .or_else(|| old_path.clone())
      .unwrap_or_default();
    let binary = delta.flags().is_binary();
    let size = delta.new_file().size().max(delta.old_file().size());
    let hunks = match &patch {
      Some(p) => (0..p.num_hunks())
        .map(|h| to_hunk(p, h))
        .collect::<Result<Vec<_>, _>>()
        .map_err(walk_err)?,
      None => Vec::new(),
    };
    file_diffs.push(FileDiff {
      path,
      old_path,
      status: delta_to_status(delta.status()).to_string(),
      binary,
      too_large: binary && size > MAX_DIFF_FILE_BYTES,
      hunks,
    });
  }
  Ok(file_diffs)
}

/// Get structured diff of changes (staged or unstaged).
/// Returns a list of FileDiff objects with hunks and lines.
/// `staged=false` diffs HEAD to the working tree on purpose: the parallel-run comparator relies on it.
pub fn get_diff(repo_path: String, staged: bool) -> Result<Vec<FileDiff>, Error> {
  let repo = open_repo(&repo_path)?;

  let mut diff_opts = DiffOptions::new();
  diff_opts
    .context_lines(3)
    .max_size(MAX_DIFF_FILE_BYTES as i64);

  let diff = if staged {
    let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
    repo
      .diff_tree_to_index(head_tree.as_ref(), None, Some(&mut diff_opts))
      .map_err(|e| Error::from_reason(format!("Failed to compute staged diff: {e}")))?
  } else {
    diff_opts
      .include_untracked(true)
      .recurse_untracked_dirs(true);
    let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
    repo
      .diff_tree_to_workdir_with_index(head_tree.as_ref(), Some(&mut diff_opts))
      .map_err(|e| Error::from_reason(format!("Failed to compute unstaged diff: {e}")))?
  };

  extract_file_diffs(&diff)
}

#[cfg(test)]
mod tests {
  use super::*;
  use git2::Repository;
  use std::fs;
  use std::path::Path;
  use tempfile::TempDir;

  fn repo_with(files: &[(&str, &str)]) -> TempDir {
    let tmp = TempDir::new().unwrap();
    let repo = Repository::init(tmp.path()).unwrap();
    let mut index = repo.index().unwrap();
    for (name, body) in files {
      fs::write(tmp.path().join(name), body).unwrap();
      index.add_path(Path::new(name)).unwrap();
    }
    index.write().unwrap();
    let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
    let sig = git2::Signature::now("Test", "test@local").unwrap();
    repo
      .commit(Some("HEAD"), &sig, &sig, "initial", &tree, &[])
      .unwrap();
    tmp
  }

  #[test]
  fn each_file_keeps_its_own_hunks_and_huge_files_are_marked() {
    let big = "line\n".repeat(300_000);
    let tmp = repo_with(&[
      ("a.txt", "one\ntwo\n"),
      ("b.txt", "x\n"),
      ("gone.txt", "bye\n"),
      ("big.txt", "small\n"),
    ]);
    fs::write(tmp.path().join("a.txt"), "one\nTWO\n").unwrap();
    fs::write(tmp.path().join("b.txt"), "x\ny\n").unwrap();
    fs::remove_file(tmp.path().join("gone.txt")).unwrap();
    fs::write(tmp.path().join("new.txt"), "fresh\n").unwrap();
    fs::write(tmp.path().join("big.txt"), &big).unwrap();

    let diffs = get_diff(tmp.path().to_string_lossy().into_owned(), false).unwrap();
    let by = |p: &str| diffs.iter().find(|d| d.path == p).unwrap();
    let lines = |p: &str| -> Vec<(String, String)> {
      by(p)
        .hunks
        .iter()
        .flat_map(|h| &h.lines)
        .map(|l| (l.line_type.clone(), l.content.clone()))
        .collect()
    };

    assert_eq!(diffs.len(), 5);
    assert!(lines("a.txt").contains(&("deletion".into(), "two".into())));
    assert!(lines("a.txt").contains(&("addition".into(), "TWO".into())));
    assert_eq!(
      lines("b.txt").last(),
      Some(&("addition".into(), "y".into()))
    );
    assert_eq!(
      (by("gone.txt").status.as_str(), lines("gone.txt")),
      ("deleted", vec![("deletion".into(), "bye".into())])
    );
    assert_eq!(by("new.txt").status, "added");
    assert!(by("big.txt").too_large && by("big.txt").hunks.is_empty());
    assert!(diffs
      .iter()
      .filter(|d| d.path != "big.txt")
      .all(|d| !d.too_large && !d.binary));
  }
}
