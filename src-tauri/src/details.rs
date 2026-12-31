//! Camera and date of a photo, from what the camera wrote in the file (EXIF).
use crate::heif;
use image::{ImageDecoder, ImageReader};
use serde::Serialize;
use std::{io::Cursor, panic::catch_unwind};

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Details {
    camera: Option<String>,
    /// As the camera writes it: 2026:12:31 18:05:09.
    taken: Option<String>,
}

pub fn of(bytes: &[u8]) -> Details {
    // A damaged file only has no details.
    catch_unwind(|| read(&chunk(bytes)?)).ok().flatten().unwrap_or_default()
}

fn chunk(bytes: &[u8]) -> Option<Vec<u8>> {
    if heif::is_heif(bytes) {
        return heif::exif(bytes);
    }
    // A TIFF has the same structure itself.
    if start(bytes) == Some(0) {
        return Some(bytes.to_vec());
    }
    ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?.into_decoder().ok()?.exif_metadata().ok()?
}

/// Some files have a few bytes before the beginning.
fn start(bytes: &[u8]) -> Option<usize> {
    (0..bytes.len().min(16)).find(|&n| bytes[n..].starts_with(b"II*\0") || bytes[n..].starts_with(b"MM\0*"))
}

struct Reader<'a> {
    bytes: &'a [u8],
    little: bool,
}

impl Reader<'_> {
    fn number(&self, at: usize, size: usize) -> Option<usize> {
        let part = self.bytes.get(at..at.checked_add(size)?)?;
        let add = |all: usize, byte: &u8| all << 8 | usize::from(*byte);
        Some(if self.little { part.iter().rev().fold(0, add) } else { part.iter().fold(0, add) })
    }

    /// Where the entry of a tag is, in the list that begins at `list`.
    fn find(&self, list: usize, tag: usize) -> Option<usize> {
        let count = self.number(list, 2)?;
        (0..count).map(|n| list + 2 + n * 12).find(|&at| self.number(at, 2) == Some(tag))
    }

    fn text(&self, list: usize, tag: usize) -> Option<String> {
        let entry = self.find(list, tag)?;
        let long = self.number(entry + 4, 4)?;
        // A short text is in the entry itself.
        let at = if long <= 4 { entry + 8 } else { self.number(entry + 8, 4)? };
        let text = self.bytes.get(at..at.checked_add(long.min(200))?)?;
        let text = String::from_utf8_lossy(text.split(|b| *b == 0).next()?).trim().to_string();
        (self.number(entry + 2, 2)? == 2 && !text.is_empty()).then_some(text)
    }
}

fn read(chunk: &[u8]) -> Option<Details> {
    let bytes = &chunk[start(chunk)?..];
    let reader = Reader { bytes, little: bytes[0] == b'I' };
    let first = reader.number(4, 4)?;
    let (make, model) = (reader.text(first, 0x10f), reader.text(first, 0x110));
    let camera = match (make, model) {
        // Many write the maker in the model too.
        (Some(make), Some(model)) if !model.to_lowercase().starts_with(&make.to_lowercase()) => Some(format!("{make} {model}")),
        (make, model) => model.or(make),
    };
    let more = reader.find(first, 0x8769).and_then(|entry| reader.number(entry + 8, 4));
    // Zeros stand for a clock that was never set.
    let taken = more.and_then(|list| reader.text(list, 0x9003)).filter(|t| t.len() >= 19 && !t.starts_with("0000"));
    Some(Details { camera, taken })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chunk_of(little: bool, make: &str, model: &str, date: &str) -> Vec<u8> {
        let (two, four) = (
            |n: usize| if little { (n as u16).to_le_bytes() } else { (n as u16).to_be_bytes() },
            |n: usize| if little { (n as u32).to_le_bytes() } else { (n as u32).to_be_bytes() },
        );
        let texts: Vec<Vec<u8>> = [make, model, date].iter().map(|t| [t.as_bytes(), b"\0"].concat()).collect();
        // The first list is at 8 and has 3 entries, the second at 50 with 1. The texts come after.
        let entry = |tag: usize, kind: usize, long: usize, value: [u8; 4]| [&two(tag)[..], &two(kind), &four(long), &value].concat();
        let mut after = Vec::new();
        let mut text = |tag: usize, text: &Vec<u8>| {
            let mut value = [0; 4];
            if text.len() <= 4 {
                value[..text.len()].copy_from_slice(text);
            } else {
                value = four(68 + after.len());
                after.extend(text);
            }
            entry(tag, 2, text.len(), value)
        };
        let (make, model, date) = (text(0x10f, &texts[0]), text(0x110, &texts[1]), text(0x9003, &texts[2]));
        let head = if little { b"II*\0" } else { b"MM\0*" };
        let more = entry(0x8769, 4, 1, four(50));
        [&head[..], &four(8), &two(3), &make, &model, &more, &four(0), &two(1), &date, &four(0), &after].concat()
    }

    #[test]
    fn camera_and_date() {
        let wanted = |camera: &str, taken: Option<&str>| Some(Details { camera: Some(camera.into()), taken: taken.map(Into::into) });
        for little in [true, false] {
            assert_eq!(read(&chunk_of(little, "Apple", "iPhone 17", "2026:12:31 18:05:09")), wanted("Apple iPhone 17", Some("2026:12:31 18:05:09")));
        }
        assert_eq!(read(&chunk_of(true, "Canon", "Canon EOS R5", "0000:00:00 00:00:00")), wanted("Canon EOS R5", None));
        assert_eq!(read(&chunk_of(true, "LG", "V60", "")), wanted("LG V60", None));
        // With the bytes that some files have before it.
        assert_eq!(read(&[&b"\0\0\0\x06Exif\0\0"[..], &chunk_of(true, "LG", "V60", "")].concat()), wanted("LG V60", None));
    }

    #[test]
    fn damaged_ones_have_none() {
        let good = chunk_of(true, "Apple", "iPhone 17", "2026:12:31 18:05:09");
        for long in 0..good.len() {
            let _ = read(&good[..long]);
        }
        for at in 0..good.len() {
            let mut bad = good.clone();
            bad[at] = 255;
            let _ = read(&bad);
        }
        assert_eq!(of(b""), Details::default());
        assert_eq!(of(b"no picture"), Details::default());
    }

    #[test]
    fn a_phone_photo() {
        assert!(of(include_bytes!("../test/turned.heic")).camera.is_some());
    }
}
