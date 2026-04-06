#!/usr/bin/env python3
"""Generate placeholder PNG icons for the extension."""
import struct, zlib, os

def make_png(size, color=(167, 139, 250)):
    """Create a minimal solid-color PNG."""
    def write_chunk(chunk_type, data):
        c = chunk_type + data
        return struct.pack('>I', len(data)) + c + struct.pack('>I', zlib.crc32(c) & 0xffffffff)

    # IHDR
    ihdr_data = struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)
    ihdr = write_chunk(b'IHDR', ihdr_data)

    # IDAT - raw pixel rows
    raw_rows = b''
    for _ in range(size):
        row = b'\x00' + bytes(color) * size
        raw_rows += row

    compressed = zlib.compress(raw_rows, 9)
    idat = write_chunk(b'IDAT', compressed)

    iend = write_chunk(b'IEND', b'')

    return b'\x89PNG\r\n\x1a\n' + ihdr + idat + iend

os.makedirs('icons', exist_ok=True)

for size in [16, 48, 128]:
    png = make_png(size, color=(167, 139, 250))
    with open(f'icons/icon{size}.png', 'wb') as f:
        f.write(png)
    print(f'Created icons/icon{size}.png ({size}x{size}px)')

print('\nDone! Replace these with your real icons later.')
