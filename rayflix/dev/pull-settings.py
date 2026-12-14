#!/usr/bin/env python3
"""Copy the live Seerr settings.json into ./config for local development.

Reads settings from the production pod over kubectl, rewrites them so a local
instance is safe and reachable, and writes config/settings.json (gitignored).
Secret values are never printed.

Rewrites:
  - Radarr/Sonarr/Chaptarr hostnames -> 127.0.0.1 (reached via dev.sh port-forwards)
  - applicationUrl          -> http://localhost:5055
  - every notification agent disabled (no Discord/email/push to real users)
  - csrfProtection off, trustProxy off (plain http on localhost)
"""
import json
import os
import subprocess
import sys

KUBECONFIG = os.path.expanduser(os.environ.get("KUBECONFIG", "~/.kube/homie-lab.yaml"))
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(REPO, "config", "settings.json")


def main() -> None:
    raw = subprocess.run(
        ["kubectl", "--kubeconfig", KUBECONFIG, "-n", "seerr", "exec", "deploy/seerr",
         "-c", "seerr", "--", "cat", "/app/config/settings.json"],
        check=True, capture_output=True, text=True,
    ).stdout
    s = json.loads(raw)

    for kind in ("radarr", "sonarr", "chaptarr"):
        for svc in s.get(kind, []):
            svc["hostname"] = "127.0.0.1"

    s.setdefault("main", {})["applicationUrl"] = "http://localhost:5055"

    for agent in s.get("notifications", {}).get("agents", {}).values():
        agent["enabled"] = False

    net = s.setdefault("network", {})
    net["csrfProtection"] = False
    net["trustProxy"] = False

    if os.path.exists(OUT) and "--force" not in sys.argv:
        sys.exit(f"{OUT} exists; pass --force to overwrite")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(s, f, indent=1)
    os.chmod(OUT, 0o600)

    print(f"wrote {OUT}")
    print("  *arrs ->", [(k, x.get("port"), x.get("baseUrl")) for k in ("radarr", "sonarr", "chaptarr") for x in s.get(k, [])])
    print("  plex          ->", s.get("plex", {}).get("ip"), s.get("plex", {}).get("port"))
    print("  notifications -> all disabled")


if __name__ == "__main__":
    main()
