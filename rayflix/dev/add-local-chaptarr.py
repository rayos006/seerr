#!/usr/bin/env python3
"""Add the homelab Chaptarr to the local dev config/settings.json.

Use until production Seerr has Chaptarr configured (then pull-settings.py
copies it). Reads the API key from the Chaptarr pod; never prints it.
Chaptarr is reached through dev.sh's port-forward on 127.0.0.1:8789.
Restart the dev server afterwards.
"""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SETTINGS = os.path.join(ROOT, "config", "settings.json")
KUBECONFIG = os.path.expanduser("~/.kube/homie-lab.yaml")

key = subprocess.run(
    ["kubectl", "-n", "chaptarr", "exec", "deploy/chaptarr", "--",
     "sed", "-n", r"s:.*<ApiKey>\(.*\)</ApiKey>.*:\1:p", "/config/config.xml"],
    env={**os.environ, "KUBECONFIG": KUBECONFIG},
    capture_output=True, text=True, check=True,
).stdout.strip()
if not key:
    sys.exit("could not read the Chaptarr API key")

with open(SETTINGS) as f:
    settings = json.load(f)

settings["chaptarr"] = [{
    "id": 0,
    "name": "Chaptarr",
    "hostname": "127.0.0.1",
    "port": 8789,
    "apiKey": key,
    "useSsl": False,
    "qualityProfileId": 2,        # Audiobook
    "metadataProfileId": 1,       # Audiobook Default
    "rootFolderPath": "/audiobooks",
    "searchOnAdd": True,
    "isDefault": True,
    "externalUrl": "https://chaptarr.rayflix.tv",
    "syncEnabled": True,
}]

tmp = SETTINGS + ".tmp"
with open(tmp, "w") as f:
    json.dump(settings, f, indent=1)
os.chmod(tmp, 0o600)
os.replace(tmp, SETTINGS)
print("chaptarr added to config/settings.json (127.0.0.1:8789, key not shown)")
