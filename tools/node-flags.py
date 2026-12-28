"""Launch the test room with read-only access on Node 24 and newer."""
from functools import lru_cache
import os
import shutil
import subprocess


@lru_cache(maxsize=None)
def _supports_allow_net(node):
    # Feature-detect on this executable. Node 24 rejects the switch, while
    # newer permission models require it even for the loopback listener.
    result = subprocess.run(
        [node, '--permission', '--allow-fs-read=.', '-p',
         "process.allowedNodeEnvironmentFlags.has('--allow-net')"],
        env={key: os.environ[key] for key in ('PATH', 'SystemRoot') if key in os.environ},
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True, check=True, timeout=8,
    )
    value = result.stdout.strip()
    if value not in ('true', 'false'):
        raise RuntimeError('Unexpected Node permission check response')
    return value == 'true'


def local_server_args(env):
    # --allow-net itself cannot scope a port. Keep server.mjs in local mode
    # and require an explicit numeric loopback binding for these tests.
    if env.get('HOST') != '127.0.0.1' or env.get('STAND_LOCAL') != '1':
        raise ValueError('Expected a loopback-only test server')
    node = shutil.which('node')
    if not node:
        raise RuntimeError('Node 24 or newer required for the local test server')
    command = [node, '--permission', '--allow-fs-read=.']
    if _supports_allow_net(node):
        command.append('--allow-net')
    return [*command, 'server.mjs']
