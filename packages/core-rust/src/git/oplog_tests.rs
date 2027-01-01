use super::*;
use std::fs;
use std::path::Path;
use tempfile::TempDir;

fn init_repo() -> TempDir {
  let tmp = TempDir::new().unwrap();
  let repo = Repository::init(tmp.path()).unwrap();
  fs::write(tmp.path().join("a.txt"), "one\n").unwrap();
  let mut index = repo.index().unwrap();
  index.add_path(Path::new("a.txt")).unwrap();
  let tree_oid = index.write_tree().unwrap();
  index.write().unwrap();
  let tree = repo.find_tree(tree_oid).unwrap();
  let sig = Signature::now("Test", "test@local").unwrap();
  repo
    .commit(Some("HEAD"), &sig, &sig, "initial", &tree, &[])
    .unwrap();
  tmp
}

#[test]
fn hidden_ref_never_touches_branches() {
  let tmp = init_repo();
  let path = tmp.path().to_string_lossy().into_owned();

  let prepared = prepare_turn_snapshot(path.clone()).unwrap();
  assert!(prepared.parent_sha.is_none());

  let snap = commit_turn_snapshot(
    path.clone(),
    prepared.tree_sha,
    "AgentTurn".into(),
    "agent-1".into(),
    "claude-code".into(),
    0,
    "first turn".into(),
  )
  .unwrap();

  let repo = open_repo(&path).unwrap();
  // Never advances HEAD or creates a branch.
  let head = repo.head().unwrap();
  assert_ne!(head.peel_to_commit().unwrap().id().to_string(), snap.sha);
  assert!(repo
    .find_branch(&snap.sha, git2::BranchType::Local)
    .is_err());
  assert!(hidden_ref_target(&repo).is_some());
}

#[test]
fn chain_links_and_trailers_roundtrip() {
  let tmp = init_repo();
  let path = tmp.path().to_string_lossy().into_owned();

  let p1 = prepare_turn_snapshot(path.clone()).unwrap();
  let s1 = commit_turn_snapshot(
    path.clone(),
    p1.tree_sha,
    "AgentTurn".into(),
    "agent-1".into(),
    "claude-code".into(),
    0,
    "first".into(),
  )
  .unwrap();

  fs::write(Path::new(&path).join("b.txt"), "two\n").unwrap();
  let p2 = prepare_turn_snapshot(path.clone()).unwrap();
  assert_eq!(p2.parent_sha.as_deref(), Some(s1.sha.as_str()));

  let s2 = commit_turn_snapshot(
    path.clone(),
    p2.tree_sha,
    "AgentTurn".into(),
    "agent-1".into(),
    "claude-code".into(),
    1,
    "second".into(),
  )
  .unwrap();

  let entries = list_oplog_snapshots(path.clone(), 10).unwrap();
  assert_eq!(entries.len(), 2);
  assert_eq!(entries[0].sha, s2.sha);
  assert_eq!(entries[0].turn_index, 1);
  assert_eq!(entries[0].parent_sha.as_deref(), Some(s1.sha.as_str()));
  assert_eq!(entries[1].sha, s1.sha);
  assert_eq!(entries[1].description, "first");

  // Restoring never force-pushes: it's a brand new commit on the real branch.
  let new_sha = restore_oplog_snapshot(path.clone(), s1.sha.clone()).unwrap();
  assert_ne!(new_sha, s1.sha);
  let content = fs::read_to_string(Path::new(&path).join("b.txt"));
  assert!(
    content.is_err(),
    "b.txt should be gone after restoring to the first snapshot"
  );
}

/// Commits everything in the work tree and returns the commit
fn commit_all(path: &str) -> String {
  let repo = open_repo(path).unwrap();
  let mut index = repo.index().unwrap();
  index
    .add_all(["*"].iter(), IndexAddOption::DEFAULT, None)
    .unwrap();
  let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
  index.write().unwrap();
  let sig = Signature::now("Test", "test@local").unwrap();
  let parent = repo.head().unwrap().peel_to_commit().unwrap();
  repo
    .commit(Some("HEAD"), &sig, &sig, "next", &tree, &[&parent])
    .unwrap()
    .to_string()
}

#[test]
fn revert_removes_what_was_added_since_and_keeps_untracked_files() {
  let tmp = init_repo();
  let path = tmp.path().to_string_lossy().into_owned();
  let target = get_repo_snapshot(path.clone()).unwrap().head_sha;
  fs::write(tmp.path().join("a.txt"), "changed\n").unwrap();
  fs::write(tmp.path().join("added.txt"), "two\n").unwrap();
  commit_all(&path);
  fs::write(tmp.path().join("mine.txt"), "untracked\n").unwrap();

  let new_sha = revert_to_snapshot(path.clone(), target, None).unwrap();

  assert_eq!(get_repo_snapshot(path.clone()).unwrap().head_sha, new_sha);
  assert_eq!(
    fs::read_to_string(tmp.path().join("a.txt")).unwrap(),
    "one\n"
  );
  assert!(!tmp.path().join("added.txt").exists());
  assert!(tmp.path().join("mine.txt").exists());
  let repo = open_repo(&path).unwrap();
  let left: Vec<_> = repo
    .statuses(None)
    .unwrap()
    .iter()
    .map(|s| s.path().unwrap().to_string())
    .collect();
  assert_eq!(left, ["mine.txt"]);
}

/// Another git process holds `lock`: the revert is refused with nothing changed
fn refused_while_locked(lock: impl Fn(&Repository) -> String) {
  let tmp = init_repo();
  let path = tmp.path().to_string_lossy().into_owned();
  let target = get_repo_snapshot(path.clone()).unwrap().head_sha;
  fs::write(tmp.path().join("a.txt"), "changed\n").unwrap();
  fs::write(tmp.path().join("added.txt"), "two\n").unwrap();
  let before = commit_all(&path);
  let repo = open_repo(&path).unwrap();
  let lock = tmp.path().join(".git").join(lock(&repo));
  fs::write(&lock, "").unwrap();

  assert!(revert_to_snapshot(path.clone(), target.clone(), None).is_err());
  assert_eq!(get_repo_snapshot(path.clone()).unwrap().head_sha, before);
  assert_eq!(
    fs::read_to_string(tmp.path().join("a.txt")).unwrap(),
    "changed\n"
  );
  assert!(tmp.path().join("added.txt").exists());

  // And it works once that process is done
  fs::remove_file(&lock).unwrap();
  assert!(open_repo(&path).unwrap().statuses(None).unwrap().is_empty());
  let new_sha = revert_to_snapshot(path.clone(), target, None).unwrap();
  assert_eq!(get_repo_snapshot(path).unwrap().head_sha, new_sha);
}

#[test]
fn a_locked_index_changes_nothing() {
  refused_while_locked(|_| "index.lock".into());
}

#[test]
fn a_locked_branch_changes_nothing() {
  refused_while_locked(|repo| format!("{}.lock", repo.head().unwrap().name().unwrap()));
}

/// An object that is gone makes the checkout fail half way: b.txt is written by then
#[test]
fn a_checkout_that_fails_half_way_keeps_uncommitted_edits() {
  let tmp = init_repo();
  let path = tmp.path().to_string_lossy().into_owned();
  let file = |name: &str| tmp.path().join(name);
  let read = |name: &str| fs::read_to_string(file(name)).unwrap();
  for name in ["b.txt", "m.txt", "z.txt"] {
    fs::write(file(name), format!("old {name}\n")).unwrap();
  }
  let target = commit_all(&path);
  let lost = Oid::hash_file(git2::ObjectType::Blob, file("m.txt"))
    .unwrap()
    .to_string();
  for name in ["b.txt", "m.txt"] {
    fs::write(file(name), "new\n").unwrap();
  }
  let before = commit_all(&path);
  let object = file(".git/objects").join(&lost[..2]).join(&lost[2..]);
  fs::rename(object, file(".git/lost")).unwrap();

  assert!(revert_to_snapshot(path.clone(), target.clone(), None).is_err());
  assert_eq!(read("b.txt"), "new\n");
  assert_eq!(read("m.txt"), "new\n");

  fs::write(file("z.txt"), "my edit\n").unwrap();
  let message = restore_oplog_snapshot(path.clone(), target)
    .unwrap_err()
    .reason
    .to_string();
  assert!(
    message.contains("The state before it is snapshot"),
    "{message}"
  );
  assert_eq!(get_repo_snapshot(path).unwrap().head_sha, before);
  assert_eq!(read("z.txt"), "my edit\n");
}

#[test]
fn a_file_ignored_since_is_not_overwritten() {
  let tmp = init_repo();
  let path = tmp.path().to_string_lossy().into_owned();
  let env = tmp.path().join(".env");
  fs::write(&env, "old\n").unwrap();
  let target = commit_all(&path);
  let repo = open_repo(&path).unwrap();
  let mut index = repo.index().unwrap();
  index.remove_path(Path::new(".env")).unwrap();
  index.write().unwrap();
  fs::write(tmp.path().join(".gitignore"), ".env\n").unwrap();
  let before = commit_all(&path);

  fs::write(&env, "mine\n").unwrap();
  for result in [
    revert_to_snapshot(path.clone(), target.clone(), None),
    restore_oplog_snapshot(path.clone(), target.clone()),
  ] {
    assert!(result.unwrap_err().reason.starts_with(".env is ignored"));
  }
  assert_eq!(fs::read_to_string(&env).unwrap(), "mine\n");
  assert_eq!(get_repo_snapshot(path.clone()).unwrap().head_sha, before);

  // The same content is not lost by writing it again
  fs::write(&env, "old\n").unwrap();
  revert_to_snapshot(path, target, None).unwrap();
}
