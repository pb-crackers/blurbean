// Only accept a single baseline scan from the browser's JPEG encoder.
fn sanitize(input: &[u8]) -> Option<Vec<u8>> {
    if !input.starts_with(&[255, 216]) || !input.ends_with(&[255, 217]) {
        return None;
    }
    let mut out = Vec::with_capacity(input.len() + 64);
    // Fresh little-endian EXIF with a fictional make and model, identical for every export.
    out.extend_from_slice(b"\xff\xd8\xff\xe1\x00\x3eExif\0\0II*\0\x08\0\0\0\x02\0");
    out.extend_from_slice(b"\x0f\x01\x02\0\x08\0\0\0\x26\0\0\0");
    out.extend_from_slice(b"\x10\x01\x02\0\x08\0\0\0\x2e\0\0\0\0\0\0\0");
    out.extend_from_slice(b"Generic\0Cam 001\0");
    let mut pos = 2;
    loop {
        let h = input.get(pos..pos + 4)?;
        let len = u16::from_be_bytes([h[2], h[3]]) as usize;
        if h[0] != 255 || len < 2 {
            return None;
        }
        let end = pos.checked_add(2 + len)?;
        let segment = input.get(pos..end)?;
        match h[1] {
            0xe0..=0xef | 0xfe => (),
            0xc0 | 0xc4 | 0xdb | 0xdd => out.extend_from_slice(segment),
            0xda => {
                for pair in input.get(end..input.len() - 2)?.windows(2) {
                    if pair[0] == 255 && !matches!(pair[1], 0 | 0xd0..=0xd7) {
                        return None;
                    }
                }
                out.extend_from_slice(&input[pos..]);
                return Some(out);
            }
            _ => return None,
        }
        pos = end;
    }
}

// One private Wasm instance per download owns both buffers until JS copies the result.
#[no_mangle]
pub extern "C" fn allocate(size: usize) -> *mut u8 {
    vec![0; size].leak().as_mut_ptr()
}

#[no_mangle]
pub unsafe extern "C" fn clean(ptr: *const u8, size: usize) -> u64 {
    match sanitize(std::slice::from_raw_parts(ptr, size)) {
        Some(data) => (data.len() as u64) << 32 | data.leak().as_ptr() as u64,
        None => 0,
    }
}
