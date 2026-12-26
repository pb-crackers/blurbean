// Reserve space ahead of the JPEG so the write cursor never overtakes the read cursor.
const EXTRA: usize = 64;
const HEADER: &[u8; EXTRA + 2] = b"\xff\xd8\xff\xe1\x00\x3eExif\0\0II*\0\x08\0\0\0\x02\0\
    \x0f\x01\x02\0\x08\0\0\0\x26\0\0\0\
    \x10\x01\x02\0\x08\0\0\0\x2e\0\0\0\0\0\0\0Generic\0Cam 001\0";

// Accept a single baseline scan from the browser's JPEG encoder.
fn sanitize(buf: &mut [u8]) -> Option<usize> {
    if !buf.get(EXTRA..)?.starts_with(&[255, 216]) || !buf.ends_with(&[255, 217]) {
        return None;
    }
    let mut pos = HEADER.len();
    buf[..pos].copy_from_slice(HEADER);
    let mut write = pos;
    loop {
        let h = buf.get(pos..pos + 4)?;
        let len = u16::from_be_bytes([h[2], h[3]]) as usize;
        if h[0] != 255 || len < 2 {
            return None;
        }
        let end = pos.checked_add(2 + len)?;
        if end > buf.len() - 2 {
            return None;
        }
        match h[1] {
            0xe0..=0xef | 0xfe => (),
            0xc0 | 0xc4 | 0xdb | 0xdd => {
                buf.copy_within(pos..end, write);
                write += end - pos;
            }
            0xda => {
                let mut scan = buf[end..buf.len() - 2].iter();
                while let Some(&byte) = scan.next() {
                    if byte == 255 && !matches!(scan.next(), Some(0 | 0xd0..=0xd7)) {
                        return None;
                    }
                }
                buf.copy_within(pos.., write);
                return Some(write + (buf.len() - pos));
            }
            _ => return None,
        }
        pos = end;
    }
}

// Each download gets a fresh Wasm instance, discarded after JS snapshots the output.
#[no_mangle]
pub extern "C" fn allocate(size: usize) -> *mut u8 {
    vec![0; size.checked_add(EXTRA).unwrap()].leak()[EXTRA..].as_mut_ptr()
}

/// # Safety
/// Pass the pointer returned by allocate and the same byte count.
#[no_mangle]
pub unsafe extern "C" fn clean(ptr: *mut u8, size: usize) -> u64 {
    let start = ptr.sub(EXTRA);
    match sanitize(std::slice::from_raw_parts_mut(start, size + EXTRA)) {
        Some(len) => (len as u64) << 32 | start as u64,
        None => 0,
    }
}

#[test]
fn strips_tags_and_rejects_truncated_scan() {
    let mut buf = vec![0; EXTRA];
    buf.extend_from_slice(b"\xff\xd8\xff\xfe\x00\x04hi\xff\xda\x00\x02\xff\0\xff\xd9");
    let len = sanitize(&mut buf).unwrap();
    assert_eq!(&buf[HEADER.len()..len], b"\xff\xda\0\x02\xff\0\xff\xd9");
    let mut bad = vec![0; EXTRA];
    bad.extend_from_slice(b"\xff\xd8\xff\xda\x00\x02\xff\xff\xd9");
    assert_eq!(sanitize(&mut bad), None);
}
