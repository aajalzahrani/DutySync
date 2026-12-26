import io
import re
import sys
import tarfile
import zipfile


def relevant(name):
    return (
        name.startswith('workspace/')
        and 'node_modules' not in name.split('/')
        and '..' not in name.split('/')
        and re.fullmatch(r'[-a-zA-Z0-9_@./]+', name)
    )


files = {}
for filename in sys.argv[2:]:
    with tarfile.open(filename, mode='r|*') as tar:
        for item in tar:
            name = item.name.removeprefix('./').lstrip('/')
            if not relevant(name):
                continue
            parent, _, basename = name.rpartition('/')
            if basename == '.wh..wh..opq':
                files = {key: body for key, body in files.items() if not key.startswith(parent + '/')}
            elif basename.startswith('.wh.'):
                removed = parent + '/' + basename[4:]
                files = {key: body for key, body in files.items() if key != removed and not key.startswith(removed + '/')}
            elif name.endswith(('.js', '.cjs', '.mjs', '/package.json')):
                if not item.isfile():
                    files.pop(name, None)
                    continue
                if item.size > 8_000_000:
                    raise ValueError('SOURCE_MEMBER_LIMIT')
                files[name] = tar.extractfile(item).read()

if not files or sum(map(len, files.values())) > 40_000_000:
    raise ValueError('IMAGE_SOURCE_VIEW_UNAVAILABLE')

with zipfile.ZipFile(sys.argv[1], 'w', compression=zipfile.ZIP_DEFLATED) as zip_file:
    for name, contents in sorted(files.items()):
        metadata = zipfile.ZipInfo(name.removeprefix('workspace/'))
        metadata.compress_type = zipfile.ZIP_DEFLATED
        zip_file.writestr(metadata, contents)
