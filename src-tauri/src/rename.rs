//! Gives many files new names: all of them, or none.

use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
};

pub fn allowed(name: &str) -> bool {
    !name.is_empty() && !name.ends_with([' ', '.']) && !name.contains(|c: char| c.is_control() || "\\/:*?\"<>|".contains(c))
}

/// Unlike the one of Rust, this never replaces a file.
fn move_file(from: &Path, to: &Path) -> io::Result<()> {
    if fs::symlink_metadata(to).is_ok() {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    fs::rename(from, to)
}

pub fn all(files: &[(PathBuf, PathBuf)]) -> io::Result<()> {
    // Windows sees no difference between A and a.
    let same = |path: &Path| path.to_string_lossy().to_lowercase();
    let old: HashSet<_> = files.iter().map(|(from, _)| same(from)).collect();
    let mut moves = Vec::new();
    if files.iter().any(|(_, to)| old.contains(&same(to))) {
        // Some of the new names are still in use by these files, so all step aside first.
        let aside: Vec<_> = files.iter().enumerate().map(|(n, (from, _))| from.with_file_name(format!("~{n} {}", from.file_name().unwrap_or_default().to_string_lossy()))).collect();
        moves.extend(files.iter().zip(&aside).map(|((from, _), aside)| (from.clone(), aside.clone())));
        moves.extend(files.iter().zip(&aside).map(|((_, to), aside)| (aside.clone(), to.clone())));
    } else {
        moves.extend_from_slice(files);
    }
    for (n, (from, to)) in moves.iter().enumerate() {
        if let Err(e) = move_file(from, to) {
            for (from, to) in moves[..n].iter().rev() {
                let _ = move_file(to, from);
            }
            return Err(e);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str, files: &[&str]) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("pmbasic-rename-{name}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        for file in files {
            fs::write(folder.join(file), file).unwrap();
        }
        folder
    }

    /// Every file as "name=what is in it".
    fn inside(folder: &Path) -> Vec<String> {
        let mut all: Vec<_> = fs::read_dir(folder).unwrap().flatten().map(|e| format!("{}={}", e.file_name().to_string_lossy(), fs::read_to_string(e.path()).unwrap())).collect();
        all.sort();
        fs::remove_dir_all(folder).unwrap();
        all
    }

    fn pairs(folder: &Path, names: &[(&str, &str)]) -> Vec<(PathBuf, PathBuf)> {
        names.iter().map(|(from, to)| (folder.join(from), folder.join(to))).collect()
    }

    #[test]
    fn names_may_change_places() {
        let folder = folder("swap", &["1.jpg", "2.jpg", "3.jpg", "a.jpg"]);
        all(&pairs(&folder, &[("1.jpg", "2.jpg"), ("2.jpg", "1.jpg"), ("3.jpg", "4.jpg"), ("a.jpg", "A.jpg")])).unwrap();
        assert_eq!(inside(&folder), ["1.jpg=2.jpg", "2.jpg=1.jpg", "4.jpg=3.jpg", "A.jpg=a.jpg"]);
    }

    #[test]
    fn a_taken_name_changes_nothing() {
        let before = ["1.jpg", "2.jpg", "taken.jpg"];
        for names in [[("1.jpg", "x.jpg"), ("2.jpg", "TAKEN.jpg")], [("1.jpg", "2.jpg"), ("2.jpg", "taken.jpg")], [("1.jpg", "x.jpg"), ("missing.jpg", "y.jpg")], [("1.jpg", "x.jpg"), ("2.jpg", "X.jpg")]] {
            let folder = folder("taken", &before);
            assert!(all(&pairs(&folder, &names)).is_err());
            assert_eq!(inside(&folder), before.map(|n| format!("{n}={n}")));
        }
    }

    #[test]
    fn a_file_in_use_changes_nothing() {
        use std::os::windows::fs::OpenOptionsExt;
        let folder = folder("busy", &["1.jpg", "2.jpg"]);
        let busy = fs::OpenOptions::new().read(true).share_mode(1).open(folder.join("2.jpg")).unwrap();
        assert!(all(&pairs(&folder, &[("1.jpg", "a 1.jpg"), ("2.jpg", "a 2.jpg")])).is_err());
        drop(busy);
        assert_eq!(inside(&folder), ["1.jpg=1.jpg", "2.jpg=2.jpg"]);
    }

    #[test]
    fn wrong_names() {
        assert!(allowed("Trip 1.jpg") && allowed("رحلة 1.jpg"));
        assert!(!["", "a/b.jpg", "..\\a.jpg", "a:b.jpg", "a?.jpg", "a.jpg.", "a\n.jpg"].iter().any(|n| allowed(n)));
    }
}
