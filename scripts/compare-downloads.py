"""Check a clean rebuild against the reviewed downloads without extracting archives."""
from pathlib import Path
import sys
import tarfile
import zipfile


def contents(path):
    files = {}
    with (zipfile.ZipFile(path) if path.suffix == ".vsix" else tarfile.open(path)) as archive:
        vsix = isinstance(archive, zipfile.ZipFile)
        for entry in (archive.infolist() if vsix else archive.getmembers()):
            name = entry.filename if vsix else entry.name
            regular = ((entry.external_attr >> 16) & 0o170000) in (0, 0o100000) if vsix else entry.isfile()
            if not regular or name in files:
                raise ValueError(f"Unexpected member in {path.name}")
            data = archive.read(entry) if vsix else archive.extractfile(entry).read()
            # Checkout EOL may differ on Windows. Executables must match byte for byte.
            if name.lower().endswith((".md", ".txt", "/license", "/package.json")):
                data = data.replace(b"\r\n", b"\n")
            files[name] = data
    return files


def main(reviewed, rebuilt):
    for pattern in ("driftmap-cli-*.tgz", "driftmap-*.vsix"):
        original, = reviewed.glob(pattern)
        candidate, = rebuilt.glob(pattern)
        expected = contents(original)
        if not expected or original.name != candidate.name or expected != contents(candidate):
            raise SystemExit(f"Rebuilt package differs from reviewed contents of {original.name}")
        print(f"{original.name} matches all {len(expected)} reviewed files")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
