"""Canonicalize trusted, unsigned build outputs without extracting to disk."""
import base64
import hashlib
import io
import struct
import sys
import tarfile
import zipfile
import zlib
from pathlib import Path


def normalize(name, data):
    # Never rewrite executable JS bundles or binary assets.
    if name.lower().endswith((".md", ".txt", "/license", "/package.json", ".d.ts",
                             ".d.cts", ".py", "py.typed", "/metadata", "/wheel")):
        return data.replace(b"\r\n", b"\n")
    return data


def gzip_stored(data):
    # Deterministic RFC 1951 stored blocks avoid platform-specific compressors.
    output = bytearray(bytes.fromhex("1f8b08000000000000ff"))
    for pos in range(0, len(data), 65535):
        part = data[pos:pos+65535]
        output.extend(struct.pack("<BHH", int(pos+len(part)==len(data)), len(part), 65535-len(part)))
        output.extend(part)
    output.extend(struct.pack("<II", zlib.crc32(data), len(data)))
    return output


def canonical(path):
    wheel = path.suffix == ".whl"
    tar = path.suffix == ".tgz"
    if not (tar or wheel or path.suffix == ".vsix"):
        raise ValueError("Unexpected file type")
    files = {}
    with (tarfile.open(path) if tar else zipfile.ZipFile(path)) as src:
        for entry in (src.getmembers() if tar else src.infolist()):
            name = entry.name if tar else entry.filename
            regular = entry.isfile() if tar else (entry.external_attr >> 16) & 0o170000 in (0, 0o100000)
            if (not regular or name in files or "\\" in name or ":" in name or
                    any(p in ("", ".", "..") for p in name.split("/"))):
                raise ValueError("Unexpected archive member")
            files[name] = normalize(name, src.extractfile(entry).read() if tar else src.read(entry))
    buffer = io.BytesIO()
    if tar:
        with tarfile.open(fileobj=buffer, mode="w", format=tarfile.USTAR_FORMAT) as dest:
            for name, data in sorted(files.items()):
                info = tarfile.TarInfo(name)
                info.size = len(data)
                info.mode = 0o755 if name in ("package/dist/server.js", "package/dist/cli.js") else 0o644
                dest.addfile(info, io.BytesIO(data))
        return gzip_stored(buffer.getvalue())
    if wheel:
        record, = [key for key in files if key.endswith(".dist-info/RECORD")]
        del files[record]
        lines = []
        for name, data in sorted(files.items()):
            digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()
            lines.append(f"{name},sha256={digest},{len(data)}\n")
        files[record] = ("".join(lines) + record + ",,\n").encode()
    with zipfile.ZipFile(buffer, "w") as dest:
        for name in sorted(files, key=lambda n: (n.endswith("/RECORD"), n)):
            info = zipfile.ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            dest.writestr(info, files[name])
    return buffer.getvalue()


if __name__ == "__main__":
    for file in map(Path, sys.argv[1:]):
        data = canonical(file)
        if file.read_bytes() != data:
            file.write_bytes(data)
        print(hashlib.sha256(data).hexdigest(), file.name)
